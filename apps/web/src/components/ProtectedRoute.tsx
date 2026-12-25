import { useEffect, type ReactNode } from 'react';
import type { AuthState } from '../hooks/useAuth';

interface ProtectedRouteProps {
  auth: AuthState;
  onRedirect: (path: string) => void;
  children: ReactNode;
}

export function ProtectedRoute({ auth, onRedirect, children }: ProtectedRouteProps) {
  useEffect(() => {
    if (auth.status === 'unauthenticated') {
      onRedirect('/login');
    }
  }, [auth.status, onRedirect]);

  if (auth.status === 'loading') {
    return (
      <div className="cms-workspace">
        <p style={{ color: 'var(--ink-muted)' }}>Checking session...</p>
      </div>
    );
  }

  if (auth.status === 'unauthenticated') {
    return null;
  }

  return <>{children}</>;
}
