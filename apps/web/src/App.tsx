import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_UI_THEME, type UiThemeSettings } from '@secure-cms/shared';
import { useAuth } from './hooks/useAuth';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AlertBanner, type NoticeMessage } from './components/AlertBanner';
import { LoginPage } from './pages/LoginPage';
import { ContentPage } from './pages/ContentPage';
import { WorkflowPage } from './pages/WorkflowPage';
import { AuditPage } from './pages/AuditPage';
import { ApiKeysPage } from './pages/ApiKeysPage';
import { AppearancePage } from './pages/AppearancePage';
import { MediaPage } from './pages/MediaPage';
import { WebhooksPage } from './pages/WebhooksPage';
import { OrgSettingsPage } from './pages/OrgSettingsPage';
import {
  applyUiThemeToDom,
  clearPersonalOverrides,
  loadPersonalOverrides,
  resolveEffectiveColorMode,
  savePersonalOverrides,
  type PersonalUiOverrides,
} from './utils/applyTheme';
import {
  cmsApi,
  DEFAULT_ORG_ID,
  type ApiKeySummary,
  type AuditLogRow,
  type ContentStatusCounts,
  type ContentSummary,
  type MediaAssetSummary,
  type OrgLocale,
  type OrgMemberSummary,
  type OrgRoleSummary,
  type WebhookDeliverySummary,
  type WebhookEndpointSummary,
} from './services/api';

type NavSection =
  | 'content'
  | 'workflow'
  | 'media'
  | 'audit'
  | 'api-keys'
  | 'webhooks'
  | 'members'
  | 'appearance';

const SECTION_LABELS: Record<NavSection, string> = {
  content: 'Content',
  workflow: 'Approval queue',
  media: 'Media library',
  audit: 'Audit log',
  'api-keys': 'API keys',
  webhooks: 'Webhooks',
  members: 'Members & roles',
  appearance: 'Appearance & UX',
};

function pathToSection(path: string): NavSection {
  if (path === '/workflow') return 'workflow';
  if (path === '/media') return 'media';
  if (path === '/audit') return 'audit';
  if (path === '/api-keys') return 'api-keys';
  if (path === '/webhooks') return 'webhooks';
  if (path === '/members') return 'members';
  if (path === '/appearance') return 'appearance';
  return 'content';
}

