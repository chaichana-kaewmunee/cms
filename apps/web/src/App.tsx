import { useCallback, useEffect, useState } from 'react';
import { BlockEditor } from './editors/BlockEditor';
import { useAuth } from './hooks/useAuth';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LoginPage } from './pages/LoginPage';
import {
  cmsApi,
  DEFAULT_ORG_ID,
  type ApiKeySummary,
  type AuditLogRow,
  type ContentSummary,
} from './services/api';

type NavSection = 'content' | 'workflow' | 'audit' | 'api-keys';

function pathToSection(path: string): NavSection {
  if (path === '/workflow') return 'workflow';
  if (path === '/audit') return 'audit';
  if (path === '/api-keys') return 'api-keys';
  return 'content';
}

export function App() {
  const auth = useAuth();
  const [path, setPath] = useState<string>(() => window.location.pathname);
  const [orgId, setOrgId] = useState(DEFAULT_ORG_ID);
  const [orgs, setOrgs] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [contents, setContents] = useState<ContentSummary[]>([]);
  const [contentTypeId, setContentTypeId] = useState<string>(DEFAULT_ORG_ID);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [apiKeysList, setApiKeysList] = useState<ApiKeySummary[]>([]);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    id: string;
    document: import('@secure-cms/shared').BlockDocument;
    revisionNumber: number;
  } | null>(null);
  const [keyName, setKeyName] = useState('');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [revokeId, setRevokeId] = useState('');

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setPath(nextPath);
    setNotice(null);
  }, []);

  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const section = pathToSection(path);
  const perms = new Set(auth.user?.permissions ?? []);
  const canCreateContent = perms.has('content:create');
  const canReview = perms.has('content:review');
  const canPublish = perms.has('content:publish');
  const canReadAudit = perms.has('audit:read');
  const canManageKeys = perms.has('apikey:manage');

  useEffect(() => {
    if (auth.status !== 'authenticated') return;
    void cmsApi.listOrganizations().then((res) => {
      if (res.ok && res.data.length > 0) {
        setOrgs(res.data);
      }
    });
    if (section === 'content' || section === 'workflow') {
      void cmsApi.listContentTypes(orgId).then((res) => {
        if (res.ok && res.data[0]) setContentTypeId(res.data[0].id);
      });
      void cmsApi.listContents(orgId).then((res) => {
        if (res.ok) setContents(res.data);
      });
    } else if (section === 'audit') {
      void cmsApi.listAuditLogs(orgId).then((res) => {
        if (res.ok) setLogs(res.data);
      });
    } else if (section === 'api-keys') {
      void cmsApi.listApiKeys(orgId).then((res) => {
        if (res.ok) setApiKeysList(res.data);
      });
    }
  }, [auth.status, section, orgId]);

  if (path === '/login') {
    return <LoginPage onLogin={auth.login} onSuccess={() => navigate('/')} />;
  }

  return (
    <ProtectedRoute auth={auth} onRedirect={navigate}>
      <div className="cms-shell">
        <aside className="cms-rail">
          <div className="cms-brand">Secure CMS</div>
          <div className="cms-org-box">
            <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Organization</div>
            <select
              aria-label="Organization"
              value={orgId}
              onChange={(e) => setOrgId(e.target.value)}
              style={{
                width: '100%',
                marginTop: 4,
                background: 'transparent',
                color: '#ffffff',
                border: 'none',
                fontWeight: 600,
              }}
            >
              {orgs.length === 0 ? (
                <option value={orgId} style={{ color: '#0f172a' }}>
                  Acme Editorial
                </option>
              ) : (
                orgs.map((o) => (
                  <option key={o.id} value={o.id} style={{ color: '#0f172a' }}>
                    {o.name}
                  </option>
                ))
              )}
            </select>
          </div>
          <nav className="cms-nav" aria-label="Primary">
            <button
              type="button"
              className="cms-nav-item"
              aria-current={section === 'content' ? 'page' : undefined}
              onClick={() => navigate('/')}
            >
              Content
            </button>
            {(canReview || canPublish || perms.has('content:update_own') || perms.has('content:update')) && (
              <button
                type="button"
                className="cms-nav-item"
                aria-current={section === 'workflow' ? 'page' : undefined}
                onClick={() => navigate('/workflow')}
              >
                Approval queue
              </button>
            )}
            {canReadAudit && (
              <button
                type="button"
                className="cms-nav-item"
                aria-current={section === 'audit' ? 'page' : undefined}
                onClick={() => navigate('/audit')}
              >
                Audit log
              </button>
            )}
            {canManageKeys && (
              <button
                type="button"
                className="cms-nav-item"
                aria-current={section === 'api-keys' ? 'page' : undefined}
                onClick={() => navigate('/api-keys')}
              >
                API keys
              </button>
            )}
          </nav>
          <button
            type="button"
            className="cms-nav-item"
            style={{ marginTop: 'auto' }}
            onClick={async () => {
              await auth.logout();
              navigate('/login');
            }}
          >
            Sign out
          </button>
        </aside>

        <div className="cms-main">
          <header className="cms-topbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="cms-status-pill">{auth.user?.email}</span>
              {notice && (
                <span style={{ fontSize: '0.8125rem', color: 'var(--ink-muted)' }}>{notice}</span>
              )}
            </div>
          </header>

          <main className="cms-workspace">
            {section === 'content' && (
              <>
                {canCreateContent && (
                  <>
                    {editing && (
                      <div style={{ marginBottom: 10, display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontSize: '0.875rem', color: 'var(--ink-muted)' }}>
                          Editing revision {editing.revisionNumber}
                        </span>
                        <button type="button" className="cms-btn" onClick={() => setEditing(null)}>
                          Cancel edit
                        </button>
                      </div>
                    )}
                    <BlockEditor
                      key={editing ? `${editing.id}-${editing.revisionNumber}` : 'new'}
                      orgId={orgId}
                      initialDocument={editing?.document}
                      onSave={async (doc, meta) => {
                        const res = editing
                          ? await cmsApi.updateContent(orgId, editing.id, {
                              slug: meta.slug,
                              document: doc,
                              expectedRevisionNumber: editing.revisionNumber,
                            })
                          : await cmsApi.createContent(orgId, {
                              contentTypeId,
                              slug: meta.slug,
                              document: doc,
                            });
                        setNotice(
                          res.ok
                            ? `Saved ${meta.slug} (rev ${res.data.revisionNumber})`
                            : res.error
                        );
                        if (res.ok) {
                          setEditing(null);
                          const list = await cmsApi.listContents(orgId);
                          if (list.ok) setContents(list.data);
                        }
                      }}
                    />
                  </>
                )}
                <div className="cms-block-card" style={{ marginTop: canCreateContent ? 20 : 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <h3 style={{ margin: 0, fontSize: '0.9375rem' }}>Existing contents</h3>
                    <a
                      href={`${import.meta.env.VITE_API_URL ?? 'http://localhost:3000'}/api/v1/public/sitemap.xml`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: '0.75rem', color: 'var(--accent-primary)' }}
                    >
                      View sitemap.xml
                    </a>
                  </div>
                  {contents.length === 0 ? (
                    <p style={{ color: 'var(--ink-muted)', marginBottom: 0 }}>
                      No published or draft contents yet.
                    </p>
                  ) : (
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                      {contents.map((c) => (
                        <li
                          key={c.id}
                          style={{
                            fontSize: '0.875rem',
                            marginBottom: 8,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <span>
                            {c.slug} — <strong>{c.status}</strong>
                          </span>
                          {canCreateContent && c.status !== 'in_review' && c.status !== 'approved' && (
                            <button
                              type="button"
                              className="cms-btn"
                              style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                              onClick={async () => {
                                const res = await cmsApi.getContent(orgId, c.id);
                                if (res.ok && res.data.document && res.data.revisionNumber) {
                                  setEditing({
                                    id: c.id,
                                    document: res.data.document,
                                    revisionNumber: res.data.revisionNumber,
                                  });
                                } else if (!res.ok) {
                                  setNotice(res.error);
                                }
                              }}
                            >
                              Edit
                            </button>
                          )}
                          {c.status === 'published' && (
                            <button
                              type="button"
                              className="cms-btn"
                              style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                              onClick={async () => {
                                const res = await cmsApi.getPublicContent(orgId, 'en-US', c.slug);
                                setPreviewText(
                                  res.ok
                                    ? `${res.data.localization.title}: ${JSON.stringify(res.data.document)}`
                                    : res.error
                                );
                              }}
                            >
                              Preview
                            </button>
                          )}
                          {perms.has('content:delete') && (
                            <button
                              type="button"
                              className="cms-btn"
                              style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                              onClick={async () => {
                                const res = await cmsApi.deleteContent(orgId, c.id);
                                setNotice(res.ok ? `Deleted ${c.slug}` : res.error);
                                if (res.ok) {
                                  setContents((prev) => prev.filter((item) => item.id !== c.id));
                                }
                              }}
                            >
                              Delete
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {previewText && (
                    <pre
                      style={{
                        marginTop: 12,
                        padding: 10,
                        background: '#f8fafc',
                        borderRadius: 6,
                        fontSize: '0.75rem',
                        overflowX: 'auto',
                      }}
                    >
                      {previewText}
                    </pre>
                  )}
                </div>
              </>
            )}

            {section === 'workflow' && (
              <div className="cms-block-card">
                <h2 style={{ marginTop: 0, fontSize: '1.125rem' }}>Approval queue</h2>
                {contents.length === 0 && (
                  <p style={{ color: 'var(--ink-muted)', marginBottom: 0 }}>No content items yet.</p>
                )}
                <div style={{ display: 'grid', gap: 12 }}>
                  {contents.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        borderBottom: '1px solid var(--border-subtle)',
                        paddingBottom: 10,
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span>
                        {c.slug} (<strong>{c.status}</strong>)
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {(
                          [
                            { action: 'submit-review', allowed: canCreateContent },
                            { action: 'approve', allowed: canReview },
                            { action: 'request-changes', allowed: canReview },
                            { action: 'publish', allowed: canPublish },
                          ] as const
                        )
                          .filter((item) => item.allowed)
                          .map(({ action }) => (
                            <button
                              key={action}
                              type="button"
                              className="cms-btn"
                              onClick={async () => {
                                const res = await cmsApi.transitionWorkflow(orgId, c.id, action);
                                setNotice(res.ok ? `${c.slug} → ${res.data.status}` : res.error);
                                if (res.ok) {
                                  const list = await cmsApi.listContents(orgId);
                                  if (list.ok) setContents(list.data);
                                }
                              }}
                            >
                              {action}
                            </button>
                          ))}
                      </div>
                    </div>
                  ))}
                </div>
                {apiKeysList.length > 0 && (
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {apiKeysList.map((k) => (
                      <li key={k.id} style={{ fontSize: '0.875rem', marginBottom: 6 }}>
                        <strong>{k.name}</strong> ({k.keyPrefix}...) —{' '}
                        {k.revokedAt ? 'Revoked' : 'Active'}{' '}
                        {!k.revokedAt && (
                          <button
                            type="button"
                            className="cms-btn"
                            style={{ padding: '2px 8px', fontSize: '0.75rem', marginLeft: 8 }}
                            onClick={async () => {
                              const res = await cmsApi.revokeApiKey(orgId, k.id);
                              setNotice(res.ok ? `Revoked ${k.name}` : res.error);
                              if (res.ok) {
                                const list = await cmsApi.listApiKeys(orgId);
                                if (list.ok) setApiKeysList(list.data);
                              }
                            }}
                          >
                            Revoke
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {section === 'audit' && (
              <div className="cms-block-card">
                <h2 style={{ marginTop: 0, fontSize: '1.125rem' }}>Audit log</h2>
                {logs.length === 0 ? (
                  <p style={{ color: 'var(--ink-muted)', marginBottom: 0 }}>No audit events.</p>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {logs.map((l) => (
                      <li key={l.id} style={{ fontSize: '0.875rem', marginBottom: 6 }}>
                        <strong>{l.action}</strong> — {l.resourceType}:{l.resourceId}
                      </li>
                    ))}
                  </ul>
                )}
                {apiKeysList.length > 0 && (
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {apiKeysList.map((k) => (
                      <li key={k.id} style={{ fontSize: '0.875rem', marginBottom: 6 }}>
                        <strong>{k.name}</strong> ({k.keyPrefix}...) —{' '}
                        {k.revokedAt ? 'Revoked' : 'Active'}{' '}
                        {!k.revokedAt && (
                          <button
                            type="button"
                            className="cms-btn"
                            style={{ padding: '2px 8px', fontSize: '0.75rem', marginLeft: 8 }}
                            onClick={async () => {
                              const res = await cmsApi.revokeApiKey(orgId, k.id);
                              setNotice(res.ok ? `Revoked ${k.name}` : res.error);
                              if (res.ok) {
                                const list = await cmsApi.listApiKeys(orgId);
                                if (list.ok) setApiKeysList(list.data);
                              }
                            }}
                          >
                            Revoke
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {section === 'api-keys' && (
              <div className="cms-block-card" style={{ display: 'grid', gap: 14 }}>
                <h2 style={{ margin: 0, fontSize: '1.125rem' }}>API keys</h2>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    placeholder="Key name (e.g. Marketing Site)"
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 6,
                    }}
                  />
                  <button
                    type="button"
                    className="cms-btn cms-btn-primary"
                    onClick={async () => {
                      const res = await cmsApi.createApiKey(orgId, keyName, ['content:read']);
                      if (res.ok) {
                        setCreatedSecret(res.data.secret);
                        setNotice(`Created ${res.data.name}`);
                      } else {
                        setNotice(res.error);
                      }
                    }}
                  >
                    Create key
                  </button>
                </div>
                {createdSecret && (
                  <div style={{ background: '#f1f5f9', padding: 10, borderRadius: 6, fontSize: '0.8125rem' }}>
                    Copy secret now (shown once): <code>{createdSecret}</code>
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    type="text"
                    value={revokeId}
                    onChange={(e) => setRevokeId(e.target.value)}
                    placeholder="API Key UUID to revoke"
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 6,
                    }}
                  />
                  <button
                    type="button"
                    className="cms-btn"
                    onClick={async () => {
                      const res = await cmsApi.revokeApiKey(orgId, revokeId);
                      setNotice(res.ok ? `Revoked ${res.data.id}` : res.error);
                    }}
                  >
                    Revoke key
                  </button>
                </div>
                {apiKeysList.length > 0 && (
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {apiKeysList.map((k) => (
                      <li key={k.id} style={{ fontSize: '0.875rem', marginBottom: 6 }}>
                        <strong>{k.name}</strong> ({k.keyPrefix}...) —{' '}
                        {k.revokedAt ? 'Revoked' : 'Active'}{' '}
                        {!k.revokedAt && (
                          <button
                            type="button"
                            className="cms-btn"
                            style={{ padding: '2px 8px', fontSize: '0.75rem', marginLeft: 8 }}
                            onClick={async () => {
                              const res = await cmsApi.revokeApiKey(orgId, k.id);
                              setNotice(res.ok ? `Revoked ${k.name}` : res.error);
                              if (res.ok) {
                                const list = await cmsApi.listApiKeys(orgId);
                                if (list.ok) setApiKeysList(list.data);
                              }
                            }}
                          >
                            Revoke
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}
