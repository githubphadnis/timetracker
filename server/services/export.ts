import { getDb } from '../db/client.js';
import { entries, users } from '../db/schema.js';
import { eq, and, isNull, gte, lte, asc } from 'drizzle-orm';
import { utcMsToTimeString, durationMinutes, durationMs } from '../../shared/time.js';
import { ServiceError } from './entries.js';
import { getTimeZone } from './settings.js';

/** Shifts strictly longer than this get the `long_shift` flag. */
const LONG_SHIFT_MINUTES = 10 * 60;

export interface ExportRow {
  user: string;
  designation: string | null;
  date: string | null;
  startLocal: string | null;
  endLocal: string | null;
  hoursDecimal: string | null;
  hoursHhmm: string | null;
  note: string | null;
  source: string | null;
  flags: string | null;
  startUtc: number | null;
  endUtc: number | null;
  updatedAt: number | null;
}

export interface ExportRange {
  rows: ExportRow[];
  totalMinutes: number;
  filename: string;
}

export interface UserSummaryRow {
  id: number;
  name: string;
  label: string | null;
  entryCount: number;
  totalMinutes: number;
}

export interface CalendarDayRow {
  date: string;
  count: number;
  totalMinutes: number;
}

const CSV_HEADER =
  'user,designation,date,start_local,end_local,hours_decimal,hours_hhmm,note,source,flags,start_utc,end_utc,updated_at';

function assertValidRange(from: string, to: string): void {
  if (from > to) {
    throw new ServiceError('VALIDATION_FAILED', 'from must be on or before to');
  }
}

