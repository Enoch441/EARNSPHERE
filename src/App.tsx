import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, setAuthToken } from './lib/api.ts';
import { PublicLayout } from './components/PublicLayout.tsx';
import { PublicPages } from './pages/PublicPages.tsx';
import { AuthPages } from './pages/AuthPages.tsx';
import { MemberDashboard } from './pages/MemberDashboard.tsx';
import { BusinessDashboard } from './pages/BusinessDashboard.tsx';
import { AdminOwnerDashboard } from './pages/AdminOwnerDashboard.tsx';
import type { BootstrapData, MeResponse } from './types.ts';

function getInitialPage(): string {
  if (typeof window === 'undefined') return 'home';
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash.toLowerCase();
  if (
    path === '/owner-portal' ||
    path === '/owner-access' ||
    path === '/owner-setup' ||
    params.get('portal') === 'owner' ||
    hash === '#owner-portal' ||
    hash === '#owner-access'
  ) {
    return 'owner-setup';
  }
  return 'home';
}

export default function App() {
  const [page, setPage] = useState<string>(getInitialPage);
  const [registerRole, setRegisterRole] = useState<'member' | 'business'>('member');
  const [bootstrap, setBootstrap] = useState<BootstrapData | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [loadError, setLoadError] = useState<string>('');

  const loadBootstrap = useCallback(async () => {
    try {
      const data = await apiRequest<BootstrapData>('/api/public/bootstrap');
      setBootstrap(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach EARNSPHERE API');
    }
  }, []);

  const loadMe = useCallback(async () => {
    try {
      const data = await apiRequest<MeResponse>('/api/auth/me');
      setMe(data);
      setPage('dashboard');
    } catch {
      setMe(null);
    }
  }, []);

  const restoreSession = useCallback(async () => {
    try {
      const data = await apiRequest<{ authenticated: boolean } & Partial<MeResponse>>('/api/auth/session');
      if (data.authenticated && data.user) {
        setMe({
          user: data.user,
          wallet: data.wallet ?? null,
          business: data.business ?? null,
          unreadNotifications: data.unreadNotifications ?? 0,
        });
        setPage('dashboard');
      } else {
        setMe(null);
      }
    } catch {
      setMe(null);
    } finally {
      setSessionReady(true);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
    restoreSession();
  }, [loadBootstrap, restoreSession]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey || e.altKey) && e.shiftKey && e.key.toLowerCase() === 'o' && !me) {
        e.preventDefault();
        setPage('owner-setup');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [me]);

  const handleNavigate = (nextPage: string, opts?: { registerRole?: 'member' | 'business' }) => {
    if (opts?.registerRole) {
      setRegisterRole(opts.registerRole);
    }
    setPage(nextPage);
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout cleanup
    }
    setAuthToken(null);
    setMe(null);
    setPage('home');
  };

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA] p-6">
        <div className="max-w-md w-full bg-white p-6 rounded-xl border border-slate-200 text-center space-y-3">
          <h1 className="font-display text-lg font-bold text-[#0B192C]">EARNSPHERE Unavailable</h1>
          <p className="text-xs text-slate-600">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoadError('');
              loadBootstrap();
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0B192C] rounded-lg"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!bootstrap || !sessionReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8F9FA]">
        <div className="text-sm font-medium text-slate-500">Loading EARNSPHERE...</div>
      </div>
    );
  }

  if (page === 'dashboard' && me) {
    if (me.user.role === 'member') {
      return (
        <MemberDashboard
          me={me}
          bootstrap={bootstrap}
          onRefreshMe={loadMe}
          onGoPublic={() => setPage('home')}
          onLogout={handleLogout}
        />
      );
    }
    if (me.user.role === 'business') {
      return (
        <BusinessDashboard
          me={me}
          bootstrap={bootstrap}
          onRefreshMe={loadMe}
          onGoPublic={() => setPage('home')}
          onLogout={handleLogout}
        />
      );
    }
    return (
      <AdminOwnerDashboard
        me={me}
        bootstrap={bootstrap}
        onRefreshBootstrap={loadBootstrap}
        onGoPublic={() => setPage('home')}
        onLogout={handleLogout}
      />
    );
  }

  const isAuthPage = ['login', 'register', 'verify-email', 'owner-setup'].includes(page);

  return (
    <PublicLayout currentPage={page} onNavigate={handleNavigate} me={me} onLogout={handleLogout}>
      {isAuthPage ? (
        <AuthPages
          mode={page as 'login' | 'register' | 'verify-email' | 'owner-setup'}
          initialRegisterRole={registerRole}
          bootstrap={bootstrap}
          onAuthenticated={async () => {
            await loadMe();
            await loadBootstrap();
          }}
          onNavigate={handleNavigate}
        />
      ) : (
        <PublicPages page={page} bootstrap={bootstrap} onNavigate={handleNavigate} />
      )}
    </PublicLayout>
  );
}
