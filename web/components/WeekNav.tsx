import { formatWeekRange } from '../lib/format.js';

interface WeekNavProps {
  from: string;
  to: string;
  onPrev: () => void;
  onNext: () => void;
}

const NAV_BUTTON =
  'flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-slate-100 text-2xl font-bold text-slate-800 ' +
  'hover:bg-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600';

export function WeekNav({ from, to, onPrev, onNext }: WeekNavProps) {
  return (
    <nav
      aria-label="Week navigation"
      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2 py-2"
    >
      <button type="button" onClick={onPrev} className={NAV_BUTTON} aria-label="Previous week">
        ‹
      </button>
      <p className="text-center text-base font-bold text-slate-900">{formatWeekRange(from, to)}</p>
      <button type="button" onClick={onNext} className={NAV_BUTTON} aria-label="Next week">
        ›
      </button>
    </nav>
  );
}
