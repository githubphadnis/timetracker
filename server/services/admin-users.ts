import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { getDb, getRawDb } from '../db/client.js';
import { entries, userPayTerms, users } from '../db/schema.js';
import { generateDifferentPin, generatePin, hashPin } from '../auth/pin.js';
import { revokeAllSessionsForUser } from '../auth/session.js';
import { getWorkDateFromUtc } from '../../shared/time.js';
import { getTimeZone } from './settings.js';
import type {
  AdminCreateUserInput,
  AdminPatchUserInput,
  AdminPutPayTermsInput,
} from '../../shared/schema.js';
import {
  getLatestPayTermsByUser,
  toPayTermsView,
  upsertPayTerms,
  type PayTermsView,
} from './pay.js';
import { ServiceError, isUniqueConstraintError } from './entries.js';

export interface AdminUserView {
  id: number;
  name: string;
  label: string | null;
  role: 'member' | 'admin';
  isActive: boolean;
  mustChangePin: boolean;
  initialPin: string | null;
  payTerms: PayTermsView | null;
  entryCount: number;
}

type UserRow = typeof users.$inferSelect;

function normalizeLabel(label: string | null | undefined): string | null {
  if (label === undefined || label === null) return null;
  const trimmed = label.trim();
  return trimmed === '' ? null : trimmed;
}

function toAdminUserView(
  row: UserRow,
  payTerms: PayTermsView | null,
  entryCount: number,
): AdminUserView {
  return {
    id: row.id,
    name: row.name,
    label: row.label,
    role: row.role,
    isActive: row.isActive,
    mustChangePin: row.mustChangePin,
    // Only shown while the user still has not chosen a PIN of their own.
    initialPin: row.mustChangePin ? row.initialPin : null,
    payTerms,
    entryCount,
  };
}

function getLiveEntryCountsByUser(): Map<number, number> {
  const rows = getDb()
    .select({ userId: entries.userId, count: sql<number>`count(*)` })
    .from(entries)
    .where(isNull(entries.deletedAt))
    .groupBy(entries.userId)
    .all();
  return new Map(rows.map((row) => [row.userId, Number(row.count)]));
}

export function listAdminUsers(): AdminUserView[] {
  const db = getDb();
  const rows = db.select().from(users).orderBy(asc(users.name)).all();
  const latestTerms = getLatestPayTermsByUser();
  const counts = getLiveEntryCountsByUser();
  return rows.map((row) =>
    toAdminUserView(row, latestTerms.get(row.id) ?? null, counts.get(row.id) ?? 0),
  );
}

export function getAdminUserById(userId: number): AdminUserView | null {
  const db = getDb();
  const row = db.select().from(users).where(eq(users.id, userId)).get();
  if (!row) return null;
  const termsRows = db
    .select()
    .from(userPayTerms)
    .where(eq(userPayTerms.userId, userId))
    .orderBy(asc(userPayTerms.effectiveFrom))
    .all();
  const latestRow = termsRows.at(-1);
  const countRow = db
    .select({ count: sql<number>`count(*)` })
    .from(entries)
    .where(and(eq(entries.userId, userId), isNull(entries.deletedAt)))
    .get();
  return toAdminUserView(
    row,
    latestRow ? toPayTermsView(latestRow) : null,
    Number(countRow?.count ?? 0),
  );
}

function requireValidPayTerms(input: AdminCreateUserInput | AdminPutPayTermsInput): void {
  if (input.overtimeEnabled && input.overtimeHourlyMinor === null) {
    throw new ServiceError(
      'VALIDATION_FAILED',
      'Overtime hourly rate is required when overtime is enabled',
    );
  }
}

export function createAdminUser(
  input: AdminCreateUserInput,
): { user: AdminUserView; initialPin: string } {
  requireValidPayTerms(input);
  const now = Date.now();
  const effectiveFrom = getWorkDateFromUtc(now, getTimeZone());
  const initialPin = generatePin();
  const pinHash = hashPin(initialPin);
  const label = normalizeLabel(input.label);
  const overtimeHourlyMinor = input.overtimeEnabled ? input.overtimeHourlyMinor : null;

  const raw = getRawDb();
  const run = raw.transaction((): { userId: number; initialPin: string } => {
    const db = getDb();
    const existing = db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.name, input.name))
      .get();
    if (existing) {
      throw new ServiceError('CONFLICT', 'A user with that name already exists');
    }

    const inserted = db
      .insert(users)
      .values({
        name: input.name,
        label,
        role: input.role,
        pinHash,
        failedAttempts: 0,
        lockedUntil: null,
        isActive: true,
        mustChangePin: true,
        initialPin,
        createdAt: now,
      })
      .returning()
      .get();
    if (!inserted) {
      throw new ServiceError('INTERNAL_ERROR', 'Failed to create user');
    }

    db.insert(userPayTerms)
      .values({
        userId: inserted.id,
        effectiveFrom,
        shiftMinutes: input.shiftMinutes,
        overtimeGraceMinutes: input.overtimeGraceMinutes,
        overtimeEnabled: input.overtimeEnabled,
        monthlySalaryMinor: input.monthlySalaryMinor,
        overtimeHourlyMinor,
        createdAt: now,
      })
      .run();

    return { userId: inserted.id, initialPin };
  });

  let created: { userId: number; initialPin: string };
  try {
    created = run.immediate();
  } catch (err: unknown) {
    if (isUniqueConstraintError(err)) {
      throw new ServiceError('CONFLICT', 'A user with that name already exists');
    }
    throw err;
  }

  const user = getAdminUserById(created.userId);
  if (!user) {
    throw new ServiceError('INTERNAL_ERROR', 'Failed to create user');
  }
  return { user, initialPin: created.initialPin };
}

