import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { OfficerDashboard } from './components/OfficerDashboard';
import { OfficerLogin } from './components/OfficerLogin';
import { PublicPlaceholder } from './components/PublicPlaceholder';
import { isSupabaseConfigured, supabase } from './lib/supabase';

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

export function App() {
  const [pathname, setPathname] = useState<string>(() =>
    normalizePath(window.location.pathname),
  );
  const [session, setSession] = useState<Session | null>(null);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(
    isSupabaseConfigured,
  );

  const navigate = useCallback((to: string) => {
    const nextPath = normalizePath(to);
    if (nextPath !== normalizePath(window.location.pathname)) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
  }, []);

  useEffect(() => {
    function handlePopState() {
      setPathname(normalizePath(window.location.pathname));
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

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

  if (pathname === '/admin') {
    if (!isSupabaseConfigured || !supabase) {
      return (
        <main className="placeholder-shell">
          <div className="placeholder-card">
            <span className="eyebrow">Setup Required</span>
            <h1>Supabase Not Configured</h1>
            <p className="muted">
              Copy <code>.env.example</code> to <code>.env.local</code> and set{' '}
              <code>VITE_SUPABASE_URL</code> and{' '}
              <code>VITE_SUPABASE_ANON_KEY</code> to access the Officer
              Dashboard.
            </p>
            <div className="placeholder-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => navigate('/')}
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
      return <OfficerLogin onNavigateHome={() => navigate('/')} />;
    }

    return (
      <OfficerDashboard
        officerEmail={session.user.email ?? 'Officer'}
        onNavigateHome={() => navigate('/')}
      />
    );
  }

  return <PublicPlaceholder onNavigateAdmin={() => navigate('/admin')} />;
}

export default App;
