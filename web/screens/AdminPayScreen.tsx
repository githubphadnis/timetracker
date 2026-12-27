import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  apiClient,
  errorMessage,
  isApiError,
  type PaySummaryResponse,
  type PaySummaryRow,
} from '../lib/api.js';
import {
  formatDurationMinutes,
  formatMoneyMinor,
  formatMonthLabel,
  getMonthRange,
  shiftMonth,
  todayWorkDate,
} from '../lib/format.js';
import { useSession } from '../lib/useSession.js';
import { BigButton } from '../components/BigButton.tsx';
import { MonthNav } from '../components/MonthNav.tsx';
import { ToastContainer, useToasts } from '../components/Toast.tsx';

interface PayTotals {
  workedMinutes: number;
  overtimeMinutes: number;
  overtimePayMinor: number;
  monthlySalaryMinor: number;
  totalReferenceMinor: number;
}

function sumRows(rows: readonly PaySummaryRow[]): PayTotals {
  return rows.reduce<PayTotals>(
    (total, row) => ({
      workedMinutes: total.workedMinutes + row.workedMinutes,
      overtimeMinutes: total.overtimeMinutes + row.overtimeMinutes,
      overtimePayMinor: total.overtimePayMinor + row.overtimePayMinor,
      monthlySalaryMinor: total.monthlySalaryMinor + row.monthlySalaryMinor,
      totalReferenceMinor: total.totalReferenceMinor + row.totalReferenceMinor,
    }),
    {
      workedMinutes: 0,
      overtimeMinutes: 0,
      overtimePayMinor: 0,
      monthlySalaryMinor: 0,
      totalReferenceMinor: 0,
    },
  );
}

function filenameFromResponse(res: Response, month: string): string {
  const header = res.headers.get('content-disposition');
  const match = header?.match(/filename="?([^";]+)"?/i);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  return `pay-summary-${month}.csv`;
}

function AmountRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1">
      <dt className="text-base text-slate-600">{label}</dt>
      <dd className="text-right text-base font-semibold text-slate-900">{value}</dd>
    </div>
  );
}

export default function AdminPayScreen() {
  const { logout } = useSession();
  const { toasts, success, error, dismiss } = useToasts();
  const [monthAnchor, setMonthAnchor] = useState(() => getMonthRange(todayWorkDate()).from);
  const [data, setData] = useState<PaySummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const month = monthAnchor.slice(0, 7);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(null);
    apiClient
      .paySummary(month)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setData(null);
        if (isApiError(err) && err.status === 401) {
          void logout();
          return;
        }
        if (isApiError(err) && err.code === 'PIN_CHANGE_REQUIRED') return;
        if (isApiError(err) && err.status === 403) {
          setFailed("You don't have permission to view the monthly summary.");
          return;
        }
        setFailed(errorMessage(err, 'Could not load the monthly summary.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [month, reloadToken, logout]);

  const handlePrev = () => setMonthAnchor((anchor) => shiftMonth(anchor, -1));
  const handleNext = () => setMonthAnchor((anchor) => shiftMonth(anchor, 1));
  const handleToday = () => setMonthAnchor(getMonthRange(todayWorkDate()).from);

  const handleDownload = async () => {
    if (downloading || !data) return;
    setDownloading(true);
    try {
      const res = await apiClient.payExportCsv(month);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filenameFromResponse(res, month);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (navigator.vibrate) navigator.vibrate(30);
      success(`Downloaded summary for ${formatMonthLabel(monthAnchor)}`);
    } catch (err) {
      if (isApiError(err) && err.status === 401) {
        void logout();
        return;
      }
      if (isApiError(err) && err.status === 403) {
        error("You don't have permission to export.");
        return;
      }
      error(errorMessage(err, 'Could not download. Try again.'));
    } finally {
      setDownloading(false);
    }
  };

  const totals = data ? sumRows(data.rows) : null;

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
              to="/admin/users"
              className="inline-flex min-h-[48px] items-center text-base font-semibold text-green-800 hover:underline"
            >
              Users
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
        <h1 className="mb-1 text-2xl font-bold text-slate-900">Monthly Summary</h1>
        <p className="mb-4 text-base text-slate-600">Reference only — not a payslip.</p>

        <MonthNav
          monthAnchor={monthAnchor}
          onPrev={handlePrev}
          onNext={handleNext}
          onToday={handleToday}
        />

        <div className="mb-4">
          <BigButton onClick={() => void handleDownload()} disabled={downloading || !data}>
            {downloading ? 'Preparing CSV…' : 'Download CSV'}
          </BigButton>
        </div>

        {loading ? (
          <div className="flex h-32 items-center justify-center text-base text-slate-500">Loading…</div>
        ) : failed ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center">
            <p className="text-base text-red-800">{failed}</p>
            <BigButton
              onClick={() => setReloadToken((token) => token + 1)}
              variant="outline"
              className="mt-4"
            >
              Try again
            </BigButton>
          </div>
        ) : data ? (
          data.rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center">
              <p className="text-base text-slate-600">No employees to show for this month.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {data.rows.map((row) => (
                <article
                  key={row.userId}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-lg font-semibold text-slate-900">{row.name}</p>
                      {row.label ? <p className="text-base text-slate-600">{row.label}</p> : null}
                    </div>
                    {!row.isActive ? (
                      <span className="shrink-0 rounded-full bg-slate-200 px-2 py-1 text-sm font-semibold text-slate-700">
                        Inactive
                      </span>
                    ) : null}
                  </div>
                  <dl className="mt-2">
                    <AmountRow
                      label="Worked"
                      value={formatDurationMinutes(row.workedMinutes)}
                    />
                    <AmountRow
                      label="Overtime"
                      value={formatDurationMinutes(row.overtimeMinutes)}
                    />
                    <AmountRow
                      label="Overtime pay"
                      value={formatMoneyMinor(row.overtimePayMinor, data.currency)}
                    />
                    <AmountRow
                      label="Monthly salary"
                      value={formatMoneyMinor(row.monthlySalaryMinor, data.currency)}
                    />
                    <AmountRow
                      label="Total reference"
                      value={formatMoneyMinor(row.totalReferenceMinor, data.currency)}
                    />
                  </dl>
                </article>
              ))}

              {totals ? (
                <section className="rounded-xl border-2 border-green-700 bg-white p-4 shadow-sm">
                  <h2 className="mb-2 text-lg font-bold text-slate-900">All employees</h2>
                  <dl>
                    <AmountRow
                      label="Worked"
                      value={formatDurationMinutes(totals.workedMinutes)}
                    />
                    <AmountRow
                      label="Overtime"
                      value={formatDurationMinutes(totals.overtimeMinutes)}
                    />
                    <AmountRow
                      label="Overtime pay"
                      value={formatMoneyMinor(totals.overtimePayMinor, data.currency)}
                    />
                    <AmountRow
                      label="Monthly salary"
                      value={formatMoneyMinor(totals.monthlySalaryMinor, data.currency)}
                    />
                    <AmountRow
                      label="Total reference"
                      value={formatMoneyMinor(totals.totalReferenceMinor, data.currency)}
                    />
                  </dl>
                </section>
              ) : null}
            </div>
          )
        ) : null}

        <ToastContainer toasts={toasts} onDismiss={dismiss} />
      </main>
    </div>
  );
}