function minutesToHHMM(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function minutesToDecimalHours(totalMinutes: number): string {
  return (Math.max(0, Math.round(totalMinutes)) / 60).toFixed(2);
}

/** Filename-safe version of a user's name: keep letters/digits/._- only. */
function safeFilenameSegment(name: string): string {
  const cleaned = name.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'user';
}

/**
 * Generate the per-user export (SPEC §5 / §7.4).
 * - Unknown user -> NOT_FOUND (404).
 * - Open entries contribute 0 duration/hours and are flagged `open`.
 * - Closed shifts > 10 h are flagged `long_shift`; user-edited entries `modified`.
 * - An empty range still yields a header + TOTAL 0.00 row.
 */
export function generateExport(from: string, to: string, userId: number): ExportRange {
  assertValidRange(from, to);

  const db = getDb();
  const user = db
    .select({ id: users.id, name: users.name, label: users.label })
    .from(users)
    .where(eq(users.id, userId))
    .get();

  if (!user) {
    throw new ServiceError('NOT_FOUND', 'User not found');
  }

  const entryRows = db
    .select()
    .from(entries)
    .where(
      and(
        eq(entries.userId, userId),
        gte(entries.workDate, from),
        lte(entries.workDate, to),
        isNull(entries.deletedAt),
      ),
    )
    .orderBy(entries.workDate, entries.startAt)
    .all();

  const timeZone = getTimeZone();
  const exportRows: ExportRow[] = [];
  let totalMs = 0;

  for (const e of entryRows) {
    const isOpen = e.endAt === null;
    const mins = !isOpen && e.endAt !== null ? durationMinutes(e.startAt, e.endAt) : 0;
    if (!isOpen && e.endAt !== null) totalMs += durationMs(e.startAt, e.endAt);

    const flags: string[] = [];
    if (isOpen) flags.push('open');
    if (mins > LONG_SHIFT_MINUTES) flags.push('long_shift');
    if (e.modified) flags.push('modified');

    exportRows.push({
      user: user.name,
      designation: user.label,
      date: e.workDate,
      startLocal: utcMsToTimeString(e.startAt, timeZone),
      endLocal: isOpen ? null : utcMsToTimeString(e.endAt as number, timeZone),
      hoursDecimal: minutesToDecimalHours(mins),
      hoursHhmm: minutesToHHMM(mins),
      note: e.note,
      source: e.source,
      flags: flags.join(';'),
      startUtc: e.startAt,
      endUtc: isOpen ? null : e.endAt,
      updatedAt: e.updatedAt,
    });
  }

  // Self-contained TOTAL row: deterministic (no wall-clock timestamp).
  const totalMinutes = Math.round(totalMs / 60_000);
  exportRows.push({
    user: 'TOTAL',
    designation: null,
    date: null,
    startLocal: null,
    endLocal: null,
    hoursDecimal: minutesToDecimalHours(totalMinutes),
    hoursHhmm: minutesToHHMM(totalMinutes),
    note: null,
    source: null,
    flags: null,
    startUtc: null,
    endUtc: null,
    updatedAt: null,
  });

  const filename = `hours-${safeFilenameSegment(user.name)}-${from}-${to}.csv`;
  return { rows: exportRows, totalMinutes, filename };
}

/**
 * Per-user summary for the Export screen: entry count and total minutes per
 * registered user for the range (open entries count as an entry, 0 minutes).
 */
export function generateExportSummary(from: string, to: string): UserSummaryRow[] {
  assertValidRange(from, to);

  const db = getDb();
  const allUsers = db
    .select({ id: users.id, name: users.name, label: users.label })
    .from(users)
    .orderBy(asc(users.name))
    .all();

  const rows = db
    .select({ userId: entries.userId, startAt: entries.startAt, endAt: entries.endAt })
    .from(entries)
    .where(and(gte(entries.workDate, from), lte(entries.workDate, to), isNull(entries.deletedAt)))
    .all();

  const totals = new Map<number, { entryCount: number; totalMs: number }>();
  for (const row of rows) {
    const bucket = totals.get(row.userId) ?? { entryCount: 0, totalMs: 0 };
    bucket.entryCount += 1;
    if (row.endAt !== null) {
      bucket.totalMs += durationMs(row.startAt, row.endAt);
    }
    totals.set(row.userId, bucket);
  }

  return allUsers.map((u) => {
    const bucket = totals.get(u.id) ?? { entryCount: 0, totalMs: 0 };
    return {
      id: u.id,
      name: u.name,
      label: u.label,
      entryCount: bucket.entryCount,
      totalMinutes: Math.round(bucket.totalMs / 60_000),
    };
  });
}

/**
 * Per-day headcount for the admin calendar: number of distinct active or
 * inactive personnel with at least one live entry starting on each date.
 */
export function generateCalendar(from: string, to: string): CalendarDayRow[] {
  assertValidRange(from, to);

  const db = getDb();
  const rows = db
    .select({
      workDate: entries.workDate,
      userId: entries.userId,
      startAt: entries.startAt,
      endAt: entries.endAt,
    })
    .from(entries)
    .where(and(gte(entries.workDate, from), lte(entries.workDate, to), isNull(entries.deletedAt)))
    .orderBy(asc(entries.workDate), asc(entries.startAt))
    .all();

  const days = new Map<string, { users: Set<number>; totalMs: number }>();
  for (const row of rows) {
    const bucket = days.get(row.workDate) ?? { users: new Set<number>(), totalMs: 0 };
    bucket.users.add(row.userId);
    if (row.endAt !== null) {
      bucket.totalMs += durationMs(row.startAt, row.endAt);
    }
    days.set(row.workDate, bucket);
  }

  return [...days.entries()]
    .map(([date, bucket]) => ({
      date,
      count: bucket.users.size,
      totalMinutes: Math.round(bucket.totalMs / 60_000),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function csvEscape(value: string | number | null | undefined, guardFormula = false): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  // Neutralise spreadsheet formula injection in free-text cells.
  if (guardFormula && /^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  // Quote whenever the value contains a delimiter, quote, CR/LF, or edge whitespace.
  if (/[",\r\n]/.test(s) || s !== s.trim()) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportToCsv(rows: ExportRow[]): string {
  const lines = [CSV_HEADER];

  for (const r of rows) {
    lines.push(
      [
        csvEscape(r.user, true),
        csvEscape(r.designation, true),
        csvEscape(r.date),
        csvEscape(r.startLocal),
        csvEscape(r.endLocal),
        csvEscape(r.hoursDecimal),
        csvEscape(r.hoursHhmm),
        csvEscape(r.note, true),
        csvEscape(r.source),
        csvEscape(r.flags),
        csvEscape(r.startUtc),
        csvEscape(r.endUtc),
        csvEscape(r.updatedAt),
      ].join(','),
    );
  }

  return lines.join('\n') + '\n';
}
