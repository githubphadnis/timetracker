import { and, asc, eq, gte, isNull, lte } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { entries, userPayTerms, users } from '../db/schema.js';
import { monthBounds } from '../../shared/time.js';
import {
  aggregateEntriesByWorkDate,
  aggregatePeriodPay,
  formatMinorUnits,
  type PayDay,
  type PayTerms,
} from '../../shared/pay.js';
import { ServiceError } from './entries.js';
import { csvEscape } from './export.js';

export interface PayTermsView {
  effectiveFrom: string;
  shiftMinutes: number;
  overtimeGraceMinutes: number;
  overtimeEnabled: boolean;
  monthlySalaryMinor: number | null;
  overtimeHourlyMinor: number | null;
}

export interface PayTermsInput {
  shiftMinutes: number;
  overtimeGraceMinutes: number;
  overtimeEnabled: boolean;
  monthlySalaryMinor: number | null;
  overtimeHourlyMinor: number | null;
}

export interface PaySummaryRow {
  userId: number;
  name: string;
  label: string | null;
  isActive: boolean;
  shiftMinutes: number | null;
  workedMinutes: number;
  overtimeMinutes: number;
  overtimePayMinor: number;
  monthlySalaryMinor: number;
  totalReferenceMinor: number;
}

export interface MePayResponseBody {
  terms: PayTermsView | null;
  summary: {
    workedMinutes: number;
    overtimeMinutes: number;
    overtimePayMinor: number;
    monthlySalaryMinor: number;
    totalReferenceMinor: number;
  };
}

export function toPayTermsView(row: PayTerms | PayTermsView): PayTermsView {
  return {
    effectiveFrom: row.effectiveFrom,
    shiftMinutes: row.shiftMinutes,
    overtimeGraceMinutes: row.overtimeGraceMinutes,
    overtimeEnabled: row.overtimeEnabled,
    monthlySalaryMinor: row.monthlySalaryMinor,
    overtimeHourlyMinor: row.overtimeHourlyMinor,
  };
}

export function getPayTermsHistory(userId: number): PayTerms[] {
  return getDb()
    .select({
      effectiveFrom: userPayTerms.effectiveFrom,
      shiftMinutes: userPayTerms.shiftMinutes,
      overtimeGraceMinutes: userPayTerms.overtimeGraceMinutes,
      overtimeEnabled: userPayTerms.overtimeEnabled,
      monthlySalaryMinor: userPayTerms.monthlySalaryMinor,
      overtimeHourlyMinor: userPayTerms.overtimeHourlyMinor,
    })
    .from(userPayTerms)
    .where(eq(userPayTerms.userId, userId))
    .orderBy(asc(userPayTerms.effectiveFrom))
    .all();
}

/** Latest row per user by effectiveFrom (regardless of today) for the admin list. */
export function getLatestPayTermsByUser(): Map<number, PayTermsView> {
  const rows = getDb()
    .select()
    .from(userPayTerms)
    .orderBy(asc(userPayTerms.userId), asc(userPayTerms.effectiveFrom))
    .all();
  const latest = new Map<number, PayTermsView>();
  for (const row of rows) {
    latest.set(row.userId, toPayTermsView(row));
  }
  return latest;
}

export function upsertPayTerms(
  userId: number,
  input: PayTermsInput,
  effectiveFrom: string,
  now: number = Date.now(),
): PayTermsView {
  const db = getDb();
  const target = db.select({ id: users.id }).from(users).where(eq(users.id, userId)).get();
  if (!target) {
    throw new ServiceError('NOT_FOUND', 'User not found');
  }
  if (input.overtimeEnabled && input.overtimeHourlyMinor === null) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'Overtime hourly rate is required when overtime is enabled',
    );
  }
  const overtimeHourlyMinor = input.overtimeEnabled ? input.overtimeHourlyMinor : null;

  db.insert(userPayTerms)
    .values({
      userId,
      effectiveFrom,
      shiftMinutes: input.shiftMinutes,
      overtimeGraceMinutes: input.overtimeGraceMinutes,
      overtimeEnabled: input.overtimeEnabled,
      monthlySalaryMinor: input.monthlySalaryMinor,
      overtimeHourlyMinor,
      createdAt: now,
    })
    .onConflictDoUpdate({
      target: [userPayTerms.userId, userPayTerms.effectiveFrom],
      set: {
        shiftMinutes: input.shiftMinutes,
        overtimeGraceMinutes: input.overtimeGraceMinutes,
        overtimeEnabled: input.overtimeEnabled,
        monthlySalaryMinor: input.monthlySalaryMinor,
        overtimeHourlyMinor,
      },
    })
    .run();

  const saved = db
    .select()
    .from(userPayTerms)
    .where(and(eq(userPayTerms.userId, userId), eq(userPayTerms.effectiveFrom, effectiveFrom)))
    .get();
  if (!saved) {
    throw new ServiceError('INTERNAL_ERROR', 'Failed to save pay terms');
  }
  return toPayTermsView(saved);
}

/**
 * Pay summary rows for a month. Worked/overtime minutes are summed from exact
 * ms and rounded once; overtime pay uses the term effective on each workDate
 * and rounds once at the end. Salary and displayed shiftMinutes use the term
 * effective on the last day of the month.
 */
