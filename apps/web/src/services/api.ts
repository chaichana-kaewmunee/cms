import type { BlockDocument, UiThemeSettings } from '@secure-cms/shared';

export const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
export const DEFAULT_ORG_ID = '5e1154b7-f78b-48b6-b5ff-f8b1387eddc2';

export interface ContentStatusCounts {
  total: number;
  published: number;
  inReview: number;
  drafts: number;
}

export interface ApiMeta {
  requestId?: string;
  hasMore?: boolean;
  nextCursor?: string | null;
  counts?: ContentStatusCounts;
}

async function apiFetch<T>(
  path: string,
  orgId: string,
  init?: RequestInit
): Promise<{ ok: true; data: T; meta?: ApiMeta } | { ok: false; error: string }> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'x-organization-id': orgId,
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...init?.headers,
    },
  });
  const rawText = await res.text();
  let json: { success: boolean; data?: T; meta?: ApiMeta; error?: { message: string } } = {
    success: false,
  };
  try {
    json = JSON.parse(rawText) as typeof json;
  } catch {
    return { ok: false, error: rawText || `Request failed (${res.status})` };
  }
  if (!res.ok || !json.success || json.data === undefined) {
    return { ok: false, error: json.error?.message ?? `Request failed (${res.status})` };
  }
  return { ok: true, data: json.data, meta: json.meta };
}

export interface ContentSummary {
  id: string;
  slug: string;
  status: string;
  createdBy: string;
  publishedRevisionId?: string | null;
  updatedAt: string;
}

export interface ContentSeoPayload {
  locale?: string;
  title?: string;
  metaTitle?: string;
  metaDescription?: string;
  canonicalUrl?: string | null;
}

export interface AuditLogRow {
  id: string;
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  metadataJson?: Record<string, unknown>;
  createdAt: string;
}

