import { formatMonthLabel } from '../lib/format.js';

interface MonthNavProps {
  monthAnchor: string;
  onPrev: () => void;
  onNext: () => void;
  onToday?: () => void;
}

const NAV_BUTTON =
  'flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-slate-100 text-2xl font-bold text-slate-800 ' +
  'hover:bg-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600 ' +
  'disabled:opacity-50 disabled:pointer-events-none';

export function MonthNav({ monthAnchor, onPrev, onNext, onToday }: MonthNavProps) {
  return (
    <nav
      aria-label="Month navigation"
      className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2 py-2"
    >
      <button type="button" onClick={onPrev} className={NAV_BUTTON} aria-label="Previous month">
        ‹
      </button>
      <div className="min-w-0 text-center">
        <p className="truncate text-base font-bold text-slate-900">{formatMonthLabel(monthAnchor)}</p>
        {onToday ? (
          <button
            type="button"
            onClick={onToday}
            className="min-h-[48px] text-sm font-semibold text-green-800 hover:underline"
          >
            This month
          </button>
        ) : null}
      </div>
      <button type="button" onClick={onNext} className={NAV_BUTTON} aria-label="Next month">
        ›
      </button>
    </nav>
  );
}
