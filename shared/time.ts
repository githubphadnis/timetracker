import { z } from 'zod';

function isRealCalendarDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export const workDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isRealCalendarDate, 'Invalid calendar date');

export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Invalid month (YYYY-MM)');

export function monthBounds(month: string): { from: string; to: string } {
  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year!, monthNumber!, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, '0')}` };
}

export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export function parseTime(value: string): { hour: number; minute: number } {
  const [hour, minute] = value.split(':').map(Number);
  return { hour: hour!, minute: minute! };
}

export function timeToMinutes(value: string): number {
  const { hour, minute } = parseTime(value);
  return hour * 60 + minute;
}

export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function durationMinutes(startAt: number, endAt: number): number {
  return Math.round((endAt - startAt) / 60000);
}

export function durationMs(startAt: number, endAt: number): number {
  return Math.max(0, endAt - startAt);
}

export function durationHHMM(startAt: number, endAt: number): string {
  const mins = durationMinutes(startAt, endAt);
  return minutesToTime(mins);
}

export function durationDecimal(startAt: number, endAt: number): number {
  return Math.round((durationMinutes(startAt, endAt) / 60) * 100) / 100;
}

export function isOvernight(startTime: string, endTime: string): boolean {
  return timeToMinutes(endTime) <= timeToMinutes(startTime);
}

export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const timeZoneFormatters = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = timeZoneFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    timeZoneFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** True for IANA time zone identifiers (e.g. `Asia/Kolkata`, `America/New_York`, `UTC`). */
export function isValidTimeZone(timeZone: string): boolean {
  if (typeof timeZone !== 'string' || timeZone === '' || timeZone.trim() !== timeZone) return false;
  // Raw UTC offsets ("+05:30") are not IANA zone names even when Intl accepts them.
  if (timeZone.startsWith('+') || timeZone.startsWith('-')) return false;
  try {
    getFormatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

function getLocalParts(utcMs: number, timeZone: string): LocalParts {
  const values: Record<string, number> = {};
  for (const part of getFormatter(timeZone).formatToParts(new Date(utcMs))) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }
  return {
    year: values.year ?? 0,
    month: values.month ?? 1,
    day: values.day ?? 1,
    hour: values.hour ?? 0,
    minute: values.minute ?? 0,
    second: values.second ?? 0,
  };
}

/**
 * DST-aware offset of `timeZone` from UTC at `utcMs`, in minutes east of UTC.
 * Sub-second milliseconds are floored to the whole second before the lookup.
 */
export function getTimeZoneOffsetMinutes(utcMs: number, timeZone: string): number {
  const wholeSecondMs = Math.floor(utcMs / 1000) * 1000;
  const local = getLocalParts(wholeSecondMs, timeZone);
  const localAsUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
  );
  return Math.round((localAsUtc - wholeSecondMs) / 60000);
}

/**
 * Build the UTC epoch for a wall-clock time in `timeZone` without ever touching
 * the host's local timezone (works the same on UTC containers and any laptop).
 * Ambiguous fall-back wall times resolve to the earlier instant; nonexistent
 * spring-forward wall times shift forward by the gap (compatible behaviour).
 */
export function wallClockToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  // Sample offsets a day either side so both sides of a DST switch are covered.
  const offsets = new Set<number>();
  for (const probe of [target - 86_400_000, target, target + 86_400_000]) {
    offsets.add(getTimeZoneOffsetMinutes(probe, timeZone));
  }
  for (const offset of [...offsets]) {
    offsets.add(getTimeZoneOffsetMinutes(target - offset * 60000, timeZone));
  }
  const candidates = [...offsets].map((offset) => target - offset * 60000);
  const valid = candidates.filter(
    (candidate) => candidate + getTimeZoneOffsetMinutes(candidate, timeZone) * 60000 === target,
  );
  return valid.length > 0 ? Math.min(...valid) : Math.max(...candidates);
}

export function computeEndAt(
  workDate: string,
  startTime: string,
  endTime: string,
  timeZone: string,
): number {
  const [year, month, day] = workDate.split('-').map(Number);
  const { hour: endHour, minute: endMinute } = parseTime(endTime);

  // If end <= start, it's an overnight shift — end belongs to the next day.
  const dayOffset = timeToMinutes(endTime) <= timeToMinutes(startTime) ? 1 : 0;

  return wallClockToUtcMs(year!, month!, day! + dayOffset, endHour, endMinute, timeZone);
}

export function computeStartAt(workDate: string, startTime: string, timeZone: string): number {
  const [year, month, day] = workDate.split('-').map(Number);
  const { hour, minute } = parseTime(startTime);
  return wallClockToUtcMs(year!, month!, day!, hour, minute, timeZone);
}

export function getWorkDateFromUtc(utcMs: number, timeZone: string): string {
  const local = getLocalParts(utcMs, timeZone);
  return `${local.year}-${String(local.month).padStart(2, '0')}-${String(local.day).padStart(2, '0')}`;
}

export function addDays(workDate: string, days: number): string {
  const [year, month, day] = workDate.split('-').map(Number);
  const d = new Date(Date.UTC(year!, month! - 1, day! + days));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function getWeekBounds(workDate: string): { from: string; to: string } {
  const [year, month, day] = workDate.split('-').map(Number);
  const d = new Date(year!, month! - 1, day!);
  const dayOfWeek = d.getDay(); // 0 = Sunday
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(d);
  monday.setDate(d.getDate() + mondayOffset);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const pad = (n: number) => String(n).padStart(2, '0');
  const from = `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`;
  const to = `${sunday.getFullYear()}-${pad(sunday.getMonth() + 1)}-${pad(sunday.getDate())}`;
  return { from, to };
}

export function utcMsToWorkDate(utcMs: number, timeZone: string): string {
  return getWorkDateFromUtc(utcMs, timeZone);
}

export function utcMsToTimeString(utcMs: number, timeZone: string): string {
  const local = getLocalParts(utcMs, timeZone);
  return `${String(local.hour).padStart(2, '0')}:${String(local.minute).padStart(2, '0')}`;
}

export function minutesToTimeString(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
