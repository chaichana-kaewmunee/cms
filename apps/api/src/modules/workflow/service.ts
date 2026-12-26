import { and, eq } from 'drizzle-orm';
import type { Database } from '../../db';
import { withTenantContext } from '../../db/tenant-context';
import {
  auditLogs,
  contentLocalizations,
  contentRevisions,
  contents,
  locales,
  publishedContentMedia,
  seoMetadata,
  webhookDeliveries,
  webhookEndpoints,
} from '../../db/schema';
import type { AuthContext } from '../rbac/policy';
import {
  evaluateWorkflowTransition,
  type WorkflowAction,
  type WorkflowStatus,
} from './state-machine';
import { invalidatePublicTenantCache } from '../seo/cache';

function collectMediaIdsFromDoc(doc: unknown, out: Set<string>): void {
  if (!doc || typeof doc !== 'object') return;
  const blocks = (doc as { blocks?: unknown }).blocks;
  if (!Array.isArray(blocks)) return;
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    const b = block as { type?: unknown; data?: { mediaId?: unknown } };
    if (b.type === 'image' && typeof b.data?.mediaId === 'string') {
      out.add(b.data.mediaId);
    }
  }
}

export type WorkflowServiceResult =
  | { ok: true; data: { id: string; status: WorkflowStatus } }
  | { ok: false; code: 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT'; message: string };

export class WorkflowService {
  constructor(private readonly db: Database) {}

  async transition(
    ctx: AuthContext,
    contentId: string,
    action: WorkflowAction
  ): Promise<WorkflowServiceResult> {
    try {
      return await withTenantContext(this.db, ctx.organizationId, async (tx) => {
        const [content] = await tx
          .select()
          .from(contents)
          .where(and(eq(contents.id, contentId), eq(contents.organizationId, ctx.organizationId)))
          .for('update')
          .limit(1);

        if (!content) {
          return { ok: false as const, code: 'NOT_FOUND' as const, message: 'Content not found' };
        }

        const evaluation = evaluateWorkflowTransition({
          ctx,
          action,
          currentStatus: content.status as WorkflowStatus,
          contentAuthorId: content.createdBy,
          hasPublishedRevision: content.publishedRevisionId !== null,
        });

        if (!evaluation.ok) {
          return evaluation;
        }

        const isPublishing = action === 'publish';
        const isUnpublishing = action === 'unpublish';

        let currentRev: typeof contentRevisions.$inferSelect | undefined;
        if (isPublishing && content.currentRevisionId) {
          const [rev] = await tx
            .select()
            .from(contentRevisions)
            .where(eq(contentRevisions.id, content.currentRevisionId))
            .limit(1);
          currentRev = rev;
        }

        const revMeta = currentRev?.metadataJson ?? {};
        const primaryLocale = revMeta.primaryLocale ?? 'en-US';
        const localeSnapshots = revMeta.localizations ?? {};
        const promotedPrimarySlug =
          isPublishing && localeSnapshots[primaryLocale]?.slug
            ? localeSnapshots[primaryLocale]!.slug
            : content.slug;

        const updated = await tx
          .update(contents)
          .set({
            status: evaluation.nextStatus,
            slug: promotedPrimarySlug,
            ...(isPublishing && content.currentRevisionId
              ? { publishedRevisionId: content.currentRevisionId }
              : {}),
            ...(isUnpublishing ? { publishedRevisionId: null } : {}),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(contents.id, content.id),
              eq(contents.organizationId, ctx.organizationId),
              eq(contents.status, content.status)
            )
          )
          .returning({ id: contents.id, status: contents.status });

        if (updated.length === 0) {
          return {
            ok: false as const,
            code: 'CONFLICT' as const,
            message: 'Concurrent workflow state change detected',
          };
        }

        if (isPublishing) {
          const snapshotEntries = Object.entries(localeSnapshots);
          for (const [locCode, snap] of snapshotEntries) {
            await tx
              .insert(locales)
              .values({
                organizationId: ctx.organizationId,
                localeCode: locCode,
                isDefault: locCode === 'en-US',
              })
              .onConflictDoNothing();

            await tx
              .insert(contentLocalizations)
              .values({
                organizationId: ctx.organizationId,
                contentId: content.id,
                locale: locCode,
                title: snap.title,
                slug: snap.slug,
                status: 'published',
              })
              .onConflictDoUpdate({
                target: [
                  contentLocalizations.organizationId,
                  contentLocalizations.contentId,
                  contentLocalizations.locale,
                ],
                set: {
                  title: snap.title,
                  slug: snap.slug,
                  status: 'published',
                },
              });

            if (snap.seo) {
              await tx
                .insert(seoMetadata)
                .values({
                  organizationId: ctx.organizationId,
                  contentId: content.id,
                  locale: locCode,
                  metaTitle: snap.seo.metaTitle,
                  metaDescription: snap.seo.metaDescription,
                  canonicalUrl: snap.seo.canonicalUrl,
                })
                .onConflictDoUpdate({
                  target: [seoMetadata.organizationId, seoMetadata.contentId, seoMetadata.locale],
                  set: {
                    metaTitle: snap.seo.metaTitle,
                    metaDescription: snap.seo.metaDescription,
                    canonicalUrl: snap.seo.canonicalUrl,
                  },
                });
            } else if (snap.seo === null) {
              await tx
                .delete(seoMetadata)
                .where(
                  and(
                    eq(seoMetadata.organizationId, ctx.organizationId),
                    eq(seoMetadata.contentId, content.id),
                    eq(seoMetadata.locale, locCode)
                  )
                );
            }
          }

          // Mark any pre-existing localization rows (without clobbering their per-locale slugs!) as published
          const publishedLocs = await tx
            .update(contentLocalizations)
            .set({ status: 'published' })
            .where(
              and(
                eq(contentLocalizations.organizationId, ctx.organizationId),
                eq(contentLocalizations.contentId, content.id)
              )
            )
            .returning({ id: contentLocalizations.id });

          if (publishedLocs.length === 0) {
            await tx
              .insert(locales)
              .values({
                organizationId: ctx.organizationId,
                localeCode: 'en-US',
                isDefault: true,
              })
              .onConflictDoNothing();

            await tx.insert(contentLocalizations).values({
              organizationId: ctx.organizationId,
              contentId: content.id,
              locale: 'en-US',
              title: promotedPrimarySlug,
              slug: promotedPrimarySlug,
              status: 'published',
            });
          }

          // Rebuild O(log n) published_content_media index rows for this content item
          await tx
            .delete(publishedContentMedia)
            .where(
              and(
                eq(publishedContentMedia.organizationId, ctx.organizationId),
                eq(publishedContentMedia.contentId, content.id)
              )
            );
          const referencedMediaIds = new Set<string>();
          if (currentRev) {
            collectMediaIdsFromDoc(currentRev.documentJson, referencedMediaIds);
            for (const snap of Object.values(localeSnapshots)) {
              collectMediaIdsFromDoc(snap.document, referencedMediaIds);
            }
          }
          if (referencedMediaIds.size > 0) {
            await tx
              .insert(publishedContentMedia)
              .values(
                [...referencedMediaIds].map((mediaId) => ({
                  organizationId: ctx.organizationId,
                  contentId: content.id,
                  mediaId,
                }))
              )
              .onConflictDoNothing();
          }
        } else if (isUnpublishing) {
          await tx
            .update(contentLocalizations)
            .set({ status: 'draft' })
            .where(
              and(
                eq(contentLocalizations.organizationId, ctx.organizationId),
                eq(contentLocalizations.contentId, content.id)
              )
            );
          await tx
            .delete(publishedContentMedia)
            .where(
              and(
                eq(publishedContentMedia.organizationId, ctx.organizationId),
                eq(publishedContentMedia.contentId, content.id)
              )
            );
        }

        // Transactional audit log
        await tx.insert(auditLogs).values({
          organizationId: ctx.organizationId,
          actorId: ctx.userId,
          action: `workflow.${action}`,
          resourceType: 'content',
          resourceId: content.id,
          metadataJson: {
            fromStatus: content.status,
            toStatus: evaluation.nextStatus,
            ...(isPublishing && content.currentRevisionId
              ? { publishedRevisionId: content.currentRevisionId }
              : {}),
          },
        });

        // Transactional Webhook Outbox enqueue for publish / unpublish events
        if (isPublishing || isUnpublishing) {
          const eventType = `workflow.${action}`;
          const activeHooks = await tx
            .select({ id: webhookEndpoints.id, eventsJson: webhookEndpoints.eventsJson })
            .from(webhookEndpoints)
            .where(
              and(
                eq(webhookEndpoints.organizationId, ctx.organizationId),
                eq(webhookEndpoints.isActive, true)
              )
            );
          const matching = activeHooks.filter((h) => h.eventsJson.includes(eventType));
          if (matching.length > 0) {
            await tx.insert(webhookDeliveries).values(
              matching.map((h) => ({
                organizationId: ctx.organizationId,
                endpointId: h.id,
                eventType,
                payloadJson: {
                  contentId: content.id,
                  slug: promotedPrimarySlug,
                  status: evaluation.nextStatus,
                },
                status: 'pending',
                attempts: 0,
              }))
            );
          }
        }

        return {
          ok: true as const,
          data: { id: content.id, status: evaluation.nextStatus },
        };
      }).then(async (res) => {
        if (res.ok && (action === 'publish' || action === 'unpublish')) {
          await invalidatePublicTenantCache(ctx.organizationId);
        }
        return res;
      });
    } catch (err: unknown) {
      const e = err as { code?: string; cause?: { code?: string } };
      if ((e?.code ?? e?.cause?.code) === '23505') {
        return {
          ok: false,
          code: 'CONFLICT',
          message: 'Cannot publish: another content item already uses this slug',
        };
      }
      throw err;
    }
  }
}
