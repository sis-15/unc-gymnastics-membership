import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { MemberLandingPage } from './components/MemberLandingPage';

const AdminRoute = lazy(() => import('./components/AdminRoute'));

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

export function App() {
  const [pathname, setPathname] = useState<string>(() =>
    normalizePath(window.location.pathname),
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

  if (pathname === '/admin') {
    return (
      <Suspense
        fallback={
          <main className="placeholder-shell">
            <p className="loading-state">Loading officer dashboard…</p>
          </main>
        }
      >
        <AdminRoute onNavigateHome={() => navigate('/')} />
      </Suspense>
    );
  }

  return <MemberLandingPage onNavigateAdmin={() => navigate('/admin')} />;
}

export default App;
