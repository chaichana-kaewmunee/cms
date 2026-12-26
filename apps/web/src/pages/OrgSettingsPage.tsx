import { useState, type FormEvent } from 'react';
import { StatusBadge } from '../components/StatusBadge';
import type { NoticeMessage } from '../components/AlertBanner';
import {
  cmsApi,
  type OrgLocale,
  type OrgMemberSummary,
  type OrgRoleSummary,
} from '../services/api';

interface OrgSettingsPageProps {
  orgId: string;
  members: OrgMemberSummary[];
  roles: OrgRoleSummary[];
  contentTypes: Array<{ id: string; name: string }>;
  locales: OrgLocale[];
  loading: boolean;
  canManageOrg: boolean;
  canManageRoles: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (notice: NoticeMessage) => void;
}

export function OrgSettingsPage({
  orgId,
  members,
  roles,
  contentTypes,
  locales,
  loading,
  canManageOrg,
  canManageRoles,
  onRefresh,
  onNotify,
}: OrgSettingsPageProps) {
  const [newTypeName, setNewTypeName] = useState('');
  const [newLocaleCode, setNewLocaleCode] = useState('');
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  const handleAssignRole = async (memberId: string, roleId: string) => {
    setBusyMemberId(memberId);
    const res = await cmsApi.assignMemberRole(orgId, memberId, roleId);
    setBusyMemberId(null);
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      return;
    }
    onNotify({ type: 'success', text: `Updated role to "${res.data.roleName}".` });
    await onRefresh();
  };

  const handleAddType = async (e: FormEvent) => {
    e.preventDefault();
    const res = await cmsApi.createContentType(orgId, newTypeName.trim());
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      return;
    }
    setNewTypeName('');
    onNotify({ type: 'success', text: `Created content type "${res.data.name}".` });
    await onRefresh();
  };

  const handleAddLocale = async (e: FormEvent) => {
    e.preventDefault();
    const res = await cmsApi.createLocale(orgId, newLocaleCode.trim());
    if (!res.ok) {
      onNotify({ type: 'error', text: res.error });
      return;
    }
    setNewLocaleCode('');
    onNotify({ type: 'success', text: `Added locale "${res.data.localeCode}".` });
    await onRefresh();
  };

  return (
    <>
      <div className="cms-page-header">
        <div>
          <h1 className="cms-page-title">Members, roles & structure</h1>
          <p className="cms-page-desc">
            Manage organization RBAC assignments, content types, and supported BCP-47 locales.
          </p>
        </div>
      </div>

      <div className="cms-panel cms-panel-flush">
        <div className="cms-toolbar">
          <h2 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: 700 }}>Members</h2>
          <span className="cms-hint">{members.length} total</span>
        </div>
        {loading ? (
          <div className="cms-empty-state" role="status">
            Loading members...
          </div>
        ) : (
          <div className="cms-table-wrap">
            <table className="cms-table">
              <thead>
                <tr>
                  <th scope="col">Email</th>
                  <th scope="col">Status</th>
                  <th scope="col">Role</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const currentRoleId = m.roles[0]?.id ?? '';
                  return (
                    <tr key={m.id}>
                      <td style={{ fontWeight: 600 }}>{m.email}</td>
                      <td>
                        <StatusBadge status={m.status} />
                      </td>
                      <td>
                        {canManageRoles ? (
                          <select
                            aria-label={`Role for ${m.email}`}
                            className="cms-select"
                            style={{ width: 'auto' }}
                            disabled={busyMemberId === m.id}
                            value={currentRoleId}
                            onChange={(e) => void handleAssignRole(m.id, e.target.value)}
                          >
                            {roles.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span>{m.roles.map((r) => r.name).join(', ') || '—'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="cms-studio-grid">
        <section className="cms-panel" style={{ display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Content types</h2>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {contentTypes.map((ct) => (
              <code key={ct.id} className="cms-code">
                {ct.name}
              </code>
            ))}
          </div>
          {canManageOrg && (
            <form onSubmit={handleAddType} style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                required
                className="cms-input"
                placeholder="e.g. Landing Page"
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
              />
              <button type="submit" className="cms-btn cms-btn-primary">
                Add
              </button>
            </form>
          )}
        </section>

        <section className="cms-panel" style={{ display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>Locales (BCP-47)</h2>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {locales.map((l) => (
              <code key={l.id} className="cms-code">
                {l.localeCode}
                {l.isDefault ? ' (default)' : ''}
              </code>
            ))}
          </div>
          {canManageOrg && (
            <form onSubmit={handleAddLocale} style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                required
                className="cms-input"
                placeholder="e.g. ja-JP or fr-FR"
                value={newLocaleCode}
                onChange={(e) => setNewLocaleCode(e.target.value)}
              />
              <button type="submit" className="cms-btn cms-btn-primary">
                Add
              </button>
            </form>
          )}
        </section>
      </div>
    </>
  );
}
