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
        padding: 24,
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="cms-block-card"
        style={{ width: '100%', maxWidth: 380, padding: 28 }}
      >
        <h1 style={{ marginTop: 0, fontSize: '1.25rem' }}>Sign in to Secure CMS</h1>
        <p style={{ color: 'var(--ink-muted)', fontSize: '0.875rem', marginBottom: 20 }}>
          Enter your organization credentials to continue.
        </p>

        {error && (
          <div
            role="alert"
            style={{
              background: '#fef2f2',
              color: '#b91c1c',
              padding: '8px 12px',
              borderRadius: 6,
              fontSize: '0.875rem',
              marginBottom: 14,
            }}
          >
            {error}
          </div>
        )}

        <label style={{ display: 'block', fontSize: '0.875rem', marginBottom: 12 }}>
          Email
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{
              width: '100%',
              marginTop: 4,
              padding: '8px 10px',
              border: '1px solid var(--border-subtle)',
              borderRadius: 6,
            }}
          />
        </label>

        <label style={{ display: 'block', fontSize: '0.875rem', marginBottom: 18 }}>
          Password
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{
              width: '100%',
              marginTop: 4,
              padding: '8px 10px',
              border: '1px solid var(--border-subtle)',
              borderRadius: 6,
            }}
          />
        </label>

        <button
          type="submit"
          className="cms-btn cms-btn-primary"
          disabled={submitting}
          style={{ width: '100%' }}
        >
          {submitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
