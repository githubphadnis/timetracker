import { describe, expect, it } from 'vitest';
import {
  aggregateEntriesByWorkDate,
  aggregatePeriodPay,
  computeDayPay,
  computeOvertimeMs,
  formatMinorUnits,
  overtimePayMinor,
  pickEffectiveTerms,
  type PayTerms,
} from '../../shared/pay.js';

const HOUR_MS = 3_600_000;
const MIN_MS = 60_000;

const baseTerms: PayTerms = {
  effectiveFrom: '2026-01-01',
  shiftMinutes: 480,
  overtimeGraceMinutes: 15,
  overtimeEnabled: true,
  monthlySalaryMinor: 1_000_000,
  overtimeHourlyMinor: 20_000,
};

describe('pay rules', () => {
  it.each([15, 30])('grace %i: no overtime up to threshold+grace, then all excess counts', (grace) => {
    const terms = { ...baseTerms, overtimeGraceMinutes: grace };
    const shiftMs = 480 * MIN_MS;

    expect(computeOvertimeMs(shiftMs, terms)).toBe(0);
    expect(computeOvertimeMs(shiftMs + 1 * MIN_MS, terms)).toBe(0);
    expect(computeOvertimeMs(shiftMs + grace * MIN_MS, terms)).toBe(0);
    expect(computeOvertimeMs(shiftMs + (grace + 1) * MIN_MS, terms)).toBe((grace + 1) * MIN_MS);
  });

  it('returns no overtime when overtime is disabled', () => {
    const terms = { ...baseTerms, overtimeEnabled: false };
    expect(computeOvertimeMs(600 * MIN_MS, terms)).toBe(0);
    expect(overtimePayMinor(3600_000, 20_000, false)).toBe(0);
    expect(computeDayPay(600 * MIN_MS, terms)).toEqual({ overtimeMs: 0, overtimePayMinor: 0 });
  });

  it('handles missing terms with zero overtime, salary and total', () => {
    expect(computeDayPay(9 * HOUR_MS, null)).toEqual({ overtimeMs: 0, overtimePayMinor: 0 });
    const period = aggregatePeriodPay([{ workDate: '2026-12-01', workedMs: 9 * HOUR_MS }], [], '2026-12-31');
    expect(period).toMatchObject({
      workedMs: 9 * HOUR_MS,
      overtimeMs: 0,
      workedMinutes: 540,
      overtimeMinutes: 0,
      overtimePayMinor: 0,
      monthlySalaryMinor: 0,
      totalReferenceMinor: 0,
      shiftMinutes: null,
      termsAtMonthEnd: null,
    });
  });

  it('aggregates multiple entries using exact ms before applying the threshold', () => {
    // Two 4h07m30s entries = 8h15m exact (threshold + 15m grace), while
    // per-entry minute rounding would give 248 + 248 = 496m (16m over).
    const entryMs = 4 * HOUR_MS + 7 * MIN_MS + 30_000;
    const days = aggregateEntriesByWorkDate([
      { workDate: '2026-12-01', startAt: 0, endAt: entryMs },
      { workDate: '2026-12-01', startAt: 10 * HOUR_MS, endAt: 10 * HOUR_MS + entryMs },
    ]);
    expect(days).toEqual([{ workDate: '2026-12-01', workedMs: 2 * entryMs }]);
    const period = aggregatePeriodPay(days, [baseTerms], '2026-12-31');
    expect(period.overtimeMs).toBe(0);
    expect(period.workedMinutes).toBe(495);
  });

  it('excludes open and deleted entries', () => {
    const days = aggregateEntriesByWorkDate([
      { workDate: '2026-12-01', startAt: 0, endAt: null },
      { workDate: '2026-12-01', startAt: 0, endAt: HOUR_MS },
      { workDate: '2026-12-02', startAt: 0, endAt: 4 * HOUR_MS, deletedAt: 1 },
      { workDate: '2026-12-03', startAt: 0, endAt: 2 * HOUR_MS, deletedAt: null },
    ]);
    expect(days).toEqual([
      { workDate: '2026-12-01', workedMs: HOUR_MS },
      { workDate: '2026-12-03', workedMs: 2 * HOUR_MS },
    ]);
  });

  it('applies effective-dated terms day by day and month-end salary', () => {
    const first: PayTerms = {
      effectiveFrom: '2026-12-01',
      shiftMinutes: 480,
      overtimeGraceMinutes: 15,
      overtimeEnabled: true,
      monthlySalaryMinor: 1_000_000,
      overtimeHourlyMinor: 20_000,
    };
    const second: PayTerms = {
      effectiveFrom: '2026-12-15',
      shiftMinutes: 600,
      overtimeGraceMinutes: 30,
      overtimeEnabled: true,
      monthlySalaryMinor: 1_200_000,
      overtimeHourlyMinor: 30_000,
    };
    const days = [
      { workDate: '2026-12-14', workedMs: 9 * HOUR_MS }, // first: 60m overtime
      { workDate: '2026-12-15', workedMs: 9 * HOUR_MS }, // second: at 9h < 10h
      { workDate: '2026-12-20', workedMs: 11 * HOUR_MS }, // second: 60m overtime
    ];
    const period = aggregatePeriodPay(days, [first, second], '2026-12-31');
    expect(period.workedMs).toBe(29 * HOUR_MS);
    expect(period.workedMinutes).toBe(29 * 60);
    expect(period.overtimeMs).toBe(120 * MIN_MS);
    expect(period.overtimeMinutes).toBe(120);
    expect(period.overtimePayMinor).toBe(50_000);
    expect(period.monthlySalaryMinor).toBe(1_200_000);
    expect(period.totalReferenceMinor).toBe(1_250_000);
    expect(period.shiftMinutes).toBe(600);
    expect(period.termsAtMonthEnd).toEqual(second);
  });

  it('picks the term effective on the workDate (boundary inclusive)', () => {
    const first: PayTerms = { ...baseTerms, effectiveFrom: '2026-12-01' };
    const second: PayTerms = { ...baseTerms, effectiveFrom: '2026-12-15' };
    expect(pickEffectiveTerms([first, second], '2026-11-30')).toBeNull();
    expect(pickEffectiveTerms([first, second], '2026-12-01')).toEqual(first);
    expect(pickEffectiveTerms([first, second], '2026-12-14')).toEqual(first);
    expect(pickEffectiveTerms([first, second], '2026-12-15')).toEqual(second);
    expect(pickEffectiveTerms([first, second], '2026-12-31')).toEqual(second);
  });

  it('rounds overtime pay to minor units, including paise', () => {
    // 1 minute at 100.00/hour: 60000 * 10000 / 3600000 = 166.66... -> 167
    expect(overtimePayMinor(MIN_MS, 10_000)).toBe(167);
    const day = computeDayPay(480 * MIN_MS + 16 * MIN_MS, {
      ...baseTerms,
      overtimeHourlyMinor: 10_000,
    });
    expect(day.overtimeMs).toBe(16 * MIN_MS);
    expect(day.overtimePayMinor).toBe(2667);
  });

  it('rounds once at the end rather than per day', () => {
    // Each day: 16m overtime at 100.00/h = 2666.66 -> 2667 if rounded per day.
    // Exact combined: 32m at 100.00/h = 5333.33 -> 5333.
    const terms = { ...baseTerms, overtimeHourlyMinor: 10_000 };
    const days = [
      { workDate: '2026-12-01', workedMs: 480 * MIN_MS + 16 * MIN_MS },
      { workDate: '2026-12-02', workedMs: 480 * MIN_MS + 16 * MIN_MS },
    ];
    const period = aggregatePeriodPay(days, [terms], '2026-12-31');
    expect(period.overtimePayMinor).toBe(5333);
  });

  it('keeps precise millisecond overtime at the grace boundary', () => {
    const terms = { ...baseTerms, overtimeHourlyMinor: 10_000 };
    const dayAtGrace = computeDayPay(480 * MIN_MS + 15 * MIN_MS, terms);
    expect(dayAtGrace.overtimeMs).toBe(0);
    const dayOneSecondPast = computeDayPay(480 * MIN_MS + 15 * MIN_MS + 1000, terms);
    expect(dayOneSecondPast.overtimeMs).toBe(15 * MIN_MS + 1000);
    expect(dayOneSecondPast.overtimePayMinor).toBe(
      Math.round(((15 * MIN_MS + 1000) * 10_000) / HOUR_MS),
    );
  });

  it('returns zero pay when overtime is enabled but the hourly rate is null', () => {
    const day = computeDayPay(9 * HOUR_MS, { ...baseTerms, overtimeHourlyMinor: null });
    expect(day.overtimeMs).toBe(HOUR_MS);
    expect(day.overtimePayMinor).toBe(0);
  });

  it('formats minor units with two decimal places', () => {
    expect(formatMinorUnits(0)).toBe('0.00');
    expect(formatMinorUnits(5)).toBe('0.05');
    expect(formatMinorUnits(1234)).toBe('12.34');
    expect(formatMinorUnits(100000)).toBe('1000.00');
  });
});
