import { describe, it, expect } from 'vitest';
import {
  durationMinutes,
  durationMs,
  durationHHMM,
  durationDecimal,
  computeStartAt,
  computeEndAt,
  getWorkDateFromUtc,
  getTimeZoneOffsetMinutes,
  wallClockToUtcMs,
  isValidTimeZone,
  utcMsToTimeString,
  utcMsToWorkDate,
  getWeekBounds,
  monthBounds,
  monthSchema,
  workDateSchema,
} from '../../shared/time.js';

describe('time helpers', () => {
  it('durationMinutes computes correct minutes', () => {
    const start = Date.now();
    const end = start + 5 * 60 * 1000; // 5 minutes later
    expect(durationMinutes(start, end)).toBe(5);
  });

  it('durationHHMM formats correctly', () => {
    const start = Date.now();
    const end = start + 85 * 60 * 1000; // 1h 25m later
    expect(durationHHMM(start, end)).toBe('01:25');
  });

  it('durationDecimal returns decimal hours', () => {
    const start = Date.now();
    const end = start + 90 * 60 * 1000; // 1.5 hours later
    expect(durationDecimal(start, end)).toBe(1.5);
  });

  it('computeStartAt returns UTC ms for India timezone', () => {
    // 2026-12-17 09:00 IST = 2026-12-17 03:30 UTC
    const utcMs = computeStartAt('2026-12-17', '09:00', 'Asia/Kolkata');
    expect(utcMs).toBe(Date.UTC(2026, 11, 17, 3, 30));
    const workDate = getWorkDateFromUtc(utcMs, 'Asia/Kolkata');
    expect(workDate).toBe('2026-12-17');
  });

  it('computeEndAt handles overnight shifts', () => {
    // Start 22:00, end 06:00 next day
    const startAt = computeStartAt('2026-12-17', '22:00', 'Asia/Kolkata');
    const endAt = computeEndAt('2026-12-17', '22:00', '06:00', 'Asia/Kolkata');
    expect(startAt).toBe(Date.UTC(2026, 11, 17, 16, 30));
    expect(endAt).toBe(Date.UTC(2026, 11, 18, 0, 30));
    expect(endAt).toBeGreaterThan(startAt);
    const workDate = getWorkDateFromUtc(startAt, 'Asia/Kolkata');
    expect(workDate).toBe('2026-12-17');
  });

  it('computeEndAt handles overnight shifts across a DST change', () => {
    // 22:00 EST on 2026-03-07 → 06:00 EDT on 2026-03-08 (spring forward loses an hour)
    const startAt = computeStartAt('2026-03-07', '22:00', 'America/New_York');
    const endAt = computeEndAt('2026-03-07', '22:00', '06:00', 'America/New_York');
    expect(startAt).toBe(Date.UTC(2026, 2, 8, 3, 0));
    expect(endAt).toBe(Date.UTC(2026, 2, 8, 10, 0));
    expect(durationMinutes(startAt, endAt)).toBe(420);
  });

  it('getWeekBounds returns Monday to Sunday', () => {
    // 2026-12-17 is a Thursday
    const { from, to } = getWeekBounds('2026-12-17');
    expect(from).toBe('2026-12-14'); // Monday
    expect(to).toBe('2026-12-20'); // Sunday
  });

  it('getWeekBounds handles Sunday (week starts Monday)', () => {
    // 2026-12-20 is a Sunday
    const { from, to } = getWeekBounds('2026-12-20');
    expect(from).toBe('2026-12-14'); // Monday of same week
    expect(to).toBe('2026-12-20'); // Sunday
  });

  it('durationMs keeps exact milliseconds and clamps negatives', () => {
    expect(durationMs(1000, 31_000)).toBe(30_000);
    expect(durationMs(5000, 1000)).toBe(0);
  });

  it('workDateSchema rejects impossible calendar dates', () => {
    expect(workDateSchema.safeParse('2026-12-17').success).toBe(true);
    expect(workDateSchema.safeParse('2028-02-29').success).toBe(true);
    for (const invalid of ['2026-02-29', '2026-02-31', '2026-04-31', '2026-13-01', '2026-00-10', '2026-12-1']) {
      expect(workDateSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('monthSchema validates YYYY-MM and monthBounds returns calendar bounds', () => {
    expect(monthSchema.safeParse('2026-12').success).toBe(true);
    for (const invalid of ['2026-13', '2026-00', '2026-1', '2026-12-01', '202612']) {
      expect(monthSchema.safeParse(invalid).success).toBe(false);
    }
    expect(monthBounds('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthBounds('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
});

describe('timezone helpers', () => {
  it('isValidTimeZone accepts IANA names and rejects garbage', () => {
    for (const valid of ['Asia/Kolkata', 'America/New_York', 'Europe/London', 'UTC', 'Etc/UTC', 'Australia/Sydney']) {
      expect(isValidTimeZone(valid)).toBe(true);
    }
    for (const invalid of ['', '   ', 'Mars/Phobos', 'Not a zone', 'Asia/Kolkkata', '+05:30', '-04:00', 'Asia/Kolkata ']) {
      expect(isValidTimeZone(invalid)).toBe(false);
    }
  });

  it('getTimeZoneOffsetMinutes is DST-aware and floors sub-second time', () => {
    expect(getTimeZoneOffsetMinutes(Date.UTC(2026, 0, 15, 12, 0), 'Asia/Kolkata')).toBe(330);
    expect(getTimeZoneOffsetMinutes(Date.UTC(2026, 6, 15, 12, 0), 'Asia/Kolkata')).toBe(330);
    expect(getTimeZoneOffsetMinutes(Date.UTC(2026, 0, 15, 12, 0), 'America/New_York')).toBe(-300);
    expect(getTimeZoneOffsetMinutes(Date.UTC(2026, 6, 15, 12, 0), 'America/New_York')).toBe(-240);
    expect(getTimeZoneOffsetMinutes(Date.UTC(2026, 0, 15, 12, 0), 'Europe/London')).toBe(0);
    expect(getTimeZoneOffsetMinutes(Date.UTC(2026, 6, 15, 12, 0), 'Europe/London')).toBe(60);

    const base = Date.UTC(2026, 0, 15, 12, 0, 0);
    expect(getTimeZoneOffsetMinutes(base + 999, 'America/New_York')).toBe(-300);
    expect(getTimeZoneOffsetMinutes(Date.UTC(2026, 2, 8, 6, 59, 59, 999), 'America/New_York')).toBe(-300);
    expect(getTimeZoneOffsetMinutes(Date.UTC(2026, 2, 8, 7, 0, 0), 'America/New_York')).toBe(-240);
  });

  it('wallClockToUtcMs resolves America/New_York spring-forward and fall-back', () => {
    // Spring forward: 2026-03-08 02:00 EST → 03:00 EDT
    expect(wallClockToUtcMs(2026, 3, 8, 1, 30, 'America/New_York')).toBe(Date.UTC(2026, 2, 8, 6, 30));
    expect(wallClockToUtcMs(2026, 3, 8, 3, 30, 'America/New_York')).toBe(Date.UTC(2026, 2, 8, 7, 30));
    // Nonexistent 02:30 shifts forward by the gap → 03:30 EDT
    expect(wallClockToUtcMs(2026, 3, 8, 2, 30, 'America/New_York')).toBe(Date.UTC(2026, 2, 8, 7, 30));

    // Fall back: 2026-11-01 02:00 EDT → 01:00 EST
    // Ambiguous 01:30 resolves to the earlier instant (EDT)
    expect(wallClockToUtcMs(2026, 11, 1, 1, 30, 'America/New_York')).toBe(Date.UTC(2026, 10, 1, 5, 30));
    expect(wallClockToUtcMs(2026, 11, 1, 2, 30, 'America/New_York')).toBe(Date.UTC(2026, 10, 1, 7, 30));
  });

  it('computeStartAt follows Europe/London DST transitions', () => {
    // Spring forward: 2026-03-29 01:00 GMT → 02:00 BST
    expect(computeStartAt('2026-03-29', '00:30', 'Europe/London')).toBe(Date.UTC(2026, 2, 29, 0, 30));
    expect(computeStartAt('2026-03-29', '02:30', 'Europe/London')).toBe(Date.UTC(2026, 2, 29, 1, 30));
    // Nonexistent 01:30 shifts forward by the gap → 02:30 BST
    expect(computeStartAt('2026-03-29', '01:30', 'Europe/London')).toBe(Date.UTC(2026, 2, 29, 1, 30));

    // Fall back: 2026-10-25 02:00 BST → 01:00 GMT; ambiguous 01:30 → earlier (BST)
    expect(computeStartAt('2026-10-25', '01:30', 'Europe/London')).toBe(Date.UTC(2026, 9, 25, 0, 30));
    expect(computeStartAt('2026-10-25', '09:00', 'Europe/London')).toBe(Date.UTC(2026, 9, 25, 9, 0));

    // Summer vs winter offset
    expect(computeStartAt('2026-07-15', '09:00', 'Europe/London')).toBe(Date.UTC(2026, 6, 15, 8, 0));
    expect(computeStartAt('2026-01-15', '09:00', 'Europe/London')).toBe(Date.UTC(2026, 0, 15, 9, 0));
  });

  it('work date around midnight differs by timezone', () => {
    // 2026-12-25 20:00 UTC = 2026-12-26 01:30 IST = 2026-12-25 15:00 EST
    const instant = Date.UTC(2026, 11, 25, 20, 0);
    expect(getWorkDateFromUtc(instant, 'Asia/Kolkata')).toBe('2026-12-26');
    expect(getWorkDateFromUtc(instant, 'America/New_York')).toBe('2026-12-25');
    expect(getWorkDateFromUtc(instant, 'UTC')).toBe('2026-12-25');
    expect(utcMsToWorkDate(instant, 'Asia/Kolkata')).toBe('2026-12-26');
  });

  it('utcMsToTimeString formats in the requested timezone with DST', () => {
    const winterNoonUtc = Date.UTC(2026, 0, 15, 12, 0);
    const summerNoonUtc = Date.UTC(2026, 6, 15, 12, 0);
    expect(utcMsToTimeString(winterNoonUtc, 'Asia/Kolkata')).toBe('17:30');
    expect(utcMsToTimeString(winterNoonUtc, 'America/New_York')).toBe('07:00');
    expect(utcMsToTimeString(summerNoonUtc, 'America/New_York')).toBe('08:00');
    expect(utcMsToTimeString(Date.UTC(2026, 5, 15, 23, 45), 'Asia/Kolkata')).toBe('05:15');
  });

  it('computeStartAt round-trips back to the same work date across zones', () => {
    const zones = ['Asia/Kolkata', 'America/New_York', 'Europe/London', 'Australia/Sydney', 'UTC'];
    const dates = ['2026-01-15', '2026-03-08', '2026-06-30', '2026-11-01', '2026-12-31'];
    const times = ['00:00', '09:00', '22:30'];
    for (const zone of zones) {
      for (const date of dates) {
        for (const time of times) {
          const utcMs = computeStartAt(date, time, zone);
          expect(getWorkDateFromUtc(utcMs, zone)).toBe(date);
        }
      }
    }
  });
});
