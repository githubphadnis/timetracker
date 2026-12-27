import { eq, and, isNull, isNotNull, lte, gt, sql, gte } from 'drizzle-orm';
import { getDb, getRawDb } from '../db/client.js';
import { entries } from '../db/schema.js';
import {
  computeStartAt,
  computeEndAt,
  getWorkDateFromUtc,
  durationMinutes,
  durationMs,
  utcMsToTimeString,
} from '../../shared/time.js';
import { getTimeZone } from './settings.js';

export type EntryRow = typeof entries.$inferSelect;

export interface DayAggregate {
  date: string;
  totalMinutes: number;
}

/** Error carrying a spec error code; the Fastify error handler maps code -> HTTP status. */
export class ServiceError extends Error {
  readonly code: string;
  readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ServiceError';
    this.code = code;
    this.details = details;
  }
}

/** Clock-skew grace for "no future start times" (R6). */
const FUTURE_GRACE_MS = 2 * 60 * 1000;
const MAX_SHIFT_MINUTES = 16 * 60;

export function getOpenEntry(userId: number): EntryRow | null {
  const db = getDb();
  return (
    db
      .select()
      .from(entries)
      .where(and(eq(entries.userId, userId), isNull(entries.endAt), isNull(entries.deletedAt)))
      .get() ?? null
  );
}

function getLiveEntryById(entryId: number): EntryRow | null {
  const db = getDb();
  return (
    db
      .select()
      .from(entries)
      .where(and(eq(entries.id, entryId), isNull(entries.deletedAt)))
      .get() ?? null
  );
}

/** Loads an entry for mutation, distinguishing "not found" (404) from "not yours" (403). */
function requireOwnEntry(entryId: number, userId: number): EntryRow {
  const row = getLiveEntryById(entryId);
  if (!row) {
    throw new ServiceError('NOT_FOUND', 'Entry not found');
  }
  if (row.userId !== userId) {
    throw new ServiceError('FORBIDDEN', 'You can only change your own entries.');
  }
  return row;
}

