import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { OfficerDashboard } from './OfficerDashboard';
import { OfficerLogin } from './OfficerLogin';
import { ThemeToggle } from './ThemeToggle';

interface AdminRouteProps {
  onNavigateHome: () => void;
}

export default function AdminRoute({ onNavigateHome }: AdminRouteProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(
    isSupabaseConfigured,
  );

  useEffect(() => {
    if (!supabase) {
      return;
    }

    let mounted = true;

    void supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data.session ?? null);
        setCheckingAuth(false);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (mounted) {
        setSession(nextSession);
        setCheckingAuth(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  if (!isSupabaseConfigured || !supabase) {
    return (
      <main className="placeholder-shell">
        <div className="placeholder-card">
          <div className="card-top-row">
            <span className="eyebrow">Setup Required</span>
            <ThemeToggle />
          </div>
          <h1>Supabase Not Configured</h1>
          <p className="muted">
            Copy <code>.env.example</code> to <code>.env.local</code> and set{' '}
            <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> to access the Officer Dashboard.
          </p>
          <div className="placeholder-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onNavigateHome}
            >
              ← Back to Member Page
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (checkingAuth) {
    return (
      <main className="placeholder-shell">
        <p className="loading-state">Checking officer session…</p>
      </main>
    );
  }

  if (!session) {
    return <OfficerLogin onNavigateHome={onNavigateHome} />;
  }

  return (
    <OfficerDashboard
      officerEmail={session.user.email ?? 'Officer'}
      onNavigateHome={onNavigateHome}
    />
  );
}
