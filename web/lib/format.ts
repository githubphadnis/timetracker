import {
  DEFAULT_TIME_ZONE,
  computeEndAt,
  durationMinutes,
  getWeekBounds,
  isValidTimeZone,
  utcMsToTimeString,
  utcMsToWorkDate,
} from '@shared/time.js';

// Active IANA time zone for every date/time formatter; set from `/api/me`
// before screens render, and updated immediately when an admin saves Settings.
let activeTimeZone = DEFAULT_TIME_ZONE;

export function setActiveTimeZone(timeZone: string): void {
  activeTimeZone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIME_ZONE;
}

export function getActiveTimeZone(): string {
  return activeTimeZone;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTHS_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function parseWorkDate(workDate: string): { year: number; month: number; day: number } {
  const [year, month, day] = workDate.split('-').map(Number);
  return { year: year ?? 1970, month: month ?? 1, day: day ?? 1 };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Calendar date (`YYYY-MM-DD`) in the active timezone for an instant. */
export function formatWorkDate(utcMs: number): string {
  return utcMsToWorkDate(utcMs, activeTimeZone);
}

/** Calendar date in the active timezone for right now. */
export function todayWorkDate(): string {
  return formatWorkDate(Date.now());
}

/** `9:12 AM` — 12-hour clock in the active timezone, matching the spec examples. */
export function formatTime(utcMs: number): string {
  const [hourText = '0', minuteText = '0'] = utcMsToTimeString(utcMs, activeTimeZone).split(':');
  const hour24 = Number(hourText);
  const minute = Number(minuteText);
  const suffix = hour24 < 12 ? 'AM' : 'PM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${pad2(minute)} ${suffix}`;
}

/** `HH:MM` in the active timezone, suitable for `<input type="time">`. */
export function formatTimeInput(utcMs: number): string {
  return utcMsToTimeString(utcMs, activeTimeZone);
}

/** `2h 14m`, `45m`, `8h` — human duration from a minute count. */
export function formatDurationMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/** `2h 14m` between two instants; an open entry shows a dash. */
export function formatDuration(startAt: number, endAt: number | null): string {
  if (endAt === null) return '—';
  return formatDurationMinutes(durationMinutes(startAt, endAt));
}

/** `Mon 15 Dec` from a work date. */
export function formatWorkDateLabel(workDate: string): string {
  const { year, month, day } = parseWorkDate(workDate);
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()] ?? '';
  const monthName = MONTHS[month - 1] ?? '';
  return `${weekday} ${day} ${monthName}`;
}

/** `Mon` from a work date. */
export function formatWeekday(workDate: string): string {
  const { year, month, day } = parseWorkDate(workDate);
  return WEEKDAYS[new Date(year, month - 1, day).getDay()] ?? '';
}

/** `Mon 9:00 AM` — used in the "still clocked in from …" message. */
export function formatOpenSince(workDate: string, startAt: number): string {
  return `${formatWeekday(workDate)} ${formatTime(startAt)}`;
}

/** `Mon 15 – Sun 21 Dec`, or `Mon 29 Sep – Sun 5 Oct` across months. */
export function formatWeekRange(from: string, to: string): string {
  const start = parseWorkDate(from);
  const end = parseWorkDate(to);
  const startWeekday = formatWeekday(from);
  const endWeekday = formatWeekday(to);
  const endMonth = MONTHS[end.month - 1] ?? '';
  if (start.month === end.month && start.year === end.year) {
    return `${startWeekday} ${start.day} – ${endWeekday} ${end.day} ${endMonth}`;
  }
  const startMonth = MONTHS[start.month - 1] ?? '';
  return `${startWeekday} ${start.day} ${startMonth} – ${endWeekday} ${end.day} ${endMonth}`;
}

/** Monday → Sunday bounds for the week containing `workDate`. */
export function getWeekRange(workDate: string): { from: string; to: string } {
  return getWeekBounds(workDate);
}

/** First and last calendar day of the month containing `workDate`. */
export function getMonthRange(workDate: string): { from: string; to: string } {
  const { year, month } = parseWorkDate(workDate);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    from: `${year}-${pad2(month)}-01`,
    to: `${year}-${pad2(month)}-${pad2(lastDay)}`,
  };
}

/** `December 2026` from any date in that month. */
export function formatMonthLabel(workDate: string): string {
  const { year, month } = parseWorkDate(workDate);
  return `${MONTHS_FULL[month - 1] ?? ''} ${year}`;
}

/** First day of the month shifted by `delta` months. */
export function shiftMonth(workDate: string, delta: number): string {
  const { year, month } = parseWorkDate(workDate);
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-01`;
}

/**
 * Monday-first month grid for the calendar screen. Each slot is either a
 * `YYYY-MM-DD` work date or `null` padding before/after the month.
 */
export function getMonthGrid(workDate: string): Array<string | null> {
  const { year, month } = parseWorkDate(workDate);
  const firstWeekday = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: Array<string | null> = Array.from({ length: firstWeekday }, () => null);
  for (let day = 1; day <= lastDay; day++) {
    cells.push(`${year}-${pad2(month)}-${pad2(day)}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** `a minute`, `45 seconds`, `2 minutes` — friendly wait for rate-limit messages. */
export function formatWait(seconds: number | null): string {
  if (seconds === null) return 'a minute';
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60);
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }
  return `${seconds} second${seconds === 1 ? '' : 's'}`;
}

/** `INR 1,250.50` — minor units with 2 decimals and the currency code. */
export function formatMoneyMinor(minor: number, currency: string): string {
  const safe = Number.isFinite(minor) ? Math.round(minor) : 0;
  const sign = safe < 0 ? '-' : '';
  const absolute = Math.abs(safe);
  const whole = Math.floor(absolute / 100);
  const fraction = String(absolute % 100).padStart(2, '0');
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${currency} ${grouped}.${fraction}`;
}

/**
 * Parse a major-unit money input (`"1250"`, `"1250.5"`, `"1,250.50"`) into
 * integer minor units. Returns null for empty, negative, or >2 decimal places.
 */
export function parseMoneyToMinor(input: string): number | null {
  const trimmed = input.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole = '0', fraction = ''] = trimmed.split('.');
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Re-exported so screens do not need a second shared/time import for overnight math. */
export { computeEndAt };
