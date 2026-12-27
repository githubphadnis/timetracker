import { afterEach, describe, expect, it } from 'vitest';
import {
  formatMoneyMinor,
  formatMonthLabel,
  formatTime,
  formatWorkDate,
  formatWait,
  getActiveTimeZone,
  getMonthGrid,
  getMonthRange,
  parseMoneyToMinor,
  setActiveTimeZone,
  shiftMonth,
} from '../../web/lib/format.js';

describe('calendar helpers', () => {
  it('formats the month label', () => {
    expect(formatMonthLabel('2026-12-18')).toBe('December 2026');
  });

  it('shifts months across year boundaries', () => {
    expect(shiftMonth('2026-12-01', 1)).toBe('2027-01-01');
    expect(shiftMonth('2026-01-01', -1)).toBe('2025-12-01');
  });

  it('gets the first and last date of a month', () => {
    expect(getMonthRange('2026-02-15')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(getMonthRange('2028-02-15')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('builds a Monday-first month grid with padding', () => {
    const grid = getMonthGrid('2026-12-18');
    expect(grid[0]).toBeNull(); // 1 Dec 2026 is a Tuesday
    expect(grid[1]).toBe('2026-12-01');
    expect(grid.filter((date) => date !== null)).toHaveLength(31);
    expect(grid.length % 7).toBe(0);
  });

  it('formats PIN and login wait durations', () => {
    expect(formatWait(null)).toBe('a minute');
    expect(formatWait(1)).toBe('1 second');
    expect(formatWait(45)).toBe('45 seconds');
    expect(formatWait(60)).toBe('1 minute');
    expect(formatWait(121)).toBe('3 minutes');
  });
});

describe('active timezone formatting', () => {
  afterEach(() => setActiveTimeZone('Asia/Kolkata'));

  it('defaults to Asia/Kolkata and follows setActiveTimeZone', () => {
    expect(getActiveTimeZone()).toBe('Asia/Kolkata');
    const winterNoonUtc = Date.UTC(2026, 0, 15, 12, 0);
    expect(formatTime(winterNoonUtc)).toBe('5:30 PM'); // 12:00 UTC = 17:30 IST
    expect(formatWorkDate(winterNoonUtc)).toBe('2026-01-15');

    setActiveTimeZone('America/New_York');
    expect(getActiveTimeZone()).toBe('America/New_York');
    expect(formatTime(winterNoonUtc)).toBe('7:00 AM');

    const afterMidnightUtc = Date.UTC(2026, 0, 16, 1, 0);
    expect(formatWorkDate(afterMidnightUtc)).toBe('2026-01-15'); // 20:00 EST on Jan 15
    setActiveTimeZone('Asia/Kolkata');
    expect(formatWorkDate(afterMidnightUtc)).toBe('2026-01-16'); // 06:30 IST on Jan 16
  });

  it('formats summer time in DST zones and rejects invalid zones', () => {
    setActiveTimeZone('America/New_York');
    expect(formatTime(Date.UTC(2026, 6, 15, 12, 0))).toBe('8:00 AM');
    setActiveTimeZone('Not/AZone');
    expect(getActiveTimeZone()).toBe('Asia/Kolkata');
  });
});

describe('money helpers', () => {
  it('formats minor units with 2 decimals and the currency code', () => {
    expect(formatMoneyMinor(0, 'INR')).toBe('INR 0.00');
    expect(formatMoneyMinor(5, 'INR')).toBe('INR 0.05');
    expect(formatMoneyMinor(125050, 'INR')).toBe('INR 1,250.50');
    expect(formatMoneyMinor(100000000, 'USD')).toBe('USD 1,000,000.00');
    expect(formatMoneyMinor(-125050, 'INR')).toBe('-INR 1,250.50');
  });

  it('parses major-unit input into integer minor units', () => {
    expect(parseMoneyToMinor('0')).toBe(0);
    expect(parseMoneyToMinor('1250')).toBe(125000);
    expect(parseMoneyToMinor('1250.5')).toBe(125050);
    expect(parseMoneyToMinor(' 1,250.50 ')).toBe(125050);
    expect(parseMoneyToMinor('0.05')).toBe(5);
  });

  it('rejects empty, negative, malformed, or over-precise amounts', () => {
    expect(parseMoneyToMinor('')).toBeNull();
    expect(parseMoneyToMinor('   ')).toBeNull();
    expect(parseMoneyToMinor('-5')).toBeNull();
    expect(parseMoneyToMinor('12.345')).toBeNull();
    expect(parseMoneyToMinor('12.')).toBeNull();
    expect(parseMoneyToMinor('.5')).toBeNull();
    expect(parseMoneyToMinor('abc')).toBeNull();
  });
});