export function App() {
  const [orgId, setOrgId] = useState(DEFAULT_ORG_ID);
  const auth = useAuth(orgId);
  const [path, setPath] = useState<string>(() => window.location.pathname);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [orgTheme, setOrgTheme] = useState<UiThemeSettings>(DEFAULT_UI_THEME);
  const [personalPrefs, setPersonalPrefs] = useState<PersonalUiOverrides>(() =>
    loadPersonalOverrides()
  );
  const [savingOrgTheme, setSavingOrgTheme] = useState(false);

  const [orgs, setOrgs] = useState<Array<{ id: string; name: string; slug: string }>>([]);
  const [notice, setNotice] = useState<NoticeMessage | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  const [contents, setContents] = useState<ContentSummary[]>([]);
  const [contentTypesList, setContentTypesList] = useState<Array<{ id: string; name: string }>>([]);
  const [contentTypeId, setContentTypeId] = useState<string | null>(null);
  const [orgLocales, setOrgLocales] = useState<OrgLocale[]>([]);
  const [mediaAssetsList, setMediaAssetsList] = useState<MediaAssetSummary[]>([]);
  const [membersList, setMembersList] = useState<OrgMemberSummary[]>([]);
  const [rolesList, setRolesList] = useState<OrgRoleSummary[]>([]);
  const [webhookEndpoints, setWebhookEndpoints] = useState<WebhookEndpointSummary[]>([]);
  const [webhookDeliveries, setWebhookDeliveries] = useState<WebhookDeliverySummary[]>([]);
  const [contentPage, setContentPage] = useState(0);
  const [contentCursors, setContentCursors] = useState<Array<string | undefined>>([undefined]);
  const [contentHasMore, setContentHasMore] = useState(false);
  const [contentNextCursor, setContentNextCursor] = useState<string | null>(null);
  const [contentCounts, setContentCounts] = useState<ContentStatusCounts | null>(null);
  const [contentSearch, setContentSearch] = useState('');
  const [contentStatusFilter, setContentStatusFilter] = useState('all');

  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [auditPage, setAuditPage] = useState(0);
  const [auditCursors, setAuditCursors] = useState<Array<string | undefined>>([undefined]);
  const [auditHasMore, setAuditHasMore] = useState(false);
  const [auditNextCursor, setAuditNextCursor] = useState<string | null>(null);
  const [auditQuery, setAuditQuery] = useState('');

  const [apiKeysList, setApiKeysList] = useState<ApiKeySummary[]>([]);

  const CONTENT_PAGE_SIZE = 25;
  const AUDIT_PAGE_SIZE = 50;

  const effectiveTheme = useMemo<UiThemeSettings>(
    () => ({
      ...orgTheme,
      colorMode: personalPrefs.colorMode ?? orgTheme.colorMode,
      density: personalPrefs.density ?? orgTheme.density,
      fontScale: personalPrefs.fontScale ?? orgTheme.fontScale,
    }),
    [orgTheme, personalPrefs]
  );

  useEffect(() => {
    applyUiThemeToDom(effectiveTheme);
  }, [effectiveTheme]);

  const handleUpdatePersonalPrefs = useCallback((next: PersonalUiOverrides) => {
    setPersonalPrefs(next);
    savePersonalOverrides(next);
  }, []);

  const handleResetPersonalPrefs = useCallback(() => {
    setPersonalPrefs({});
    clearPersonalOverrides();
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setPath(nextPath);
    setMobileNavOpen(false);
    setNotice(null);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPath(window.location.pathname);
      setMobileNavOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const section = pathToSection(path);
  const perms = new Set(auth.user?.permissions ?? []);
  const canCreateContent = perms.has('content:create');
  const canUpdateAny = perms.has('content:update');
  const canUpdateOwn = perms.has('content:update_own');
  const canDeleteAny = perms.has('content:delete');
  const canDeleteOwn = perms.has('content:delete_own');
  const canSubmitAny = canUpdateAny;
  const canSubmitOwn = canCreateContent || canUpdateOwn;
  const canSubmitWorkflow = canSubmitAny || canSubmitOwn;
  const canReview = perms.has('content:review');
  const canPublish = perms.has('content:publish');
  const canAccessWorkflow = canSubmitWorkflow || canReview || canPublish;
  const canReadAudit = perms.has('audit:read');
  const canManageKeys = perms.has('apikey:manage');
  const canManageOrg = perms.has('org:manage');
  const canManageUsers = perms.has('user:manage') || perms.has('role:manage');
  const canManageRoles = perms.has('role:manage');

  const isOrgPermissionsSynced = auth.user?.syncedOrgId === orgId;

  const loadContents = useCallback(async () => {
    setLoadingData(true);
    const activeCursor = contentCursors[contentPage];
    const [typesRes, contentsRes, localesRes, mediaRes] = await Promise.all([
      cmsApi.listContentTypes(orgId),
      cmsApi.listContents(orgId, {
        limit: CONTENT_PAGE_SIZE,
        cursor: activeCursor,
        q: contentSearch,
        status: contentStatusFilter,
      }),
      cmsApi.listLocales(orgId),
      cmsApi.listMedia(orgId),
    ]);
    setLoadingData(false);
    setContentTypesList(typesRes.ok ? typesRes.data : []);
    setContentTypeId(typesRes.ok && typesRes.data[0] ? typesRes.data[0].id : null);
    if (localesRes.ok) setOrgLocales(localesRes.data);
    if (mediaRes.ok) setMediaAssetsList(mediaRes.data);
    if (contentsRes.ok) {
      setContents(contentsRes.data);
      setContentHasMore(Boolean(contentsRes.meta?.hasMore));
      setContentNextCursor(contentsRes.meta?.nextCursor ?? null);
      if (contentsRes.meta?.counts) setContentCounts(contentsRes.meta.counts);
    } else {
      setNotice({ type: 'error', text: contentsRes.error });
    }
  }, [orgId, contentPage, contentCursors, contentSearch, contentStatusFilter]);

  const loadMedia = useCallback(async () => {
    setLoadingData(true);
    const res = await cmsApi.listMedia(orgId);
    setLoadingData(false);
    if (res.ok) setMediaAssetsList(res.data);
    else setNotice({ type: 'error', text: res.error });
  }, [orgId]);

  const loadWebhooks = useCallback(async () => {
    setLoadingData(true);
    const res = await cmsApi.listWebhooks(orgId);
    setLoadingData(false);
    if (res.ok) {
      setWebhookEndpoints(res.data.endpoints);
      setWebhookDeliveries(res.data.deliveries);
    } else {
      setNotice({ type: 'error', text: res.error });
    }
  }, [orgId]);

  const loadOrgSettings = useCallback(async () => {
    setLoadingData(true);
    const [membersRes, typesRes, localesRes] = await Promise.all([
      cmsApi.listMembers(orgId),
      cmsApi.listContentTypes(orgId),
      cmsApi.listLocales(orgId),
    ]);
    setLoadingData(false);
    if (membersRes.ok) {
      setMembersList(membersRes.data.members);
      setRolesList(membersRes.data.roles);
    } else {
      setNotice({ type: 'error', text: membersRes.error });
    }
    if (typesRes.ok) {
      setContentTypesList(typesRes.data);
      setContentTypeId(typesRes.data[0]?.id ?? null);
    }
    if (localesRes.ok) setOrgLocales(localesRes.data);
  }, [orgId]);

  const handleContentPageChange = useCallback(
    (nextPage: number) => {
      if (nextPage > contentPage && contentNextCursor) {
        setContentCursors((prev) => {
          const copy = [...prev];
          copy[nextPage] = contentNextCursor;
          return copy;
        });
      }
      setContentPage(Math.max(0, nextPage));
    },
    [contentPage, contentNextCursor]
  );

  const handleContentSearchChange = useCallback((q: string) => {
    setContentSearch(q);
    setContentPage(0);
    setContentCursors([undefined]);
  }, []);

  const handleContentStatusChange = useCallback((status: string) => {
    setContentStatusFilter(status);
    setContentPage(0);
    setContentCursors([undefined]);
  }, []);

  const loadAuditLogs = useCallback(async () => {
    setLoadingData(true);
    const activeCursor = auditCursors[auditPage];
    const res = await cmsApi.listAuditLogs(orgId, {
      limit: AUDIT_PAGE_SIZE,
      cursor: activeCursor,
      q: auditQuery,
    });
    setLoadingData(false);
    if (res.ok) {
      setLogs(res.data);
      setAuditHasMore(Boolean(res.meta?.hasMore));
      setAuditNextCursor(res.meta?.nextCursor ?? null);
    } else {
      setNotice({ type: 'error', text: res.error });
    }
  }, [orgId, auditPage, auditCursors, auditQuery]);

  const handleAuditPageChange = useCallback(
    (nextPage: number) => {
      if (nextPage > auditPage && auditNextCursor) {
        setAuditCursors((prev) => {
          const copy = [...prev];
          copy[nextPage] = auditNextCursor;
          return copy;
        });
      }
      setAuditPage(Math.max(0, nextPage));
    },
    [auditPage, auditNextCursor]
  );

  const handleAuditQueryChange = useCallback((q: string) => {
    setAuditQuery(q);
    setAuditPage(0);
    setAuditCursors([undefined]);
  }, []);

  const loadApiKeys = useCallback(async () => {
    setLoadingData(true);
    const res = await cmsApi.listApiKeys(orgId);
    setLoadingData(false);
    if (res.ok) {
      setApiKeysList(res.data);
    } else {
      setNotice({ type: 'error', text: res.error });
    }
  }, [orgId]);

  useEffect(() => {
    if (auth.status !== 'authenticated') return;
    void cmsApi.listOrganizations().then((res) => {
      if (res.ok && res.data.length > 0) {
        setOrgs(res.data);
        if (!res.data.some((o) => o.id === orgId) && res.data[0]) {
          setOrgId(res.data[0].id);
        }
      }
    });
    void cmsApi.getUiSettings(orgId).then((res) => {
      if (res.ok) {
        setOrgTheme(res.data);
      }
    });
  }, [auth.status, orgId]);

  useEffect(() => {
    if (auth.status !== 'authenticated' || !isOrgPermissionsSynced) return;
    if (section === 'content' || section === 'workflow') {
      void loadContents();
    } else if (section === 'media') {
      void loadMedia();
    } else if (section === 'audit' && canReadAudit) {
      void loadAuditLogs();
    } else if (section === 'api-keys' && canManageKeys) {
      void loadApiKeys();
    } else if (section === 'webhooks' && canManageOrg) {
      void loadWebhooks();
    } else if (section === 'members' && canManageUsers) {
      void loadOrgSettings();
    }
  }, [
    auth.status,
    isOrgPermissionsSynced,
    section,
    canReadAudit,
    canManageKeys,
    canManageOrg,
    canManageUsers,
    loadContents,
    loadMedia,
    loadAuditLogs,
    loadApiKeys,
    loadWebhooks,
    loadOrgSettings,
  ]);

  const handleSaveOrgTheme = async (nextTheme: UiThemeSettings) => {
    setSavingOrgTheme(true);
    const res = await cmsApi.updateUiSettings(orgId, nextTheme);
    setSavingOrgTheme(false);
    if (!res.ok) {
      setNotice({ type: 'error', text: res.error });
      return;
    }
    setOrgTheme(res.data);
    setNotice({
      type: 'success',
      text: 'Saved organization-wide UX/UI theme and updated headless tokens.',
    });
  };

  if (path === '/login') {
    return <LoginPage onLogin={auth.login} onSuccess={() => navigate('/')} />;
  }

  const activeOrgName = orgs.find((o) => o.id === orgId)?.name ?? 'Acme Editorial';
  const resolvedColorMode = resolveEffectiveColorMode(effectiveTheme.colorMode);
  const sidebarCollapsed = Boolean(personalPrefs.sidebarCollapsed);

  return (
    <ProtectedRoute auth={auth} onRedirect={navigate}>
      <a href="#main-workspace" className="cms-skip-link">
        Skip to main content
      </a>

      <div className={`cms-shell ${sidebarCollapsed ? 'cms-shell-collapsed' : ''}`}>
        {mobileNavOpen && (
          <div
            className="cms-mobile-backdrop"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
        )}

        <aside
          id="cms-sidebar"
          className={`cms-rail ${mobileNavOpen ? 'cms-rail-open' : ''}`}
          aria-label="Workspace navigation"
        >
          <div className="cms-rail-header">
            <div className="cms-brand">
              {effectiveTheme.brandName}
              {effectiveTheme.brandSubtitle && (
                <span className="cms-brand-sub">{effectiveTheme.brandSubtitle}</span>
              )}
            </div>
          </div>

          <div className="cms-org-box">
            <label htmlFor="org-switcher" className="cms-org-label">
              Organization
            </label>
            <select
              id="org-switcher"
              className="cms-org-select"
              value={orgId}
              onChange={(e) => {
                setOrgId(e.target.value);
                setContentPage(0);
                setContentCursors([undefined]);
                setContentHasMore(false);
                setContentNextCursor(null);
                setContentCounts(null);
                setContentSearch('');
                setContentStatusFilter('all');
                setAuditPage(0);
                setAuditCursors([undefined]);
                setAuditHasMore(false);
                setAuditNextCursor(null);
                setAuditQuery('');
                setContentTypeId(null);
                setContents([]);
                setLogs([]);
                setApiKeysList([]);
                setNotice(null);
              }}
            >
              {orgs.length === 0 ? (
                <option value={orgId}>Acme Editorial</option>
              ) : (
                orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <div className="cms-nav-group-label">Editorial</div>
            <nav className="cms-nav" aria-label="Editorial">
              <button
                type="button"
                className="cms-nav-item"
                aria-current={section === 'content' ? 'page' : undefined}
                onClick={() => navigate('/')}
              >
                <span>Content</span>
              </button>
              {canAccessWorkflow && (
                <button
                  type="button"
                  className="cms-nav-item"
                  aria-current={section === 'workflow' ? 'page' : undefined}
                  onClick={() => navigate('/workflow')}
                >
                  <span>Approval queue</span>
                </button>
              )}
              <button
                type="button"
                className="cms-nav-item"
                aria-current={section === 'media' ? 'page' : undefined}
                onClick={() => navigate('/media')}
              >
                <span>Media library</span>
              </button>
            </nav>
          </div>

          <div>
            <div className="cms-nav-group-label">Workspace & Security</div>
            <nav className="cms-nav" aria-label="Workspace and security">
              <button
                type="button"
                className="cms-nav-item"
                aria-current={section === 'appearance' ? 'page' : undefined}
                onClick={() => navigate('/appearance')}
              >
                <span>Appearance & UX</span>
              </button>
              {canManageUsers && (
                <button
                  type="button"
                  className="cms-nav-item"
                  aria-current={section === 'members' ? 'page' : undefined}
                  onClick={() => navigate('/members')}
                >
                  <span>Members & roles</span>
                </button>
              )}
              {canManageOrg && (
                <button
                  type="button"
                  className="cms-nav-item"
                  aria-current={section === 'webhooks' ? 'page' : undefined}
                  onClick={() => navigate('/webhooks')}
                >
                  <span>Webhooks</span>
                </button>
              )}
              {canReadAudit && (
                <button
                  type="button"
                  className="cms-nav-item"
                  aria-current={section === 'audit' ? 'page' : undefined}
                  onClick={() => navigate('/audit')}
                >
                  <span>Audit log</span>
                </button>
              )}
              {canManageKeys && (
                <button
                  type="button"
                  className="cms-nav-item"
                  aria-current={section === 'api-keys' ? 'page' : undefined}
                  onClick={() => navigate('/api-keys')}
                >
                  <span>API keys</span>
                </button>
              )}
            </nav>
          </div>

          <div className="cms-rail-footer">
            <button
              type="button"
              className="cms-nav-item"
              onClick={async () => {
                await auth.logout();
                navigate('/login');
              }}
            >
              <span>Sign out</span>
            </button>
            <button
              type="button"
              className="cms-nav-item"
              onClick={async () => {
                await auth.logoutAll();
                navigate('/login');
              }}
            >
              <span>Sign out all devices</span>
            </button>
          </div>
        </aside>

        <div className="cms-main">
          <header className="cms-topbar">
            <div className="cms-topbar-left">
              <button
                type="button"
                className="cms-btn cms-btn-sm cms-mobile-menu-btn"
                aria-expanded={mobileNavOpen}
                aria-controls="cms-sidebar"
                onClick={() => setMobileNavOpen((open) => !open)}
              >
                Menu
              </button>
              <button
                type="button"
                className="cms-btn cms-btn-sm"
                aria-pressed={sidebarCollapsed}
                onClick={() =>
                  handleUpdatePersonalPrefs({
                    ...personalPrefs,
                    sidebarCollapsed: !sidebarCollapsed,
                  })
                }
                title={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
              >
                {sidebarCollapsed ? 'Show sidebar' : 'Focus view'}
              </button>
              <p className="cms-page-crumb">
                {activeOrgName} / {SECTION_LABELS[section]}
              </p>
            </div>

            <div className="cms-topbar-right">
              <button
                type="button"
                className="cms-btn cms-btn-sm"
                aria-label={`Switch to ${resolvedColorMode === 'light' ? 'dark' : 'light'} theme`}
                onClick={() =>
                  handleUpdatePersonalPrefs({
                    ...personalPrefs,
                    colorMode: resolvedColorMode === 'light' ? 'dark' : 'light',
                  })
                }
              >
                {resolvedColorMode === 'light' ? 'Dark mode' : 'Light mode'}
              </button>
              <span className="cms-user-pill" title={auth.user?.email}>
                {auth.user?.email}
              </span>
            </div>
          </header>

          <main id="main-workspace" className="cms-workspace" tabIndex={-1}>
            <AlertBanner notice={notice} onDismiss={() => setNotice(null)} />

            {section === 'content' && (
              <ContentPage
                key={orgId}
                orgId={orgId}
                currentUserId={auth.user?.userId}
                contentTypeId={contentTypeId}
                availableLocales={orgLocales}
                mediaLibrary={mediaAssetsList}
                contents={contents}
                counts={contentCounts}
                search={contentSearch}
                statusFilter={contentStatusFilter}
                page={contentPage}
                hasMore={contentHasMore}
                loading={loadingData}
                canCreateContent={canCreateContent}
                canUpdateAny={canUpdateAny}
                canUpdateOwn={canUpdateOwn}
                canDeleteAny={canDeleteAny}
                canDeleteOwn={canDeleteOwn}
                showStats={effectiveTheme.showContentStats}
                onSearchChange={handleContentSearchChange}
                onStatusFilterChange={handleContentStatusChange}
                onPageChange={handleContentPageChange}
                onRefresh={loadContents}
                onNotify={setNotice}
              />
            )}

            {section === 'workflow' && (
              <WorkflowPage
                key={orgId}
                orgId={orgId}
                currentUserId={auth.user?.userId}
                contents={contents}
                page={contentPage}
                hasMore={contentHasMore}
                loading={loadingData}
                canSubmitAny={canSubmitAny}
                canSubmitOwn={canSubmitOwn}
                canReview={canReview}
                canPublish={canPublish}
                onPageChange={handleContentPageChange}
                onRefresh={loadContents}
                onNotify={setNotice}
              />
            )}

            {section === 'media' && (
              <MediaPage
                key={orgId}
                orgId={orgId}
                assets={mediaAssetsList}
                loading={loadingData}
                canUpload={canCreateContent}
                canDelete={canDeleteAny}
                onRefresh={loadMedia}
                onNotify={setNotice}
              />
            )}

            {section === 'webhooks' && canManageOrg && (
              <WebhooksPage
                key={orgId}
                orgId={orgId}
                endpoints={webhookEndpoints}
                deliveries={webhookDeliveries}
                loading={loadingData}
                onRefresh={loadWebhooks}
                onNotify={setNotice}
              />
            )}

            {section === 'members' && canManageUsers && (
              <OrgSettingsPage
                key={orgId}
                orgId={orgId}
                members={membersList}
                roles={rolesList}
                contentTypes={contentTypesList}
                locales={orgLocales}
                loading={loadingData}
                canManageOrg={canManageOrg}
                canManageRoles={canManageRoles}
                onRefresh={loadOrgSettings}
                onNotify={setNotice}
              />
            )}

            {section === 'appearance' && (
              <AppearancePage
                key={orgId}
                orgId={orgId}
                orgTheme={orgTheme}
                personalPrefs={personalPrefs}
                canManageOrgTheme={canManageOrg}
                savingOrgTheme={savingOrgTheme}
                onUpdatePersonalPrefs={handleUpdatePersonalPrefs}
                onResetPersonalPrefs={handleResetPersonalPrefs}
                onChangeOrgDraft={setOrgTheme}
                onSaveOrgTheme={handleSaveOrgTheme}
                onNotify={setNotice}
              />
            )}

            {section === 'audit' &&
              (canReadAudit ? (
                <AuditPage
                  key={orgId}
                  logs={logs}
                  query={auditQuery}
                  page={auditPage}
                  hasMore={auditHasMore}
                  loading={loadingData}
                  onQueryChange={handleAuditQueryChange}
                  onPageChange={handleAuditPageChange}
                  onRefresh={loadAuditLogs}
                />
              ) : (
                <div className="cms-panel cms-empty-state">
                  <p className="cms-empty-title">Access restricted</p>
                  <p className="cms-empty-desc">
                    Your role does not include permission to read organization audit logs.
                  </p>
                </div>
              ))}

            {section === 'api-keys' &&
              (canManageKeys ? (
                <ApiKeysPage
                  key={orgId}
                  orgId={orgId}
                  apiKeys={apiKeysList}
                  loading={loadingData}
                  onRefresh={loadApiKeys}
                  onNotify={setNotice}
                />
              ) : (
                <div className="cms-panel cms-empty-state">
                  <p className="cms-empty-title">Access restricted</p>
                  <p className="cms-empty-desc">
                    Your role does not include permission to manage API keys.
                  </p>
                </div>
              ))}
          </main>
        </div>
      </div>
    </ProtectedRoute>
  );
}
