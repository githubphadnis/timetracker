import { useCallback, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { apiClient, errorMessage, isApiError, type SessionUser } from '../lib/api.js';
import { DEFAULT_TIME_ZONE } from '@shared/time.js';
import { setActiveTimeZone } from '../lib/format.js';
import { BigButton } from './BigButton.tsx';

const ADMIN_ONLY_PATHS = new Set([
  '/admin/users',
  '/admin/entries',
  '/admin/pay',
  '/admin/settings',
  '/export',
  '/calendar',
]);

export interface AuthContext {
  user: SessionUser;
  timeZone: string;
  applyTimeZone: (timeZone: string) => void;
  setPinChanged: () => void;
}

function LoadingScreen() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4">
      <div className="h-12 w-12 animate-pulse rounded-full bg-green-700" aria-hidden="true" />
      <p className="mt-4 text-base text-slate-600">Loading…</p>
    </div>
  );
}

/**
 * Shared auth check for every signed-in route: redirects to /login on 401 and
 * forces /change-pin while the user still has a temporary PIN.
 */
export default function AuthGate() {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [timeZone, setTimeZone] = useState(DEFAULT_TIME_ZONE);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);

  const applyTimeZone = useCallback((next: string) => {
    setActiveTimeZone(next);
    setTimeZone(next);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(null);
    try {
      const data = await apiClient.me();
      applyTimeZone(data.timeZone);
      setUser(data.user);
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setFailed(errorMessage(err, 'Could not check your sign-in.'));
    } finally {
      setLoading(false);
    }
  }, [navigate, applyTimeZone]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (user?.mustChangePin && location.pathname !== '/change-pin') {
      navigate('/change-pin', { replace: true });
    }
  }, [user, location.pathname, navigate]);

  const setPinChanged = useCallback(() => {
    setUser((prev) => (prev ? { ...prev, mustChangePin: false } : prev));
  }, []);

  if (loading) return <LoadingScreen />;

  if (failed) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-xl border border-red-200 bg-red-50 p-4 text-center">
          <p className="text-base text-red-800">{failed}</p>
          <BigButton onClick={() => void load()} variant="outline" className="mt-4">
            Try again
          </BigButton>
        </div>
      </div>
    );
  }

  if (!user) return <LoadingScreen />;

  if (user.mustChangePin && location.pathname !== '/change-pin') {
    return <LoadingScreen />;
  }

  if (user.role !== 'admin' && ADMIN_ONLY_PATHS.has(location.pathname)) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">Admin only</h1>
          <p className="mt-2 text-base text-slate-600">You don't have permission to view this page.</p>
          <Link
            to="/"
            className="mt-6 inline-flex min-h-[48px] items-center justify-center rounded-xl border-2 border-slate-900 bg-white px-6 text-base font-bold text-slate-900 hover:bg-slate-100"
          >
            ← Back to Today
          </Link>
        </div>
      </div>
    );
  }

  const context: AuthContext = { user, timeZone, applyTimeZone, setPinChanged };
  return <Outlet context={context} />;
}
