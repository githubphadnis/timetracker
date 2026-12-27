import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient, errorMessage, isApiError, type Entry } from '../lib/api.js';
import { addDays, getWeekBounds } from '@shared/time.js';
import { formatDurationMinutes, formatWorkDate } from '../lib/format.js';
import { useSession } from '../lib/useSession.js';
import { EntryRow } from '../components/EntryRow.tsx';
import { WeekNav } from '../components/WeekNav.tsx';
import { ToastContainer, useToasts } from '../components/Toast.tsx';

export default function WeekScreen() {
  const { logout } = useSession();
  const { toasts, error, dismiss } = useToasts();

  const [weekFrom, setWeekFrom] = useState(() => getWeekBounds(formatWorkDate(Date.now())).from);
  const weekTo = addDays(weekFrom, 6);

  const [entries, setEntries] = useState<Entry[]>([]);
  const [totalMinutes, setTotalMinutes] = useState(0);
  const [loading, setLoading] = useState(true);

  const handleError = useCallback(
    (err: unknown, fallback: string) => {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      error(errorMessage(err, fallback));
    },
    [error, logout],
  );

  const loadWeek = useCallback(
    async (from: string, to: string) => {
      setLoading(true);
      try {
        const data = await apiClient.entries(from, to);
        setEntries(data.entries);
        setTotalMinutes(data.days.reduce((sum, day) => sum + day.totalMinutes, 0));
      } catch (err) {
        setEntries([]);
        setTotalMinutes(0);
        handleError(err, 'Could not load your week.');
      } finally {
        setLoading(false);
      }
    },
    [handleError],
  );

  useEffect(() => {
    void loadWeek(weekFrom, weekTo);
  }, [loadWeek, weekFrom, weekTo]);

  const handlePrev = () => setWeekFrom((from) => addDays(from, -7));
  const handleNext = () => setWeekFrom((from) => addDays(from, 7));

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-4 pb-2 pt-[calc(0.5rem_+_env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-sm items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline"
          >
            ← Today
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex min-h-[48px] items-center px-2 text-base font-semibold text-slate-600 hover:underline"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-sm px-4 pb-[calc(2rem_+_env(safe-area-inset-bottom))] py-6">
        <div className="mb-4">
          <h1 className="text-2xl font-bold text-slate-900">My Week</h1>
          <p className="text-base text-slate-600">{formatDurationMinutes(totalMinutes)} this week</p>
        </div>

        <WeekNav from={weekFrom} to={weekTo} onPrev={handlePrev} onNext={handleNext} />

        <p className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-base text-slate-600">
          Read-only. Ask an admin to correct a missed entry.
        </p>

        <div className="mt-4 space-y-3">
          {loading ? (
            <div className="flex h-32 items-center justify-center text-base text-slate-500">Loading…</div>
          ) : entries.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-4 text-center">
              <p className="text-base text-slate-600">No hours this week yet.</p>
            </div>
          ) : (
            entries.map((entry) => <EntryRow key={entry.id} entry={entry} />)
          )}
        </div>

        <ToastContainer toasts={toasts} onDismiss={dismiss} />
      </main>
    </div>
  );
}
