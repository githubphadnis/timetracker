import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient, errorMessage, isApiError, type MePayResponse, type PayTerms } from '../lib/api.js';
import {
  formatDurationMinutes,
  formatMoneyMinor,
  getMonthRange,
  shiftMonth,
  todayWorkDate,
} from '../lib/format.js';
import { useSession } from '../lib/useSession.js';
import { BigButton } from '../components/BigButton.tsx';
import { MonthNav } from '../components/MonthNav.tsx';

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 py-2 last:border-b-0">
      <dt className="text-base text-slate-600">{label}</dt>
      <dd className="text-right text-base font-semibold text-slate-900">{value}</dd>
    </div>
  );
}

function termsDetails(terms: PayTerms, currency: string): Array<{ label: string; value: string }> {
  return [
    { label: 'Shift hours', value: `${terms.shiftMinutes / 60}h` },
    { label: 'Grace time', value: `${terms.overtimeGraceMinutes} min` },
    { label: 'Overtime', value: terms.overtimeEnabled ? 'On' : 'No overtime' },
    {
      label: 'Overtime rate',
      value:
        terms.overtimeEnabled && terms.overtimeHourlyMinor !== null
          ? `${formatMoneyMinor(terms.overtimeHourlyMinor, currency)} per hour`
          : '—',
    },
    {
      label: 'Monthly salary (reference)',
      value:
        terms.monthlySalaryMinor !== null
          ? formatMoneyMinor(terms.monthlySalaryMinor, currency)
          : 'Not set',
    },
  ];
}

export default function MyPayScreen() {
  const { logout } = useSession();
  const today = todayWorkDate();
  const [monthAnchor, setMonthAnchor] = useState(() => getMonthRange(today).from);
  const [data, setData] = useState<MePayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const month = monthAnchor.slice(0, 7);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(null);
    apiClient
      .mePay(month)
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
        setFailed(errorMessage(err, 'Could not load your pay details.'));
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

      <main className="mx-auto max-w-sm px-4 py-6 pb-[calc(2rem_+_env(safe-area-inset-bottom))]">
        <h1 className="mb-4 text-2xl font-bold text-slate-900">My Pay</h1>
        <MonthNav
          monthAnchor={monthAnchor}
          onPrev={handlePrev}
          onNext={handleNext}
          onToday={handleToday}
        />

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
          <div className="space-y-4">
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="mb-2 text-lg font-bold text-slate-900">Work terms</h2>
              {data.terms ? (
                <>
                  <dl>
                    {termsDetails(data.terms, data.currency).map((row) => (
                      <DetailRow key={row.label} label={row.label} value={row.value} />
                    ))}
                  </dl>
                  <p className="mt-2 text-sm text-slate-500">
                    Terms effective from {data.terms.effectiveFrom}
                  </p>
                </>
              ) : (
                <p className="text-base text-slate-600">
                  No work terms are set for this month yet. Ask your admin.
                </p>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="mb-2 text-lg font-bold text-slate-900">This month</h2>
              <dl>
                <DetailRow
                  label="Worked time"
                  value={formatDurationMinutes(data.summary.workedMinutes)}
                />
                <DetailRow
                  label="Overtime time"
                  value={formatDurationMinutes(data.summary.overtimeMinutes)}
                />
                <DetailRow
                  label="Overtime pay"
                  value={formatMoneyMinor(data.summary.overtimePayMinor, data.currency)}
                />
                <DetailRow
                  label="Monthly base"
                  value={formatMoneyMinor(data.summary.monthlySalaryMinor, data.currency)}
                />
                <DetailRow
                  label="Total reference"
                  value={formatMoneyMinor(data.summary.totalReferenceMinor, data.currency)}
                />
              </dl>
            </section>

            <p className="text-center text-sm text-slate-500">Reference only — not a payslip.</p>
          </div>
        ) : null}
      </main>
    </div>
  );
}