export function updateAdminUser(
  actorId: number,
  targetId: number,
  input: AdminPatchUserInput,
): AdminUserView {
  const raw = getRawDb();
  const run = raw.transaction((): number => {
    const db = getDb();
    const target = db.select().from(users).where(eq(users.id, targetId)).get();
    if (!target) {
      throw new ServiceError('NOT_FOUND', 'User not found');
    }

    const nextLabel = input.label !== undefined ? normalizeLabel(input.label) : target.label;
    const nextRole = input.role ?? target.role;
    const nextIsActive = input.isActive ?? target.isActive;

    const removesActiveAdmin =
      target.role === 'admin' &&
      target.isActive &&
      (nextRole !== 'admin' || nextIsActive === false);
    if (removesActiveAdmin) {
      const otherAdmin = db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'admin'), eq(users.isActive, true), ne(users.id, target.id)))
        .limit(1)
        .get();
      if (!otherAdmin) {
        throw new ServiceError('LAST_ADMIN', 'At least one active admin is required');
      }
    }

    if (target.id === actorId) {
      const demotesSelf = target.role === 'admin' && nextRole !== 'admin';
      const deactivatesSelf = !nextIsActive;
      if (demotesSelf || deactivatesSelf) {
        throw new ServiceError('CONFLICT', 'You cannot demote or deactivate your own account');
      }
    }

    db.update(users)
      .set({ label: nextLabel, role: nextRole, isActive: nextIsActive })
      .where(eq(users.id, targetId))
      .run();

    if (target.isActive && !nextIsActive) {
      revokeAllSessionsForUser(targetId);
    }
    return targetId;
  });

  const updatedId = run.immediate();
  const updated = getAdminUserById(updatedId);
  if (!updated) {
    throw new ServiceError('INTERNAL_ERROR', 'Failed to update user');
  }
  return updated;
}

export function deleteAdminUser(actorId: number, targetId: number): void {
  const raw = getRawDb();
  const run = raw.transaction((): void => {
    const db = getDb();
    const target = db.select().from(users).where(eq(users.id, targetId)).get();
    if (!target) {
      throw new ServiceError('NOT_FOUND', 'User not found');
    }
    if (target.id === actorId) {
      throw new ServiceError('CONFLICT', 'You cannot delete your own account');
    }
    if (target.role === 'admin' && target.isActive) {
      const otherAdmin = db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'admin'), eq(users.isActive, true), ne(users.id, target.id)))
        .limit(1)
        .get();
      if (!otherAdmin) {
        throw new ServiceError('LAST_ADMIN', 'At least one active admin is required');
      }
    }
    // Hard delete; sessions, pay terms and entries cascade via foreign keys.
    db.delete(users).where(eq(users.id, targetId)).run();
  });

  run.immediate();
}

export function resetUserPin(actorId: number, targetId: number): { initialPin: string } {
  const raw = getRawDb();
  const run = raw.transaction((): { initialPin: string } => {
    const db = getDb();
    const target = db.select().from(users).where(eq(users.id, targetId)).get();
    if (!target) {
      throw new ServiceError('NOT_FOUND', 'User not found');
    }
    if (target.id === actorId) {
      throw new ServiceError('CONFLICT', 'Use change PIN for your own account');
    }
    if (!target.isActive) {
      throw new ServiceError('CONFLICT', 'Cannot reset the PIN for an inactive user');
    }

    const initialPin = generateDifferentPin(target.pinHash);
    db.update(users)
      .set({
        pinHash: hashPin(initialPin),
        initialPin,
        mustChangePin: true,
        failedAttempts: 0,
        lockedUntil: null,
      })
      .where(eq(users.id, targetId))
      .run();
    revokeAllSessionsForUser(targetId);

    return { initialPin };
  });

  return run.immediate();
}

export function savePayTermsForUser(
  userId: number,
  input: AdminPutPayTermsInput,
): PayTermsView {
  requireValidPayTerms(input);
  const effectiveFrom = input.effectiveFrom ?? getWorkDateFromUtc(Date.now(), getTimeZone());
  return upsertPayTerms(
    userId,
    {
      shiftMinutes: input.shiftMinutes,
      overtimeGraceMinutes: input.overtimeGraceMinutes,
      overtimeEnabled: input.overtimeEnabled,
      monthlySalaryMinor: input.monthlySalaryMinor,
      overtimeHourlyMinor: input.overtimeHourlyMinor,
    },
    effectiveFrom,
  );
}
