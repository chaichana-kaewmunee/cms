import type { BlockDocument } from '@secure-cms/shared';

const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
export const DEFAULT_ORG_ID = '5e1154b7-f78b-48b6-b5ff-f8b1387eddc2';

async function apiFetch<T>(
  path: string,
  orgId: string,
  init?: RequestInit
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'x-organization-id': orgId,
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...init?.headers,
    },
  });
  const json = (await res.json()) as {
    success: boolean;
    data?: T;
    error?: { message: string };
  };
  if (!res.ok || !json.success || json.data === undefined) {
    return { ok: false, error: json.error?.message ?? `Request failed (${res.status})` };
  }
  return { ok: true, data: json.data };
}

export interface ContentSummary {
  id: string;
  slug: string;
  status: string;
  updatedAt: string;
}

export interface AuditLogRow {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string;
  createdAt: string;
}

export interface ApiKeySummary {
  id: string;
  name: string;
  keyPrefix: string;
  scopesJson: string[];
  revokedAt: string | null;
  createdAt: string;
}

export const cmsApi = {
  listOrganizations: () =>
    apiFetch<Array<{ id: string; name: string; slug: string }>>('/api/v1/organizations', DEFAULT_ORG_ID),
  listContentTypes: (orgId: string) =>
    apiFetch<Array<{ id: string; name: string }>>('/api/v1/contents/types', orgId),
  listContents: (orgId: string) => apiFetch<ContentSummary[]>('/api/v1/contents', orgId),
  getContent: (orgId: string, id: string) =>
    apiFetch<{
      content: ContentSummary;
      document: BlockDocument | null;
      revisionNumber: number | null;
    }>(`/api/v1/contents/${id}`, orgId),
  updateContent: (
    orgId: string,
    id: string,
    payload: { slug?: string; document: BlockDocument; expectedRevisionNumber?: number }
  ) =>
    apiFetch<{ id: string; revisionNumber: number }>(`/api/v1/contents/${id}`, orgId, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getPublicContent: (orgId: string, locale: string, slug: string) =>
    apiFetch<{ localization: { title: string; slug: string }; document: BlockDocument | null }>(
      `/api/v1/public/${locale}/contents/${slug}`,
      orgId
    ),
  listApiKeys: (orgId: string) => apiFetch<ApiKeySummary[]>('/api/v1/api-keys', orgId),
  deleteContent: (orgId: string, id: string) =>
    apiFetch<{ id: string; deleted: boolean }>(`/api/v1/contents/${id}`, orgId, {
      method: 'DELETE',
    }),
  createContent: (
    orgId: string,
    payload: { contentTypeId: string; slug: string; document: BlockDocument }
  ) =>
    apiFetch<{ id: string; status: string; revisionNumber: number }>('/api/v1/contents', orgId, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  transitionWorkflow: (
    orgId: string,
    contentId: string,
    action: 'submit-review' | 'approve' | 'request-changes' | 'publish'
  ) =>
    apiFetch<{ id: string; status: string }>(
      `/api/v1/contents/${contentId}/${action}`,
      orgId,
      { method: 'POST' }
    ),
  listAuditLogs: (orgId: string) => apiFetch<AuditLogRow[]>('/api/v1/audit-logs', orgId),
  createApiKey: (orgId: string, name: string, scopes: ('content:read' | 'content:write')[]) =>
    apiFetch<{ id: string; name: string; keyPrefix: string; secret: string }>(
      '/api/v1/api-keys',
      orgId,
      { method: 'POST', body: JSON.stringify({ name, scopes }) }
    ),
  revokeApiKey: (orgId: string, id: string) =>
    apiFetch<{ id: string; revoked: boolean }>(`/api/v1/api-keys/${id}`, orgId, {
      method: 'DELETE',
    }),
  uploadMedia: (orgId: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<{ storageKey: string; mime: string; sizeBytes: number }>(
      '/api/v1/media/upload',
      orgId,
      { method: 'POST', body: form }
    );
  },
};
