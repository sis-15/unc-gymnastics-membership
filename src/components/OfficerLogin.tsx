import { useState, type FormEvent } from 'react';
import { requireSupabase } from '../lib/supabase';
import { SpotlightCard } from './SpotlightCard';
import { ThemeToggle } from './ThemeToggle';

interface OfficerLoginProps {
  onNavigateHome: () => void;
}

export function OfficerLogin({ onNavigateHome }: OfficerLoginProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      const supabase = requireSupabase();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setErrorMessage(error.message);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to sign in.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <SpotlightCard className="auth-card">
        <div className="auth-header">
          <div className="card-top-row">
            <span className="eyebrow">UNC Club Gymnastics</span>
            <ThemeToggle />
          </div>
          <h1>Officer Sign In</h1>
          <p className="muted">
            Sign in with your club officer account to manage DSE syncs, dues,
            and membership exceptions.
          </p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="officer@unc.edu"
              autoComplete="email"
              required
            />
          </label>

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>

          {errorMessage && (
            <div className="alert alert-error" role="alert">
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-full"
            disabled={submitting}
          >
            {submitting ? 'Signing in…' : 'Sign In'}
          </button>
        </form>

        <div className="auth-footer">
          <button
            type="button"
            className="btn-link"
            onClick={onNavigateHome}
          >
            ← Back to Member Page
          </button>
        </div>
      </SpotlightCard>
    </main>
  );
}