export interface ApiKeySummary {
  id: string;
  name: string;
  keyPrefix: string;
  scopesJson: string[];
  expiresAt?: string | null;
  lastUsedAt?: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface MediaAssetSummary {
  id: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  publishedInUse: boolean;
  createdAt: string;
}

export interface OrgLocale {
  id: string;
  localeCode: string;
  isDefault: boolean;
}

export interface OrgMemberSummary {
  id: string;
  userId: string;
  email: string;
  status: string;
  createdAt: string;
  roles: Array<{ id: string; name: string }>;
}

export interface OrgRoleSummary {
  id: string;
  name: string;
  isSystem: boolean;
}

export interface WebhookEndpointSummary {
  id: string;
  url: string;
  eventsJson: string[];
  isActive: boolean;
  createdAt: string;
}

export interface WebhookDeliverySummary {
  id: string;
  endpointId: string;
  eventType: string;
  status: string;
  attempts: number;
  createdAt: string;
}

export const cmsApi = {
  listOrganizations: () =>
    apiFetch<Array<{ id: string; name: string; slug: string }>>('/api/v1/organizations', DEFAULT_ORG_ID),
  listLocales: (orgId: string) =>
    apiFetch<OrgLocale[]>('/api/v1/organizations/locales', orgId),
  createLocale: (orgId: string, localeCode: string) =>
    apiFetch<OrgLocale>('/api/v1/organizations/locales', orgId, {
      method: 'POST',
      body: JSON.stringify({ localeCode }),
    }),
  listMembers: (orgId: string) =>
    apiFetch<{ members: OrgMemberSummary[]; roles: OrgRoleSummary[] }>(
      '/api/v1/organizations/members',
      orgId
    ),
  assignMemberRole: (orgId: string, memberId: string, roleId: string) =>
    apiFetch<{ memberId: string; roleId: string; roleName: string }>(
      `/api/v1/organizations/members/${memberId}/role`,
      orgId,
      { method: 'PUT', body: JSON.stringify({ roleId }) }
    ),
  listContentTypes: (orgId: string) =>
    apiFetch<Array<{ id: string; name: string }>>('/api/v1/contents/types', orgId),
  createContentType: (orgId: string, name: string) =>
    apiFetch<{ id: string; name: string }>('/api/v1/organizations/content-types', orgId, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  listMedia: (orgId: string) => apiFetch<MediaAssetSummary[]>('/api/v1/media', orgId),
  deleteMedia: (orgId: string, id: string) =>
    apiFetch<{ id: string; deleted: boolean }>(`/api/v1/media/${id}`, orgId, {
      method: 'DELETE',
    }),
  listWebhooks: (orgId: string) =>
    apiFetch<{ endpoints: WebhookEndpointSummary[]; deliveries: WebhookDeliverySummary[] }>(
      '/api/v1/webhooks',
      orgId
    ),
  createWebhook: (orgId: string, url: string, events: Array<'workflow.publish' | 'workflow.unpublish'>) =>
    apiFetch<WebhookEndpointSummary>('/api/v1/webhooks', orgId, {
      method: 'POST',
      body: JSON.stringify({ url, events }),
    }),
  deleteWebhook: (orgId: string, id: string) =>
    apiFetch<{ id: string; deleted: boolean }>(`/api/v1/webhooks/${id}`, orgId, {
      method: 'DELETE',
    }),
  dispatchWebhookDelivery: (orgId: string, deliveryId: string) =>
    apiFetch<{ id: string; status: string; attempts: number }>(
      `/api/v1/webhooks/deliveries/${deliveryId}/dispatch`,
      orgId,
      { method: 'POST' }
    ),
  listContents: (
    orgId: string,
    params?: { limit?: number; offset?: number; cursor?: string; q?: string; status?: string }
  ) => {
    const qs = new URLSearchParams();
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    if (params?.offset !== undefined) qs.set('offset', String(params.offset));
    if (params?.cursor) qs.set('cursor', params.cursor);
    if (params?.q?.trim()) qs.set('q', params.q.trim());
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<ContentSummary[]>(`/api/v1/contents${suffix}`, orgId);
  },
  getContent: (orgId: string, id: string, locale?: string) => {
    const suffix = locale ? `?locale=${encodeURIComponent(locale)}` : '';
    return apiFetch<{
      content: ContentSummary;
      document: BlockDocument | null;
      revisionNumber: number | null;
      localization: { locale: string; title: string; slug: string } | null;
      seo: { metaTitle: string; metaDescription: string; canonicalUrl: string | null } | null;
    }>(`/api/v1/contents/${id}${suffix}`, orgId);
  },
  updateContent: (
    orgId: string,
    id: string,
    payload: {
      slug?: string;
      document: BlockDocument;
      expectedRevisionNumber?: number;
    } & ContentSeoPayload
  ) =>
    apiFetch<{ id: string; revisionNumber: number }>(`/api/v1/contents/${id}`, orgId, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getPublicContent: (orgId: string, locale: string, slug: string) =>
    apiFetch<{
      localization: { title: string; slug: string; locale?: string };
      seo: { metaTitle: string; metaDescription: string; canonicalUrl: string | null } | null;
      document: BlockDocument | null;
    }>(`/api/v1/public/${locale}/contents/${slug}`, orgId),
  listApiKeys: (orgId: string) => apiFetch<ApiKeySummary[]>('/api/v1/api-keys', orgId),
  deleteContent: (orgId: string, id: string) =>
    apiFetch<{ id: string; deleted: boolean }>(`/api/v1/contents/${id}`, orgId, {
      method: 'DELETE',
    }),
  createContent: (
    orgId: string,
    payload: { contentTypeId: string; slug: string; document: BlockDocument } & ContentSeoPayload
  ) =>
    apiFetch<{ id: string; status: string; revisionNumber: number }>('/api/v1/contents', orgId, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  transitionWorkflow: (
    orgId: string,
    contentId: string,
    action:
      | 'submit-review'
      | 'withdraw-review'
      | 'approve'
      | 'request-changes'
      | 'publish'
      | 'unpublish'
  ) =>
    apiFetch<{ id: string; status: string }>(
      `/api/v1/contents/${contentId}/${action}`,
      orgId,
      { method: 'POST' }
    ),
  listAuditLogs: (
    orgId: string,
    params?: { limit?: number; offset?: number; cursor?: string; q?: string }
  ) => {
    const qs = new URLSearchParams();
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    if (params?.offset !== undefined) qs.set('offset', String(params.offset));
    if (params?.cursor) qs.set('cursor', params.cursor);
    if (params?.q?.trim()) qs.set('q', params.q.trim());
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<AuditLogRow[]>(`/api/v1/audit-logs${suffix}`, orgId);
  },
  createApiKey: (
    orgId: string,
    name: string,
    scopes: ('content:read' | 'content:write')[],
    expiresInDays?: number
  ) =>
    apiFetch<{ id: string; name: string; keyPrefix: string; secret: string }>(
      '/api/v1/api-keys',
      orgId,
      {
        method: 'POST',
        body: JSON.stringify({
          name,
          scopes,
          ...(expiresInDays !== undefined ? { expiresInDays } : {}),
        }),
      }
    ),
  revokeApiKey: (orgId: string, id: string) =>
    apiFetch<{ id: string; revoked: boolean }>(`/api/v1/api-keys/${id}`, orgId, {
      method: 'DELETE',
    }),
  uploadMedia: (orgId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<{ id: string; storageKey: string; mime: string; sizeBytes: number }>(
      '/api/v1/media/upload',
      orgId,
      { method: 'POST', body: form }
    );
  },
  getUiSettings: (orgId: string) => apiFetch<UiThemeSettings>('/api/v1/ui-settings', orgId),
  updateUiSettings: (orgId: string, settings: UiThemeSettings) =>
    apiFetch<UiThemeSettings>('/api/v1/ui-settings', orgId, {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
};
