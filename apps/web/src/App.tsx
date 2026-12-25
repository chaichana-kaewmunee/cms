import { useCallback, useEffect, useState } from 'react';
import { BlockEditor } from './editors/BlockEditor';
import { useAuth } from './hooks/useAuth';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LoginPage } from './pages/LoginPage';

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
  const [status, setStatus] = useState<'Draft' | 'In review'>('Draft');

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
    setPath(nextPath);
  }, []);

  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  if (path === '/login') {
    return <LoginPage onLogin={auth.login} onSuccess={() => navigate('/')} />;
  }

  const section = pathToSection(path);

  return (
    <ProtectedRoute auth={auth} onRedirect={navigate}>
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
              onClick={() => navigate('/')}
            >
              Content
            </button>
            <button
              type="button"
              className="cms-nav-item"
              aria-current={section === 'workflow' ? 'page' : undefined}
              onClick={() => navigate('/workflow')}
            >
              Approval queue
            </button>
            <button
              type="button"
              className="cms-nav-item"
              aria-current={section === 'audit' ? 'page' : undefined}
              onClick={() => navigate('/audit')}
            >
              Audit log
            </button>
            <button
              type="button"
              className="cms-nav-item"
              aria-current={section === 'api-keys' ? 'page' : undefined}
              onClick={() => navigate('/api-keys')}
            >
              API keys
            </button>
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
            {section === 'content' && <BlockEditor onSave={() => setStatus('Draft')} />}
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
    </ProtectedRoute>
  );
}
