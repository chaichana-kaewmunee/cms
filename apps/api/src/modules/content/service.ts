import { and, asc, count, desc, eq, ilike, inArray, lt, or, type SQL } from 'drizzle-orm';
import { validateBlockDocument, type BlockDocument } from '@secure-cms/shared';
import { type Database } from '../../db';
import { withTenantContext } from '../../db/tenant-context';
import { decodeCursor, encodeCursor } from '../../utils/cursor';
import { invalidatePublicTenantCache } from '../seo/cache';
import {
  auditLogs,
  contentLocalizations,
  contentRevisions,
  contents,
  locales,
  mediaAssets,
  seoMetadata,
  type RevisionLocaleSnapshot,
  type RevisionMetadataSnapshot,
} from '../../db/schema';
import { hasPermission, type AuthContext } from '../rbac/policy';
import { isValidLocaleCode, validateSeoMetadata } from '../seo/validator';

export interface SeoAndLocaleFields {
  locale?: string;
  title?: string;
  metaTitle?: string;
  metaDescription?: string;
  canonicalUrl?: string | null;
}

export interface CreateContentInput extends SeoAndLocaleFields {
  contentTypeId: string;
  slug: string;
  document: unknown;
}

export interface UpdateContentInput extends SeoAndLocaleFields {
  contentId: string;
  slug?: string;
  document: unknown;
  expectedRevisionNumber?: number;
}

export interface ListContentsOptions {
  limit?: number;
  offset?: number;
  cursor?: string;
  q?: string;
  status?: string;
}

export interface ContentStatusCounts {
  total: number;
  published: number;
  inReview: number;
  drafts: number;
}

export interface ListContentsMeta {
  hasMore: boolean;
  nextCursor: string | null;
  counts: ContentStatusCounts;
}

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR' | 'CONFLICT'; message: string };

function deriveTitleFromDocument(doc: BlockDocument, fallbackSlug: string, explicitTitle?: string): string {
  const trimmed = explicitTitle?.trim();
  if (trimmed) return trimmed.slice(0, 255);
  for (const block of doc.blocks) {
    if (block.type === 'heading' && block.data.text.trim().length > 0) {
      return block.data.text.trim().slice(0, 255);
    }
  }
  return fallbackSlug;
}

function extractImageMediaIds(doc: BlockDocument): string[] {
  const ids = new Set<string>();
  for (const block of doc.blocks) {
    if (block.type === 'image') {
      ids.add(block.data.mediaId);
    }
  }
  return [...ids];
}

function classifyPostgresConstraintError(
  err: unknown
): { code: 'CONFLICT' | 'VALIDATION_ERROR'; message: string } | null {
  const e = err as {
    code?: string;
    constraint_name?: string;
    cause?: { code?: string; constraint_name?: string };
    message?: string;
  };
  const pgCode = e?.code ?? e?.cause?.code;
  const constraint = e?.constraint_name ?? e?.cause?.constraint_name ?? '';
  const msg = e?.message ?? '';

  if (pgCode === '23503' || constraint.includes('fk_contents_type_org') || msg.includes('fk_contents_type_org')) {
    return {
      code: 'VALIDATION_ERROR',
      message: 'Invalid contentTypeId for this organization',
    };
  }

  if (pgCode === '23505') {
    if (constraint.includes('uq_revisions_org_content_num') || msg.includes('uq_revisions_org_content_num')) {
      return {
        code: 'CONFLICT',
        message: 'Concurrent revision update conflict detected; please reload and retry',
      };
    }
    return {
      code: 'CONFLICT',
      message: 'A content item with this slug already exists',
    };
  }

  if (msg.includes('uq_contents_org_slug') || msg.includes('uq_localizations_org_locale_slug')) {
    return {
      code: 'CONFLICT',
      message: 'A content item with this slug already exists',
    };
  }

  return null;
}

export class ContentService {
  constructor(private readonly db: Database) {}

