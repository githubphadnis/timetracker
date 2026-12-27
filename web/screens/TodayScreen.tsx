import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  apiClient,
  errorMessage,
  isApiError,
  type MeResponse,
  type OpenEntry,
} from '../lib/api.js';
import { useSession } from '../lib/useSession.js';
import { useShiftReminder } from '../lib/useShiftReminder.js';
import { formatDuration, formatTime } from '../lib/format.js';
import { StatusCard } from '../components/StatusCard.tsx';
import { ToastContainer, useToasts } from '../components/Toast.tsx';

function openEntryFromDetails(details: unknown): OpenEntry | null {
  if (!details || typeof details !== 'object') return null;
  const raw = (details as { openEntry?: unknown }).openEntry;
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const id = Number(row.id);
  const startAt = Number(row.startAt);
  const workDate = row.workDate;
  if (!Number.isInteger(id) || id <= 0) return null;
  if (typeof workDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return null;
  if (!Number.isFinite(startAt)) return null;
  return { id, workDate, startAt };
}

export default function TodayScreen() {
  const { startStatusTicker, logout } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const { toasts, success, error, dismiss } = useToasts();

  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<'in' | 'out' | null>(null);

  // Shift reminder state
  const [shiftStartAt, setShiftStartAt] = useState<number | null>(null);
  const [shiftEntryId, setShiftEntryId] = useState<number | null>(null);

  const handleBeep = useCallback(
    (hours: number) => {
      success(`${hours} hours logged — still working?`, 3000);
    },
    [success],
  );

  const isAdmin = me?.user.role === 'admin';

  useShiftReminder({
    startAt: shiftStartAt,
    entryId: shiftEntryId,
    active: !isAdmin && shiftStartAt !== null && shiftEntryId !== null,
    onBeep: handleBeep,
  });

  const loadMe = useCallback(async (): Promise<MeResponse | null> => {
    try {
      const data = await apiClient.me();
      setMe(data);
      setShiftStartAt(data.openEntry?.startAt ?? null);
      setShiftEntryId(data.openEntry?.id ?? null);
      return data;
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return null;
      }
      error(errorMessage(err, 'Could not load your status.'));
      return null;
    }
  }, [error, logout]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void loadMe().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [loadMe]);

  useEffect(() => {
    const flash = (location.state as { flash?: unknown } | null)?.flash;
    if (typeof flash !== 'string') return;
    success(flash);
    navigate(location.pathname, { replace: true, state: null });
  }, [location, navigate, success]);

  useEffect(() => {
    const stop = startStatusTicker((openEntry) => {
      setShiftStartAt(openEntry?.startAt ?? null);
      setShiftEntryId(openEntry?.id ?? null);
      setNow(Date.now());
      setMe((prev) => (prev ? { ...prev, openEntry } : prev));
    });
    return stop;
  }, [startStatusTicker]);

  // Keeps the live duration on the status card ticking every 30 seconds.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleClockIn = async () => {
    if (busy !== null || me?.openEntry) return;
    setBusy('in');
    try {
      const { entry } = await apiClient.clockIn();
      const openEntry: OpenEntry = { id: entry.id, workDate: entry.workDate, startAt: entry.startAt };
      setMe((prev) => (prev ? { ...prev, openEntry } : prev));
      setShiftStartAt(entry.startAt);
      setShiftEntryId(entry.id);
      setNow(Date.now());
      if (navigator.vibrate) navigator.vibrate(30);
      success(`Clocked in at ${formatTime(entry.startAt)} ✓`);
      void loadMe();
    } catch (err) {
      if (isApiError(err) && err.code === 'ALREADY_CLOCKED_IN') {
        const open = openEntryFromDetails(err.details);
        if (open) {
          setMe((prev) => (prev ? { ...prev, openEntry: open } : prev));
          setShiftStartAt(open.startAt);
          setShiftEntryId(open.id);
        }
        error('You are still clocked in. Ask an admin to close an old shift.');
      } else if (isApiError(err) && err.status === 401) {
        void logout();
      } else {
        error(errorMessage(err, 'Could not clock in. Try again.'));
      }
    } finally {
      setBusy(null);
    }
  };

  const handleClockOut = async () => {
    if (busy !== null || !me?.openEntry) return;
    setBusy('out');
    try {
      const { entry } = await apiClient.clockOut();
      setMe((prev) => (prev ? { ...prev, openEntry: null } : prev));
      setShiftStartAt(null);
      setShiftEntryId(null);
      if (navigator.vibrate) navigator.vibrate(30);
      success(`Clocked out at ${formatTime(entry.endAt)} ✓`);
      void loadMe();
    } catch (err) {
      if (isApiError(err) && err.code === 'NOT_CLOCKED_IN') {
        error('You are not clocked in.');
        void loadMe();
      } else if (isApiError(err) && err.status === 401) {
        void logout();
      } else {
        error(errorMessage(err, 'Could not clock out. Try again.'));
      }
    } finally {
      setBusy(null);
    }
  };

  if (loading && !me) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4">
        <div className="h-12 w-12 animate-pulse rounded-full bg-green-700" aria-hidden="true" />
        <p className="mt-4 text-base text-slate-600">Loading…</p>
      </div>
    );
  }

  if (!me) return null;

  const { user, openEntry } = me;

  if (user.role === 'admin') {
    const linkBase =
      'flex min-h-[72px] w-full items-center justify-center rounded-xl px-4 text-lg font-bold shadow-sm transition-colors active:scale-[0.98] focus:outline-none focus-visible:ring-4 focus-visible:ring-green-300';
    return (
      <div className="min-h-dvh bg-slate-50">
        <header className="px-4 pb-2 pt-[calc(1.5rem_+_env(safe-area-inset-top))]">
          <div className="mx-auto max-w-sm">
            <h1 className="text-2xl font-bold text-slate-900">Hi {user.name}</h1>
            {user.label ? <p className="text-base text-slate-600">{user.label}</p> : null}
          </div>
        </header>

        <main className="mx-auto max-w-sm px-4 py-4 pb-[calc(2rem_+_env(safe-area-inset-bottom))]">
          <section
            aria-label="Admin status"
            className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-center shadow-sm"
          >
            <h2 className="text-2xl font-bold text-slate-800">Admin account</h2>
            <p className="mt-2 text-base text-slate-600">
              You don&apos;t need to punch in or out.
            </p>
          </section>

          <nav aria-label="Admin actions" className="mt-6 flex flex-col gap-3">
            <Link
              to="/admin/users"
              className={`${linkBase} border-2 border-green-800 bg-green-700 text-white hover:bg-green-800`}
            >
              Users
            </Link>
            <Link
              to="/admin/entries"
              className={`${linkBase} border-2 border-green-800 bg-white text-green-800 hover:bg-green-50`}
            >
              Entries
            </Link>
            <Link
              to="/admin/pay"
              className={`${linkBase} border-2 border-green-800 bg-white text-green-800 hover:bg-green-50`}
            >
              Monthly Summary
            </Link>
            <Link
              to="/export"
              className={`${linkBase} border-2 border-green-800 bg-white text-green-800 hover:bg-green-50`}
            >
              Export CSV
            </Link>
            <Link
              to="/calendar"
              className={`${linkBase} border-2 border-green-800 bg-white text-green-800 hover:bg-green-50`}
            >
              Staff Calendar
            </Link>
            <Link
              to="/admin/settings"
              className={`${linkBase} border-2 border-green-800 bg-white text-green-800 hover:bg-green-50`}
            >
              Settings
            </Link>
          </nav>

          <footer className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-base">
            <Link
              to="/my-pay"
              className="inline-flex min-h-[48px] items-center font-semibold text-green-800 hover:underline"
            >
              My Pay
            </Link>
            <Link
              to="/change-pin"
              className="inline-flex min-h-[48px] items-center font-semibold text-green-800 hover:underline"
            >
              Change PIN
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex min-h-[48px] items-center font-semibold text-slate-600 hover:underline"
            >
              Sign out
            </button>
          </footer>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="px-4 pb-2 pt-[calc(1.5rem_+_env(safe-area-inset-top))]">
        <div className="mx-auto max-w-sm">
          <h1 className="text-2xl font-bold text-slate-900">Hi {user.name}</h1>
          {user.label ? <p className="text-base text-slate-600">{user.label}</p> : null}
        </div>
      </header>

      <main className="mx-auto max-w-sm px-4 py-4 pb-[calc(2rem_+_env(safe-area-inset-bottom))]">
        <StatusCard
          status={openEntry ? 'clocked-in' : 'not-clocked-in'}
          since={openEntry ? formatTime(openEntry.startAt) : undefined}
          duration={openEntry ? formatDuration(openEntry.startAt, now) : undefined}
          onClockIn={() => void handleClockIn()}
          onClockOut={() => void handleClockOut()}
          disabledIn={openEntry !== null || busy !== null}
          disabledOut={openEntry === null || busy !== null}
          inReason="Already clocked in"
          outReason="Not clocked in yet"
        />

        <footer className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-base">
          <Link
            to="/week"
            className="inline-flex min-h-[48px] items-center font-semibold text-green-800 hover:underline"
          >
            My Week
          </Link>
          <Link
            to="/my-pay"
            className="inline-flex min-h-[48px] items-center font-semibold text-green-800 hover:underline"
          >
            My Pay
          </Link>
          <Link
            to="/change-pin"
            className="inline-flex min-h-[48px] items-center font-semibold text-green-800 hover:underline"
          >
            Change PIN
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex min-h-[48px] items-center font-semibold text-slate-600 hover:underline"
          >
            Sign out
          </button>
        </footer>

        <ToastContainer toasts={toasts} onDismiss={dismiss} />
      </main>
    </div>
  );
}
