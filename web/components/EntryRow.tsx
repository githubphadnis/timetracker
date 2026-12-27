import { formatDuration, formatTime, formatWorkDateLabel } from '../lib/format.js';
import type { Entry } from '../lib/api.js';

interface EntryRowProps {
  entry: Entry;
  onEdit?: () => void;
  onDelete?: () => void;
}

export function EntryRow({ entry, onEdit, onDelete }: EntryRowProps) {
  const isOpen = entry.endAt === null;
  const start = formatTime(entry.startAt);
  const end = entry.endAt === null ? 'now' : formatTime(entry.endAt);
  const duration = isOpen ? 'Open' : formatDuration(entry.startAt, entry.endAt);
  const dateLabel = formatWorkDateLabel(entry.workDate);

  return (
    <article className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{dateLabel}</p>
          <p className="mt-1 text-base font-semibold text-slate-900">
            {start} – {end}
            {isOpen ? (
              <span className="ml-2 inline-block rounded-full bg-green-100 px-2 py-0.5 align-middle text-xs font-bold uppercase tracking-wide text-green-800">
                Open
              </span>
            ) : null}
          </p>
          {entry.note ? (
            <p className="mt-1 break-words text-sm text-slate-600 line-clamp-2">{entry.note}</p>
          ) : null}
        </div>
        <p className="shrink-0 text-lg font-bold text-slate-900">{duration}</p>
      </div>

      {onEdit || onDelete ? (
        <div className="mt-3 flex gap-2">
          {onEdit ? (
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit entry ${dateLabel} ${start}`}
              className="min-h-[64px] flex-1 rounded-lg bg-slate-100 px-4 text-base font-semibold text-slate-800 hover:bg-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600"
            >
              Edit
            </button>
          ) : null}
          {onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Delete entry ${dateLabel} ${start}`}
              className="min-h-[64px] flex-1 rounded-lg bg-red-50 px-4 text-base font-semibold text-red-700 hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
            >
              Delete
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
