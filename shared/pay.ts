import { durationMs } from './time.js';

export const SHIFT_MINUTES_OPTIONS = [480, 600, 720] as const;
export const OVERTIME_GRACE_MINUTES_OPTIONS = [15, 30] as const;

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;

export interface PayTerms {
  effectiveFrom: string;
  shiftMinutes: number;
  overtimeGraceMinutes: number;
  overtimeEnabled: boolean;
  monthlySalaryMinor: number | null;
  overtimeHourlyMinor: number | null;
}

export interface PayDay {
  workDate: string;
  workedMs: number;
}

export interface DayPayResult {
  overtimeMs: number;
  overtimePayMinor: number;
}

export interface PayPeriodResult {
  workedMs: number;
  overtimeMs: number;
  workedMinutes: number;
  overtimeMinutes: number;
  overtimePayMinor: number;
  monthlySalaryMinor: number;
  totalReferenceMinor: number;
  shiftMinutes: number | null;
  termsAtMonthEnd: PayTerms | null;
}

export interface EntryDurationInput {
  workDate: string;
  startAt: number;
  endAt: number | null;
  deletedAt?: number | null;
}

/**
 * Rule A: worked is the exact ms for the workDate. Past shift + grace the
 * whole excess counts; up to and including the grace band it is zero.
 */
export function computeOvertimeMs(
  workedMs: number,
  terms: Pick<PayTerms, 'shiftMinutes' | 'overtimeGraceMinutes' | 'overtimeEnabled'>,
): number {
  if (!terms.overtimeEnabled) return 0;
  const excessMs = Math.max(0, workedMs - terms.shiftMinutes * MS_PER_MINUTE);
  if (excessMs <= terms.overtimeGraceMinutes * MS_PER_MINUTE) return 0;
  return excessMs;
}

export function overtimePayMinor(
  overtimeMs: number,
  overtimeHourlyMinor: number | null,
  overtimeEnabled = true,
): number {
  if (!overtimeEnabled || overtimeHourlyMinor === null || overtimeHourlyMinor <= 0 || overtimeMs <= 0) {
    return 0;
  }
  return Math.round((overtimeMs * overtimeHourlyMinor) / MS_PER_HOUR);
}

export function pickEffectiveTerms<T extends { effectiveFrom: string }>(
  terms: readonly T[],
  workDate: string,
): T | null {
  let chosen: T | null = null;
  for (const term of terms) {
    if (term.effectiveFrom <= workDate && (chosen === null || term.effectiveFrom > chosen.effectiveFrom)) {
      chosen = term;
    }
  }
  return chosen;
}

export function computeDayPay(workedMs: number, terms: PayTerms | null): DayPayResult {
  if (!terms) return { overtimeMs: 0, overtimePayMinor: 0 };
  const overtimeMs = computeOvertimeMs(workedMs, terms);
  return {
    overtimeMs,
    overtimePayMinor: overtimePayMinor(overtimeMs, terms.overtimeHourlyMinor, terms.overtimeEnabled),
  };
}

/** Closed, non-deleted entries summed to exact ms per workDate; open entries contribute nothing. */
export function aggregateEntriesByWorkDate(entries: readonly EntryDurationInput[]): PayDay[] {
  const byDate = new Map<string, number>();
  for (const entry of entries) {
    if (entry.deletedAt !== undefined && entry.deletedAt !== null) continue;
    if (entry.endAt === null) continue;
    const ms = durationMs(entry.startAt, entry.endAt);
    byDate.set(entry.workDate, (byDate.get(entry.workDate) ?? 0) + ms);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([workDate, workedMs]) => ({ workDate, workedMs }));
}

/**
 * Aggregate a period day-by-day using the term effective on each workDate.
 * Overtime pay accumulates in exact (ms * minor/hour) units and rounds once at
 * the end; salary uses the term effective on monthEnd.
 */
export function aggregatePeriodPay(
  days: readonly PayDay[],
  terms: readonly PayTerms[],
  monthEnd: string,
): PayPeriodResult {
  let totalWorkedMs = 0;
  let totalOvertimeMs = 0;
  let payNumerator = 0n;

  for (const day of days) {
    const workedMs = Math.max(0, day.workedMs);
    totalWorkedMs += workedMs;
    const term = pickEffectiveTerms(terms, day.workDate);
    if (!term) continue;
    const overtimeMs = computeOvertimeMs(workedMs, term);
    totalOvertimeMs += overtimeMs;
    if (
      overtimeMs > 0 &&
      term.overtimeEnabled &&
      term.overtimeHourlyMinor !== null &&
      term.overtimeHourlyMinor > 0
    ) {
      payNumerator += BigInt(overtimeMs) * BigInt(term.overtimeHourlyMinor);
    }
  }

  const denominator = BigInt(MS_PER_HOUR);
  const overtimePay = Number((payNumerator + denominator / 2n) / denominator);
  const termsAtMonthEnd = pickEffectiveTerms(terms, monthEnd);
  const monthlySalaryMinor = termsAtMonthEnd?.monthlySalaryMinor ?? 0;

  return {
    workedMs: totalWorkedMs,
    overtimeMs: totalOvertimeMs,
    workedMinutes: Math.round(totalWorkedMs / MS_PER_MINUTE),
    overtimeMinutes: Math.round(totalOvertimeMs / MS_PER_MINUTE),
    overtimePayMinor: overtimePay,
    monthlySalaryMinor,
    totalReferenceMinor: monthlySalaryMinor + overtimePay,
    shiftMinutes: termsAtMonthEnd?.shiftMinutes ?? null,
    termsAtMonthEnd,
  };
}

export function formatMinorUnits(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const absolute = Math.abs(Math.round(minor));
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}