  async list(
    ctx: AuthContext,
    options: ListContentsOptions = {}
  ): Promise<
    ServiceResult<typeof contents.$inferSelect[]> & { meta?: ListContentsMeta }
  > {
    if (!hasPermission(ctx, 'content:read')) {
      return { ok: false, code: 'FORBIDDEN', message: 'Insufficient permissions' };
    }

    const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
    const decoded = options.cursor ? decodeCursor(options.cursor) : null;
    if (options.cursor && !decoded) {
      return { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid pagination cursor' };
    }
    const offset = decoded ? 0 : Math.max(options.offset ?? 0, 0);
    const trimmedQ = options.q?.trim();
    const validStatuses = new Set(['draft', 'in_review', 'changes_requested', 'approved', 'published']);
    const statusFilter =
      options.status && options.status !== 'all' && validStatuses.has(options.status)
        ? options.status
        : null;

    const { rows, statusCounts } = await withTenantContext(this.db, ctx.organizationId, async (tx) => {
      const conditions: SQL[] = [eq(contents.organizationId, ctx.organizationId)];
      if (statusFilter) {
        conditions.push(eq(contents.status, statusFilter));
      }
      if (trimmedQ) {
        const escaped = trimmedQ.replace(/[%_\\]/g, '\\$&');
        conditions.push(ilike(contents.slug, `%${escaped}%`));
      }
      if (decoded) {
        conditions.push(
          or(
            lt(contents.updatedAt, new Date(decoded.timestamp)),
            and(
              eq(contents.updatedAt, new Date(decoded.timestamp)),
              lt(contents.id, decoded.id)
            )
          )!
        );
      }

      const [items, grouped] = await Promise.all([
        tx
          .select()
          .from(contents)
          .where(and(...conditions))
          .orderBy(desc(contents.updatedAt), desc(contents.id))
          .limit(limit + 1)
          .offset(offset),
        tx
          .select({ status: contents.status, total: count() })
          .from(contents)
          .where(eq(contents.organizationId, ctx.organizationId))
          .groupBy(contents.status),
      ]);

      return { rows: items, statusCounts: grouped };
    });

    const counts: ContentStatusCounts = { total: 0, published: 0, inReview: 0, drafts: 0 };
    for (const g of statusCounts) {
      const n = Number(g.total ?? 0);
      counts.total += n;
      if (g.status === 'published') counts.published += n;
      else if (g.status === 'in_review' || g.status === 'approved') counts.inReview += n;
      else counts.drafts += n;
    }

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];
    const nextCursor = hasMore && last ? encodeCursor(last.updatedAt, last.id) : null;

    return { ok: true, data: items, meta: { hasMore, nextCursor, counts } };
  }

  private validateLocaleAndSeo(
    input: SeoAndLocaleFields,
    resolvedTitle: string
  ):
    | {
        valid: true;
        locale: string;
        seoExplicitlyProvided: boolean;
        seo: { metaTitle: string; metaDescription: string; canonicalUrl: string | null } | null;
      }
    | { valid: false; error: string } {
    const locale = input.locale?.trim() || 'en-US';
    if (!isValidLocaleCode(locale)) {
      return { valid: false, error: 'Invalid locale code' };
    }

    const seoExplicitlyProvided =
      input.metaTitle !== undefined ||
      input.metaDescription !== undefined ||
      input.canonicalUrl !== undefined;

    const hasAnySeoInput =
      Boolean(input.metaTitle?.trim()) ||
      Boolean(input.metaDescription?.trim()) ||
      Boolean(input.canonicalUrl?.trim());

    if (!hasAnySeoInput) {
      return { valid: true, locale, seoExplicitlyProvided, seo: null };
    }

    const metaTitle = (input.metaTitle?.trim() || resolvedTitle).slice(0, 70);
    const metaDescription = (input.metaDescription?.trim() || resolvedTitle).slice(0, 160);
    const canonicalUrl = input.canonicalUrl?.trim() ? input.canonicalUrl.trim() : null;

    const seoCheck = validateSeoMetadata({ metaTitle, metaDescription, canonicalUrl });
    if (!seoCheck.valid) {
      return { valid: false, error: seoCheck.error };
    }

    return {
      valid: true,
      locale,
      seoExplicitlyProvided,
      seo: { metaTitle, metaDescription, canonicalUrl },
    };
  }

