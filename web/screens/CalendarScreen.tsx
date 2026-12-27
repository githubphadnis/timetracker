import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient, errorMessage, isApiError, type CalendarDay } from '../lib/api.js';
import {
  formatMonthLabel,
  formatWorkDateLabel,
  getMonthGrid,
  getMonthRange,
  shiftMonth,
  todayWorkDate,
} from '../lib/format.js';
import { useSession } from '../lib/useSession.js';
import { BigButton } from '../components/BigButton.tsx';

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const NAV_BUTTON =
  'flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-slate-100 text-2xl font-bold text-slate-800 ' +
  'hover:bg-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600 ' +
  'disabled:opacity-50 disabled:pointer-events-none';

export default function CalendarScreen() {
  const { logout } = useSession();
  const today = todayWorkDate();

  const [monthAnchor, setMonthAnchor] = useState(() => getMonthRange(today).from);
  const [days, setDays] = useState<CalendarDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);

  const { from, to } = getMonthRange(monthAnchor);

  const loadMonth = useCallback(async () => {
    setLoading(true);
    setFailed(null);
    try {
      const rows = await apiClient.calendar(from, to);
      setDays(rows);
    } catch (err) {
      setDays([]);
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      if (isApiError(err) && err.status === 403) {
        setFailed("You don't have permission to view the calendar.");
        return;
      }
      setFailed(errorMessage(err, 'Could not load the calendar.'));
    } finally {
      setLoading(false);
    }
  }, [from, to, logout]);

  useEffect(() => {
    void loadMonth();
  }, [loadMonth]);

  const counts = useMemo(
    () => new Map(days.map((row) => [row.date, row.count])),
    [days],
  );
  const cells = useMemo(() => getMonthGrid(from), [from]);

  const handlePrev = () => setMonthAnchor((anchor) => shiftMonth(anchor, -1));
  const handleNext = () => setMonthAnchor((anchor) => shiftMonth(anchor, 1));
  const handleToday = () => setMonthAnchor(getMonthRange(today).from);

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-4 pb-2 pt-[calc(0.5rem_+_env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-sm items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <Link
              to="/"
              className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline"
            >
              ← Today
            </Link>
            <Link
              to="/export"
              className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline"
            >
              Export
            </Link>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex min-h-[48px] items-center px-2 text-base font-semibold text-slate-600 hover:underline"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-sm px-4 py-6 pb-[calc(2rem_+_env(safe-area-inset-bottom))]">
        <h1 className="mb-1 text-2xl font-bold text-slate-900">Staff Calendar</h1>
        <p className="mb-4 text-base text-slate-600">
          Each number shows how many people logged in that day.
        </p>

        <nav
          aria-label="Month navigation"
          className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2 py-2"
        >
          <button type="button" onClick={handlePrev} className={NAV_BUTTON} aria-label="Previous month">
            ‹
          </button>
          <div className="min-w-0 text-center">
            <p className="truncate text-base font-bold text-slate-900">{formatMonthLabel(from)}</p>
            <button
              type="button"
              onClick={handleToday}
              className="text-sm font-semibold text-green-800 hover:underline"
            >
              This month
            </button>
          </div>
          <button type="button" onClick={handleNext} className={NAV_BUTTON} aria-label="Next month">
            ›
          </button>
        </nav>

        <section
          aria-label={`Staff calendar for ${formatMonthLabel(from)}`}
          aria-busy={loading}
          className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
        >
          <div className="grid grid-cols-7 gap-1.5">
            {WEEKDAY_LABELS.map((label) => (
              <div key={label} className="py-1 text-center text-sm font-semibold text-slate-500">
                {label}
              </div>
            ))}

            {cells.map((date, index) => {
              if (date === null) {
                return <div key={`blank-${index}`} aria-hidden="true" />;
              }
              const count = counts.get(date) ?? 0;
              const isToday = date === today;
              const peopleLabel = count === 1 ? 'person' : 'people';
              return (
                <div
                  key={date}
                  aria-label={`${formatWorkDateLabel(date)}: ${count} ${peopleLabel} logged in`}
                  className={`flex min-h-[72px] flex-col items-center justify-center rounded-lg border px-1 py-1 ${
                    isToday
                      ? 'border-green-700 bg-green-50'
                      : count > 0
                        ? 'border-green-200 bg-green-50/40'
                        : 'border-slate-200 bg-white'
                  }`}
                >
                  <span
                    className={`text-sm font-semibold ${
                      isToday ? 'text-green-800' : 'text-slate-500'
                    }`}
                  >
                    {Number(date.slice(8))}
                  </span>
                  <span
                    className={`text-xl font-bold leading-tight ${
                      count > 0 ? 'text-green-800' : 'text-slate-300'
                    }`}
                  >
                    {count > 0 ? count : '–'}
                  </span>
                </div>
              );
            })}
          </div>

          {loading ? (
            <p className="py-4 text-center text-base text-slate-500">Loading…</p>
          ) : failed ? (
            <div className="mt-3 rounded-lg bg-red-50 p-3 text-center" role="alert">
              <p className="text-base text-red-700">{failed}</p>
              <BigButton
                onClick={() => void loadMonth()}
                variant="outline"
                className="mt-3 text-base"
              >
                Try again
              </BigButton>
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}
