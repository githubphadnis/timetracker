import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  apiClient,
  errorMessage,
  isApiError,
  type ExportSummaryRow,
  type User,
} from '../lib/api.js';
import { formatDurationMinutes, getMonthRange, todayWorkDate } from '../lib/format.js';
import { useSession } from '../lib/useSession.js';
import { BigButton } from '../components/BigButton.tsx';
import { Field } from '../components/Field.tsx';
import { ToastContainer, useToasts } from '../components/Toast.tsx';

function filenameFromResponse(res: Response, name: string, from: string, to: string): string {
  const header = res.headers.get('content-disposition');
  const match = header?.match(/filename="?([^";]+)"?/i);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  return `hours-${name}-${from}-${to}.csv`;
}

export default function ExportScreen() {
  const { logout } = useSession();
  const { toasts, success, error, dismiss } = useToasts();

  const [users, setUsers] = useState<User[]>([]);
  const [from, setFrom] = useState(() => getMonthRange(todayWorkDate()).from);
  const [to, setTo] = useState(() => getMonthRange(todayWorkDate()).to);
  const [userLoading, setUserLoading] = useState(true);
  const [usersFailed, setUsersFailed] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [summary, setSummary] = useState<Map<number, ExportSummaryRow> | null>(null);

  const loadUsers = useCallback(async () => {
    setUserLoading(true);
    setUsersFailed(false);
    try {
      setUsers(await apiClient.users());
    } catch (err) {
      setUsersFailed(true);
      error(errorMessage(err, 'Could not load users.'));
    } finally {
      setUserLoading(false);
    }
  }, [error]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const isRangeValid = Boolean(from && to && from <= to);

  // Optional summary endpoint: when unavailable, the map stays null and rows simply omit totals.
  useEffect(() => {
    if (!isRangeValid) {
      setSummary(null);
      return;
    }
    let cancelled = false;
    apiClient
      .exportSummary(from, to)
      .then((rows) => {
        if (cancelled) return;
        setSummary(rows ? new Map(rows.map((row) => [row.userId, row])) : null);
      })
      .catch(() => {
        if (!cancelled) setSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, isRangeValid]);

  const handleDownload = async (user: User) => {
    if (!isRangeValid || downloadingId !== null) return;
    setDownloadingId(user.id);
    try {
      const res = await apiClient.exportCsv(from, to, user.id);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filenameFromResponse(res, user.name, from, to);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (navigator.vibrate) navigator.vibrate(30);
      success(`Downloaded ${user.name}'s hours`);
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      if (isApiError(err) && err.status === 403) {
        error("You don't have permission to export.");
        return;
      }
      if (isApiError(err) && err.status === 400) {
        error('Choose a valid date range.');
        return;
      }
      error(errorMessage(err, 'Could not download. Try again.'));
    } finally {
      setDownloadingId(null);
    }
  };

  if (userLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4">
        <div className="h-12 w-12 animate-pulse rounded-full bg-green-700" aria-hidden="true" />
        <p className="mt-4 text-base text-slate-600">Loading…</p>
      </div>
    );
  }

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
              to="/calendar"
              className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline"
            >
              Calendar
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
        <h1 className="mb-6 text-2xl font-bold text-slate-900">Admin Export</h1>

        <div className="space-y-1">
          <Field label="From" type="date" value={from} onChange={setFrom} required />
          <Field label="To" type="date" value={to} onChange={setTo} required />
        </div>

        {!isRangeValid ? (
          <div className="mt-2 rounded-lg bg-red-50 p-3 text-center text-base text-red-700" role="alert">
            Please select a valid date range.
          </div>
        ) : null}

        <h2 className="mb-3 mt-8 text-base font-semibold text-slate-800">Download by person</h2>

        {usersFailed || users.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center">
            <p className="text-base text-slate-600">
              {usersFailed ? 'Could not load the list of people.' : 'No people to show yet.'}
            </p>
            <BigButton onClick={() => void loadUsers()} variant="outline" className="mt-4">
              Try again
            </BigButton>
          </div>
        ) : (
          <div className="space-y-3">
            {users.map((user) => {
              const stats = summary?.get(user.id);
              const isDownloading = downloadingId === user.id;
              return (
                <div
                  key={user.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-lg font-semibold text-slate-900">{user.name}</p>
                      {user.label ? (
                        <p className="text-base text-slate-600">{user.label}</p>
                      ) : null}
                    </div>
                    {stats ? (
                      <div className="shrink-0 text-right text-sm text-slate-600">
                        <p>
                          {stats.entryCount} {stats.entryCount === 1 ? 'entry' : 'entries'}
                        </p>
                        <p className="font-semibold text-slate-800">
                          {formatDurationMinutes(stats.totalMinutes)}
                        </p>
                      </div>
                    ) : null}
                  </div>
                  <BigButton
                    onClick={() => void handleDownload(user)}
                    disabled={downloadingId !== null || !isRangeValid}
                    variant="primary"
                    aria-label={`Download ${user.name}'s CSV${user.label ? ` (${user.label})` : ''}`}
                    className="mt-3 text-base"
                  >
                    {isDownloading ? `Downloading ${user.name}…` : `Download ${user.name}`}
                  </BigButton>
                </div>
              );
            })}
          </div>
        )}

        <p className="mt-4 text-center text-sm text-slate-500">
          Each file includes that person's hours and a TOTAL row. Opens directly in Excel.
        </p>

        <ToastContainer toasts={toasts} onDismiss={dismiss} />
      </main>
    </div>
  );
}