  async create(
    ctx: AuthContext,
    input: CreateContentInput
  ): Promise<ServiceResult<{ id: string; status: string; revisionNumber: number }>> {
    if (!hasPermission(ctx, 'content:create')) {
      return { ok: false, code: 'FORBIDDEN', message: 'Insufficient permissions' };
    }

    const validation = validateBlockDocument(input.document);
    if (!validation.valid) {
      return { ok: false, code: 'VALIDATION_ERROR', message: validation.error };
    }

    const resolvedTitle = deriveTitleFromDocument(validation.document, input.slug, input.title);
    const metaValidation = this.validateLocaleAndSeo(input, resolvedTitle);
    if (!metaValidation.valid) {
      return { ok: false, code: 'VALIDATION_ERROR', message: metaValidation.error };
    }

    const imageMediaIds = extractImageMediaIds(validation.document);

    try {
      return await withTenantContext(this.db, ctx.organizationId, async (tx) => {
        if (imageMediaIds.length > 0) {
          const ownedMedia = await tx
            .select({ id: mediaAssets.id })
            .from(mediaAssets)
            .where(
              and(
                eq(mediaAssets.organizationId, ctx.organizationId),
                inArray(mediaAssets.id, imageMediaIds)
              )
            );
          if (ownedMedia.length !== imageMediaIds.length) {
            return {
              ok: false as const,
              code: 'VALIDATION_ERROR' as const,
              message: 'One or more referenced media assets do not exist in this organization',
            };
          }
        }

        const [created] = await tx
          .insert(contents)
          .values({
            organizationId: ctx.organizationId,
            contentTypeId: input.contentTypeId,
            slug: input.slug,
            status: 'draft',
            createdBy: ctx.userId,
          })
          .returning({ id: contents.id, status: contents.status });

        if (!created) {
          throw new Error('Failed to create content');
        }

        const revisionMetadata: RevisionMetadataSnapshot = {
          primaryLocale: metaValidation.locale,
          localizations: {
            [metaValidation.locale]: {
              title: resolvedTitle,
              slug: input.slug,
              document: validation.document,
              seo: metaValidation.seo,
            },
          },
        };

        const [rev] = await tx
          .insert(contentRevisions)
          .values({
            organizationId: ctx.organizationId,
            contentId: created.id,
            revisionNumber: 1,
            documentJson: validation.document,
            metadataJson: revisionMetadata,
            createdBy: ctx.userId,
          })
          .returning({ id: contentRevisions.id, revisionNumber: contentRevisions.revisionNumber });

        await tx
          .update(contents)
          .set({ currentRevisionId: rev!.id })
          .where(and(eq(contents.id, created.id), eq(contents.organizationId, ctx.organizationId)));

        await tx
          .insert(locales)
          .values({
            organizationId: ctx.organizationId,
            localeCode: metaValidation.locale,
            isDefault: metaValidation.locale === 'en-US',
          })
          .onConflictDoNothing();

        await tx.insert(contentLocalizations).values({
          organizationId: ctx.organizationId,
          contentId: created.id,
          locale: metaValidation.locale,
          title: resolvedTitle,
          slug: input.slug,
          status: 'draft',
        });

        if (metaValidation.seo) {
          await tx.insert(seoMetadata).values({
            organizationId: ctx.organizationId,
            contentId: created.id,
            locale: metaValidation.locale,
            metaTitle: metaValidation.seo.metaTitle,
            metaDescription: metaValidation.seo.metaDescription,
            canonicalUrl: metaValidation.seo.canonicalUrl,
          });
        }

        await tx.insert(auditLogs).values({
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          action: 'content.create',
          resourceType: 'content',
          resourceId: created.id,
          metadataJson: {
            slug: input.slug,
            locale: metaValidation.locale,
            revisionNumber: rev!.revisionNumber,
          },
        });

        return {
          ok: true as const,
          data: {
            id: created.id,
            status: created.status,
            revisionNumber: rev!.revisionNumber,
          },
        };
      });
    } catch (err: unknown) {
      const mapped = classifyPostgresConstraintError(err);
      if (mapped) {
        return { ok: false, code: mapped.code, message: mapped.message };
      }
      throw err;
    }
  }

