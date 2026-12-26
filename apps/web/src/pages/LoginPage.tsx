import { useState, type FormEvent } from 'react';

interface LoginPageProps {
  onLogin: (email: string, password: string) => Promise<string | null>;
  onSuccess: () => void;
}

export function LoginPage({ onLogin, onSuccess }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    const err = await onLogin(email, password);
    setSubmitting(false);
    if (err) {
      setError(err);
    } else {
      onSuccess();
    }
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: '24px 16px',
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="cms-panel"
        style={{ width: '100%', maxWidth: 400, padding: 28, display: 'grid', gap: 16 }}
        noValidate={false}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700 }}>
            Sign in to Secure CMS
          </h1>
          <p style={{ color: 'var(--ink-muted)', fontSize: '0.875rem', margin: '6px 0 0' }}>
            Enter your organization account details to manage content.
          </p>
        </div>

        {error && (
          <div role="alert" className="cms-alert cms-alert-error">
            <span>{error}</span>
          </div>
        )}

        <div className="cms-field">
          <label htmlFor="login-email" className="cms-label">
            Email address
          </label>
          <input
            id="login-email"
            type="email"
            className="cms-input"
            autoComplete="email"
            required
            aria-invalid={error ? 'true' : undefined}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@organization.com"
          />
        </div>

        <div className="cms-field">
          <div className="cms-field-row">
            <label htmlFor="login-password" className="cms-label">
              Password
            </label>
            <span className="cms-hint">Minimum 8 characters</span>
          </div>
          <input
            id="login-password"
            type="password"
            className="cms-input"
            autoComplete="current-password"
            required
            minLength={8}
            aria-invalid={error ? 'true' : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <button
          type="submit"
          className="cms-btn cms-btn-primary"
          disabled={submitting}
          style={{ width: '100%', marginTop: 4 }}
        >
          {submitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