export function generateAdminPaySummaryRows(month: string): PaySummaryRow[] {
  const { from, to: monthEnd } = monthBounds(month);
  const db = getDb();

  const allUsers = db
    .select({ id: users.id, name: users.name, label: users.label, isActive: users.isActive })
    .from(users)
    .orderBy(asc(users.name))
    .all();

  const monthEntries = db
    .select({
      userId: entries.userId,
      workDate: entries.workDate,
      startAt: entries.startAt,
      endAt: entries.endAt,
    })
    .from(entries)
    .where(
      and(
        gte(entries.workDate, from),
        lte(entries.workDate, monthEnd),
        isNull(entries.deletedAt),
      ),
    )
    .all();

  const usersWithEntries = new Set<number>();
  const entriesByUser = new Map<number, typeof monthEntries>();
  for (const row of monthEntries) {
    usersWithEntries.add(row.userId);
    const list = entriesByUser.get(row.userId);
    if (list) list.push(row);
    else entriesByUser.set(row.userId, [row]);
  }

  const includedUsers = allUsers.filter((u) => u.isActive || usersWithEntries.has(u.id));

  const allTerms = db
    .select({
      userId: userPayTerms.userId,
      effectiveFrom: userPayTerms.effectiveFrom,
      shiftMinutes: userPayTerms.shiftMinutes,
      overtimeGraceMinutes: userPayTerms.overtimeGraceMinutes,
      overtimeEnabled: userPayTerms.overtimeEnabled,
      monthlySalaryMinor: userPayTerms.monthlySalaryMinor,
      overtimeHourlyMinor: userPayTerms.overtimeHourlyMinor,
    })
    .from(userPayTerms)
    .orderBy(asc(userPayTerms.userId), asc(userPayTerms.effectiveFrom))
    .all();

  const termsByUser = new Map<number, PayTerms[]>();
  for (const row of allTerms) {
    const terms: PayTerms = {
      effectiveFrom: row.effectiveFrom,
      shiftMinutes: row.shiftMinutes,
      overtimeGraceMinutes: row.overtimeGraceMinutes,
      overtimeEnabled: row.overtimeEnabled,
      monthlySalaryMinor: row.monthlySalaryMinor,
      overtimeHourlyMinor: row.overtimeHourlyMinor,
    };
    const list = termsByUser.get(row.userId);
    if (list) list.push(terms);
    else termsByUser.set(row.userId, [terms]);
  }

  return includedUsers.map((user) => {
    const days: PayDay[] = aggregateEntriesByWorkDate(entriesByUser.get(user.id) ?? []);
    const period = aggregatePeriodPay(days, termsByUser.get(user.id) ?? [], monthEnd);
    return {
      userId: user.id,
      name: user.name,
      label: user.label,
      isActive: user.isActive,
      shiftMinutes: period.shiftMinutes,
      workedMinutes: period.workedMinutes,
      overtimeMinutes: period.overtimeMinutes,
      overtimePayMinor: period.overtimePayMinor,
      monthlySalaryMinor: period.monthlySalaryMinor,
      totalReferenceMinor: period.totalReferenceMinor,
    };
  });
}

export function getMePay(userId: number, month: string): MePayResponseBody {
  const { from, to: monthEnd } = monthBounds(month);
  const db = getDb();
  const terms = getPayTermsHistory(userId);
  const entryRows = db
    .select({
      workDate: entries.workDate,
      startAt: entries.startAt,
      endAt: entries.endAt,
    })
    .from(entries)
    .where(
      and(
        eq(entries.userId, userId),
        gte(entries.workDate, from),
        lte(entries.workDate, monthEnd),
        isNull(entries.deletedAt),
      ),
    )
    .all();
  const period = aggregatePeriodPay(aggregateEntriesByWorkDate(entryRows), terms, monthEnd);
  return {
    terms: period.termsAtMonthEnd ? toPayTermsView(period.termsAtMonthEnd) : null,
    summary: {
      workedMinutes: period.workedMinutes,
      overtimeMinutes: period.overtimeMinutes,
      overtimePayMinor: period.overtimePayMinor,
      monthlySalaryMinor: period.monthlySalaryMinor,
      totalReferenceMinor: period.totalReferenceMinor,
    },
  };
}

const PAY_CSV_HEADER =
  'user_id,user,designation,is_active,shift_minutes,worked_minutes,overtime_minutes,overtime_pay,monthly_salary,total_reference';

export function paySummaryToCsv(rows: readonly PaySummaryRow[]): string {
  const lines = [PAY_CSV_HEADER];
  for (const row of rows) {
    lines.push(
      [
        csvEscape(row.userId),
        csvEscape(row.name, true),
        csvEscape(row.label, true),
        csvEscape(row.isActive ? 'true' : 'false'),
        csvEscape(row.shiftMinutes),
        csvEscape(row.workedMinutes),
        csvEscape(row.overtimeMinutes),
        csvEscape(formatMinorUnits(row.overtimePayMinor)),
        csvEscape(formatMinorUnits(row.monthlySalaryMinor)),
        csvEscape(formatMinorUnits(row.totalReferenceMinor)),
      ].join(','),
    );
  }
  return lines.join('\n') + '\n';
}