  async getById(
    ctx: AuthContext,
    contentId: string,
    requestedLocale?: string
  ): Promise<
    ServiceResult<{
      content: typeof contents.$inferSelect;
      document: BlockDocument | null;
      revisionNumber: number | null;
      localization: { locale: string; title: string; slug: string } | null;
      seo: { metaTitle: string; metaDescription: string; canonicalUrl: string | null } | null;
    }>
  > {
    if (!hasPermission(ctx, 'content:read')) {
      return { ok: false, code: 'FORBIDDEN', message: 'Insufficient permissions' };
    }

    if (requestedLocale && !isValidLocaleCode(requestedLocale)) {
      return { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid locale code' };
    }

    const row = await withTenantContext(this.db, ctx.organizationId, async (tx) => {
      const [content] = await tx
        .select()
        .from(contents)
        .where(and(eq(contents.id, contentId), eq(contents.organizationId, ctx.organizationId)))
        .limit(1);

      if (!content) return null;

      let document: BlockDocument | null = null;
      let revisionNumber: number | null = null;
      let revMeta: RevisionMetadataSnapshot | null = null;

      if (content.currentRevisionId) {
        const [rev] = await tx
          .select()
          .from(contentRevisions)
          .where(eq(contentRevisions.id, content.currentRevisionId))
          .limit(1);
        if (rev) {
          document = rev.documentJson as BlockDocument;
          revisionNumber = rev.revisionNumber;
          revMeta = rev.metadataJson ?? null;
        }
      }

      const locs = await tx
        .select({
          locale: contentLocalizations.locale,
          title: contentLocalizations.title,
          slug: contentLocalizations.slug,
        })
        .from(contentLocalizations)
        .where(
          and(
            eq(contentLocalizations.organizationId, ctx.organizationId),
            eq(contentLocalizations.contentId, content.id)
          )
        )
        .orderBy(asc(contentLocalizations.locale));

      const defaultLoc =
        locs.find((l) => l.locale === (revMeta?.primaryLocale ?? 'en-US')) ?? locs[0] ?? null;
      const targetLocale =
        requestedLocale ?? revMeta?.primaryLocale ?? defaultLoc?.locale ?? 'en-US';

      const snapshot: RevisionLocaleSnapshot | undefined = revMeta?.localizations?.[targetLocale];
      if (snapshot) {
        const snapDoc = snapshot.document
          ? (snapshot.document as BlockDocument)
          : document;
        return {
          content,
          document: snapDoc,
          revisionNumber,
          localization: {
            locale: targetLocale,
            title: snapshot.title,
            slug: snapshot.slug,
          },
          seo: snapshot.seo ?? null,
        };
      }

      const matchedLoc = locs.find((l) => l.locale === targetLocale) ?? null;
      const [seo] = await tx
        .select({
          metaTitle: seoMetadata.metaTitle,
          metaDescription: seoMetadata.metaDescription,
          canonicalUrl: seoMetadata.canonicalUrl,
        })
        .from(seoMetadata)
        .where(
          and(
            eq(seoMetadata.organizationId, ctx.organizationId),
            eq(seoMetadata.contentId, content.id),
            eq(seoMetadata.locale, targetLocale)
          )
        )
        .limit(1);

      return {
        content,
        document,
        revisionNumber,
        localization: matchedLoc ?? (requestedLocale ? { locale: requestedLocale, title: '', slug: content.slug } : defaultLoc),
        seo: seo ?? null,
      };
    });

    if (!row) {
      return { ok: false, code: 'NOT_FOUND', message: 'Content not found' };
    }

    return { ok: true, data: row };
  }

  async update(
    ctx: AuthContext,
    input: UpdateContentInput
  ): Promise<ServiceResult<{ id: string; revisionNumber: number }>> {
    const validation = validateBlockDocument(input.document);
    if (!validation.valid) {
      return { ok: false, code: 'VALIDATION_ERROR', message: validation.error };
    }

    const imageMediaIds = extractImageMediaIds(validation.document);

    try {
      return await withTenantContext(this.db, ctx.organizationId, async (tx) => {
        const [existing] = await tx
          .select()
          .from(contents)
          .where(
            and(eq(contents.id, input.contentId), eq(contents.organizationId, ctx.organizationId))
          )
          .for('update')
          .limit(1);

        if (!existing) {
          return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Content not found' };
        }

        if (!hasPermission(ctx, 'content:update', existing.createdBy)) {
          return { ok: false as const, code: 'FORBIDDEN' as const, message: 'Insufficient permissions' };
        }

        if (existing.status === 'in_review' || existing.status === 'approved') {
          return {
            ok: false as const,
            code: 'CONFLICT' as const,
            message: `Cannot edit content while in ${existing.status} status`,
          };
        }

        if (imageMediaIds.length > 0) {
          const ownedMedia = await tx
            .select({ id: mediaAssets.id })
            .from(mediaAssets)
            .where(
              and(
                eq(mediaAssets.organizationId, ctx.organizationId),
                inArray(mediaAssets.id, imageMediaIds)
              )
            );
          if (ownedMedia.length !== imageMediaIds.length) {
            return {
              ok: false as const,
              code: 'VALIDATION_ERROR' as const,
              message: 'One or more referenced media assets do not exist in this organization',
            };
          }
        }

        const nextSlug = input.slug ?? existing.slug;
        const resolvedTitle = deriveTitleFromDocument(validation.document, nextSlug, input.title);
        const metaValidation = this.validateLocaleAndSeo(input, resolvedTitle);
        if (!metaValidation.valid) {
          return {
            ok: false as const,
            code: 'VALIDATION_ERROR' as const,
            message: metaValidation.error,
          };
        }

        const [latestRev] = await tx
          .select()
          .from(contentRevisions)
          .where(
            and(
              eq(contentRevisions.contentId, existing.id),
              eq(contentRevisions.organizationId, ctx.organizationId)
            )
          )
          .orderBy(desc(contentRevisions.revisionNumber))
          .limit(1);

        const currentRevNum = latestRev?.revisionNumber ?? 0;
        if (
          input.expectedRevisionNumber !== undefined &&
          input.expectedRevisionNumber !== currentRevNum
        ) {
          return {
            ok: false as const,
            code: 'CONFLICT' as const,
            message: `Revision conflict: expected ${input.expectedRevisionNumber}, current is ${currentRevNum}`,
          };
        }

        await tx
          .insert(locales)
          .values({
            organizationId: ctx.organizationId,
            localeCode: metaValidation.locale,
            isDefault: metaValidation.locale === 'en-US',
          })
          .onConflictDoNothing();

        const prevMeta = latestRev?.metadataJson ?? {};
        const primaryLocale = prevMeta.primaryLocale ?? 'en-US';
        const prevLocalizations = prevMeta.localizations ?? {};
        const prevLocaleSnap = prevLocalizations[metaValidation.locale];

        const effectiveSeo = metaValidation.seoExplicitlyProvided
          ? metaValidation.seo
          : (prevLocaleSnap?.seo ?? null);

        const nextMetadata: RevisionMetadataSnapshot = {
          primaryLocale,
          localizations: {
            ...prevLocalizations,
            [metaValidation.locale]: {
              title: resolvedTitle,
              slug: nextSlug,
              document: validation.document,
              seo: effectiveSeo,
            },
          },
        };

        const primaryDocument =
          metaValidation.locale === primaryLocale || !latestRev
            ? validation.document
            : latestRev.documentJson;

        const nextRevNum = currentRevNum + 1;
        const [newRev] = await tx
          .insert(contentRevisions)
          .values({
            organizationId: ctx.organizationId,
            contentId: existing.id,
            revisionNumber: nextRevNum,
            documentJson: primaryDocument,
            metadataJson: nextMetadata,
            createdBy: ctx.userId,
          })
          .returning({ id: contentRevisions.id, revisionNumber: contentRevisions.revisionNumber });

        const hasLivePublishedRevision = existing.publishedRevisionId !== null;

        // Only mutate contents.slug, content_localizations, and seo_metadata immediately if
        // the article does NOT have a live published revision online yet. When a live revision
        // exists, draft metadata changes remain isolated inside newRev.metadataJson until Publish!
        await tx
          .update(contents)
          .set({
            slug:
              !hasLivePublishedRevision && metaValidation.locale === primaryLocale
                ? nextSlug
                : existing.slug,
            status: existing.status === 'published' ? 'draft' : existing.status,
            currentRevisionId: newRev!.id,
            updatedAt: new Date(),
          })
          .where(and(eq(contents.id, existing.id), eq(contents.organizationId, ctx.organizationId)));

        if (!hasLivePublishedRevision) {
          await tx
            .insert(contentLocalizations)
            .values({
              organizationId: ctx.organizationId,
              contentId: existing.id,
              locale: metaValidation.locale,
              title: resolvedTitle,
              slug: nextSlug,
              status: 'draft',
            })
            .onConflictDoUpdate({
              target: [
                contentLocalizations.organizationId,
                contentLocalizations.contentId,
                contentLocalizations.locale,
              ],
              set: {
                title: resolvedTitle,
                slug: nextSlug,
                status: 'draft',
              },
            });

          if (effectiveSeo) {
            await tx
              .insert(seoMetadata)
              .values({
                organizationId: ctx.organizationId,
                contentId: existing.id,
                locale: metaValidation.locale,
                metaTitle: effectiveSeo.metaTitle,
                metaDescription: effectiveSeo.metaDescription,
                canonicalUrl: effectiveSeo.canonicalUrl,
              })
              .onConflictDoUpdate({
                target: [seoMetadata.organizationId, seoMetadata.contentId, seoMetadata.locale],
                set: {
                  metaTitle: effectiveSeo.metaTitle,
                  metaDescription: effectiveSeo.metaDescription,
                  canonicalUrl: effectiveSeo.canonicalUrl,
                },
              });
          } else if (metaValidation.seoExplicitlyProvided) {
            await tx
              .delete(seoMetadata)
              .where(
                and(
                  eq(seoMetadata.organizationId, ctx.organizationId),
                  eq(seoMetadata.contentId, existing.id),
                  eq(seoMetadata.locale, metaValidation.locale)
                )
              );
          }
        }

        await tx.insert(auditLogs).values({
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          action: 'content.update',
          resourceType: 'content',
          resourceId: existing.id,
          metadataJson: {
            locale: metaValidation.locale,
            revisionNumber: newRev!.revisionNumber,
            isolatedFromLivePublished: hasLivePublishedRevision,
          },
        });

        return {
          ok: true as const,
          data: { id: existing.id, revisionNumber: newRev!.revisionNumber },
        };
      });
    } catch (err: unknown) {
      const mapped = classifyPostgresConstraintError(err);
      if (mapped) {
        return { ok: false, code: mapped.code, message: mapped.message };
      }
      throw err;
    }
  }

  async remove(
    ctx: AuthContext,
    contentId: string
  ): Promise<ServiceResult<{ id: string; deleted: true }>> {
    return withTenantContext(this.db, ctx.organizationId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(contents)
        .where(and(eq(contents.id, contentId), eq(contents.organizationId, ctx.organizationId)))
        .limit(1);

      if (!existing) {
        return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Content not found' };
      }

      if (!hasPermission(ctx, 'content:delete', existing.createdBy)) {
        return { ok: false as const, code: 'FORBIDDEN' as const, message: 'Insufficient permissions' };
      }

      await tx
        .delete(contents)
        .where(and(eq(contents.id, existing.id), eq(contents.organizationId, ctx.organizationId)));

      await tx.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        actorId: ctx.userId,
        action: 'content.delete',
        resourceType: 'content',
        resourceId: existing.id,
        metadataJson: { slug: existing.slug },
      });

      return { ok: true as const, data: { id: existing.id, deleted: true as const } };
    }).then(async (res) => {
      if (res.ok) {
        await invalidatePublicTenantCache(ctx.organizationId);
      }
      return res;
    });
  }
}