export function getEntriesByDateRange(
  userId: number,
  from: string,
  to: string,
): { entries: EntryRow[]; days: DayAggregate[] } {
  const db = getDb();
  const rows = db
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

  const dayMap = new Map<string, number>();
  for (const row of rows) {
    // An open entry has no known end yet, so it contributes 0 minutes.
    const ms = row.endAt !== null ? durationMs(row.startAt, row.endAt) : 0;
    dayMap.set(row.workDate, (dayMap.get(row.workDate) ?? 0) + ms);
  }

  const days: DayAggregate[] = [...dayMap.entries()]
    .map(([date, totalMs]) => ({ date, totalMinutes: Math.round(totalMs / 60_000) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return { entries: rows, days };
}

/**
 * Bounds-safe overlap check (R5). An open entry (end_at IS NULL) is treated
 * as extending indefinitely, so any new shift that starts while it is open
 * overlaps it.
 */
export function hasOverlap(
  userId: number,
  startAt: number,
  endAt: number | null,
  excludeId?: number,
): boolean {
  const db = getDb();
  const conditions = [
    eq(entries.userId, userId),
    isNull(entries.deletedAt),
    sql`(${entries.endAt} IS NULL OR ${entries.endAt} > ${startAt})`,
  ];
  if (endAt !== null) {
    conditions.push(sql`${entries.startAt} < ${endAt}`);
  }
  if (excludeId !== undefined) {
    conditions.push(sql`${entries.id} <> ${excludeId}`);
  }
  const row = db
    .select({ id: entries.id })
    .from(entries)
    .where(and(...conditions))
    .limit(1)
    .get();
  return !!row;
}

function findByIdempotencyKey(userId: number, key: string): EntryRow | null {
  const db = getDb();
  return (
    db
      .select()
      .from(entries)
      .where(and(eq(entries.userId, userId), eq(entries.idempotencyKey, key)))
      .get() ?? null
  );
}

function alreadyClockedIn(open: EntryRow): ServiceError {
  return new ServiceError('ALREADY_CLOCKED_IN', 'You are still clocked in.', {
    openEntry: { id: open.id, workDate: open.workDate, startAt: open.startAt },
  });
}

/**
 * Clock in (R1/R3/R11). Always rejects with ALREADY_CLOCKED_IN + the open entry
 * when the user still has an open shift (no auto-close, no admin workaround).
 * Also rejects a clock-in that lands inside an existing closed live shift.
 */
export function clockIn(userId: number, idempotencyKey?: string): EntryRow {
  if (idempotencyKey) {
    const existing = findByIdempotencyKey(userId, idempotencyKey);
    if (existing) return existing;
  }

  const timeZone = getTimeZone();
  const raw = getRawDb();
  const run = raw.transaction((): EntryRow => {
    const db = getDb();
    const now = Date.now();

    const open = getOpenEntry(userId);
    if (open) throw alreadyClockedIn(open);

    const covered = db
      .select({ id: entries.id })
      .from(entries)
      .where(
        and(
          eq(entries.userId, userId),
          isNull(entries.deletedAt),
          isNotNull(entries.endAt),
          lte(entries.startAt, now),
          gt(entries.endAt, now),
        ),
      )
      .limit(1)
      .get();
    if (covered) {
      throw new ServiceError('ENTRY_OVERLAP', 'Shift overlaps an existing entry');
    }

    const workDate = getWorkDateFromUtc(now, timeZone);
    const inserted = db
      .insert(entries)
      .values({
        userId,
        workDate,
        startAt: now,
        endAt: null,
        note: null,
        source: 'clock',
        idempotencyKey: idempotencyKey ?? null,
        modified: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .returning()
      .get();

    if (!inserted) {
      throw new ServiceError('INTERNAL_ERROR', 'Failed to clock in');
    }
    return inserted;
  });

  try {
    return run.immediate();
  } catch (err: unknown) {
    // The partial unique index is the last line of defence (R1): if another
    // process won the race, surface the same 409 + open entry.
    if (isUniqueConstraintError(err)) {
      const open = getOpenEntry(userId);
      if (open) throw alreadyClockedIn(open);
    }
    throw err;
  }
}

/**
 * Clock out (R2/R11). Stores the clock-out idempotency key on the entry it closes;
 * a retry with the same key returns that same closed entry.
 */
export function clockOut(userId: number, idempotencyKey?: string): EntryRow {
  if (idempotencyKey) {
    const existing = findByIdempotencyKey(userId, idempotencyKey);
    if (existing && existing.endAt !== null) return existing;
  }

  const raw = getRawDb();
  const run = raw.transaction((): EntryRow => {
    const db = getDb();
    const now = Date.now();

    const open = getOpenEntry(userId);
    if (!open) {
      throw new ServiceError('NOT_CLOCKED_IN', 'You are not clocked in.');
    }

    const updated = db
      .update(entries)
      .set({
        endAt: now,
        updatedAt: now,
        ...(idempotencyKey !== undefined ? { idempotencyKey } : {}),
      })
      .where(and(eq(entries.id, open.id), isNull(entries.endAt)))
      .returning()
      .get();

    if (!updated) {
      throw new ServiceError('NOT_CLOCKED_IN', 'You are not clocked in.');
    }
    return updated;
  });

  return run.immediate();
}

/**
 * Resolve a forgotten clock-out (R3): close the open entry at `endedAt`,
 * optionally starting a fresh shift now.
 */
export function resolveOpen(
  userId: number,
  endedAt: number,
  clockInNow: boolean,
): { closed: EntryRow; entry: EntryRow | null } {
  const timeZone = getTimeZone();
  const raw = getRawDb();
  const run = raw.transaction((): { closed: EntryRow; entry: EntryRow | null } => {
    const db = getDb();
    const now = Date.now();

    const open = getOpenEntry(userId);
    if (!open) {
      throw new ServiceError('NOT_CLOCKED_IN', 'You are not clocked in.');
    }
    if (endedAt <= open.startAt) {
      throw new ServiceError('VALIDATION_FAILED', 'Ended before started');
    }
    if (endedAt > now + FUTURE_GRACE_MS) {
      throw new ServiceError('VALIDATION_FAILED', 'End time cannot be in the future');
    }

    const closed = db
      .update(entries)
      .set({ endAt: endedAt, updatedAt: now })
      .where(and(eq(entries.id, open.id), isNull(entries.endAt)))
      .returning()
      .get();

    if (!closed) {
      throw new ServiceError('NOT_CLOCKED_IN', 'You are not clocked in.');
    }

    let entry: EntryRow | null = null;
    if (clockInNow) {
      entry =
        db
          .insert(entries)
          .values({
            userId,
            workDate: getWorkDateFromUtc(now, timeZone),
            startAt: now,
            endAt: null,
            note: null,
            source: 'clock',
            idempotencyKey: null,
            modified: false,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
          })
          .returning()
          .get() ?? null;
      if (!entry) {
        throw new ServiceError('INTERNAL_ERROR', 'Failed to clock in');
      }
    }

    return { closed, entry };
  });

  return run.immediate();
}

/**
 * Create a manual entry (R4/R5/R6). Overlap check and write happen inside one
 * BEGIN IMMEDIATE transaction so concurrent writes cannot interleave.
 */
export function createManualEntry(
  userId: number,
  input: { workDate: string; startTime: string; endTime: string; note?: string },
): EntryRow {
  const timeZone = getTimeZone();
  const startAt = computeStartAt(input.workDate, input.startTime, timeZone);
  const endAt = computeEndAt(input.workDate, input.startTime, input.endTime, timeZone);

  if (endAt <= startAt) {
    throw new ServiceError('VALIDATION_FAILED', 'End must be after start');
  }

  const mins = durationMinutes(startAt, endAt);
  if (mins < 1 || mins > MAX_SHIFT_MINUTES) {
    throw new ServiceError('VALIDATION_FAILED', 'Shift must be between 1 minute and 16 hours');
  }

  const raw = getRawDb();
  const run = raw.transaction((): EntryRow => {
    const db = getDb();
    const now = Date.now();

    if (startAt > now + FUTURE_GRACE_MS) {
      throw new ServiceError('VALIDATION_FAILED', 'Cannot create future shifts');
    }

    if (hasOverlap(userId, startAt, endAt)) {
      throw new ServiceError('ENTRY_OVERLAP', 'Shift overlaps an existing entry');
    }

    const created = db
      .insert(entries)
      .values({
        userId,
        workDate: input.workDate,
        startAt,
        endAt,
        note: input.note ?? null,
        source: 'manual',
        idempotencyKey: null,
        modified: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .returning()
      .get();

    if (!created) {
      throw new ServiceError('INTERNAL_ERROR', 'Failed to create entry');
    }
    return created;
  });

  return run.immediate();
}

/**
 * Edit an entry (R8). Marks `modified = true`, re-validates duration, overlap,
 * and future start inside a BEGIN IMMEDIATE transaction.
 */
export function patchEntry(
  entryId: number,
  userId: number,
  input: { workDate?: string; startTime?: string; endTime?: string; note?: string },
): EntryRow {
  const timeZone = getTimeZone();
  const raw = getRawDb();
  const run = raw.transaction((): EntryRow => {
    const db = getDb();
    const now = Date.now();

    const existing = requireOwnEntry(entryId, userId);

    const workDate = input.workDate ?? existing.workDate;
    // Compare supplied values with the entry's current values in the active
    // timezone; an unchanged edit (e.g. note only) must keep the stored instants
    // even if the saved workDate no longer matches the local date after an
    // admin timezone change. Recompute only the fields that actually changed.
    const currentStartTime = utcMsToTimeString(existing.startAt, timeZone);
    const currentEndTime =
      existing.endAt !== null ? utcMsToTimeString(existing.endAt, timeZone) : undefined;
    const startTime = input.startTime ?? currentStartTime;
    const endTime = input.endTime ?? currentEndTime;
    const note = input.note !== undefined ? input.note : existing.note;

    const workDateChanged = input.workDate !== undefined && input.workDate !== existing.workDate;
    const startTimeChanged = input.startTime !== undefined && input.startTime !== currentStartTime;
    const endTimeChanged = input.endTime !== undefined && input.endTime !== currentEndTime;

    let startAt = existing.startAt;
    let endAt = existing.endAt;

    if (workDateChanged || startTimeChanged) {
      startAt = computeStartAt(workDate, startTime, timeZone);
    }

    if (endTime !== undefined && (workDateChanged || startTimeChanged || endTimeChanged)) {
      endAt = computeEndAt(workDate, startTime, endTime, timeZone);
    }

    if (startAt > now + FUTURE_GRACE_MS) {
      throw new ServiceError('VALIDATION_FAILED', 'Cannot set a shift to start in the future');
    }

    if (endAt !== null) {
      if (endAt <= startAt) {
        throw new ServiceError('VALIDATION_FAILED', 'End must be after start');
      }
      const mins = durationMinutes(startAt, endAt);
      if (mins < 1 || mins > MAX_SHIFT_MINUTES) {
        throw new ServiceError('VALIDATION_FAILED', 'Shift must be between 1 minute and 16 hours');
      }
    }

    if (hasOverlap(userId, startAt, endAt, entryId)) {
      throw new ServiceError('ENTRY_OVERLAP', 'Shift overlaps an existing entry');
    }

    const updated = db
      .update(entries)
      .set({ workDate, startAt, endAt, note, modified: true, updatedAt: now })
      .where(and(eq(entries.id, entryId), eq(entries.userId, userId), isNull(entries.deletedAt)))
      .returning()
      .get();

    if (!updated) {
      throw new ServiceError('INTERNAL_ERROR', 'Failed to update entry');
    }
    return updated;
  });

  return run.immediate();
}

/** Soft delete (R8) — payroll history is never physically removed. */
export function deleteEntry(entryId: number, userId: number): void {
  const db = getDb();
  // Ownership/not-found check (throws NOT_FOUND or FORBIDDEN).
  requireOwnEntry(entryId, userId);
  const now = Date.now();
  db.update(entries)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(entries.id, entryId), eq(entries.userId, userId), isNull(entries.deletedAt)))
    .run();
}

export function isUniqueConstraintError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY';
}
