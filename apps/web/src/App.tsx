import { useState } from 'react';
import { BlockEditor } from './editors/BlockEditor';

type NavSection = 'content' | 'workflow' | 'audit' | 'api-keys';

export function App() {
  const [section, setSection] = useState<NavSection>('content');
  const [status, setStatus] = useState<'Draft' | 'In review'>('Draft');

  return (
    <div className="cms-shell">
      <aside className="cms-rail">
        <div className="cms-brand">Secure CMS</div>
        <div className="cms-org-box">
          <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Organization</div>
          <div style={{ fontWeight: 600, marginTop: 2 }}>Acme Editorial</div>
        </div>
        <nav className="cms-nav" aria-label="Primary">
          <button
            type="button"
            className="cms-nav-item"
            aria-current={section === 'content' ? 'page' : undefined}
            onClick={() => setSection('content')}
          >
            Content
          </button>
          <button
            type="button"
            className="cms-nav-item"
            aria-current={section === 'workflow' ? 'page' : undefined}
            onClick={() => setSection('workflow')}
          >
            Approval queue
          </button>
          <button
            type="button"
            className="cms-nav-item"
            aria-current={section === 'audit' ? 'page' : undefined}
            onClick={() => setSection('audit')}
          >
            Audit log
          </button>
          <button
            type="button"
            className="cms-nav-item"
            aria-current={section === 'api-keys' ? 'page' : undefined}
            onClick={() => setSection('api-keys')}
          >
            API keys
          </button>
        </nav>
      </aside>

      <div className="cms-main">
        <header className="cms-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="cms-status-pill">{status}</span>
            <span style={{ fontSize: '0.8125rem', color: 'var(--ink-muted)' }}>Revision 1</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="cms-btn"
              onClick={() => setStatus(status === 'Draft' ? 'In review' : 'Draft')}
            >
              {status === 'Draft' ? 'Submit for review' : 'Return to draft'}
            </button>
          </div>
        </header>

        <main className="cms-workspace">
          {section === 'content' && (
            <BlockEditor onSave={() => setStatus('Draft')} />
          )}
          {section !== 'content' && (
            <div className="cms-block-card">
              <h2 style={{ marginTop: 0, fontSize: '1.125rem' }}>
                {section === 'workflow'
                  ? 'Approval queue'
                  : section === 'audit'
                    ? 'Audit log'
                    : 'API keys'}
              </h2>
              <p style={{ color: 'var(--ink-muted)', marginBottom: 0 }}>
                Connect to the API server to view live organization records.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
