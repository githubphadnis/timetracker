import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { absences } from '../db/schema.js';

export interface AbsenceView {
  workDate: string;
  createdAt: number;
}

export function listAbsences(userId: number, from: string, to: string): AbsenceView[] {
  const rows = getDb()
    .select({ workDate: absences.workDate, createdAt: absences.createdAt })
    .from(absences)
    .where(and(eq(absences.userId, userId), gte(absences.workDate, from), lte(absences.workDate, to)))
    .orderBy(asc(absences.workDate))
    .all();
  return rows;
}

/** Idempotent: marking an already-absent day returns the existing record unchanged. */
export function markAbsence(userId: number, workDate: string): AbsenceView {
  const db = getDb();
  db.insert(absences)
    .values({ userId, workDate, createdAt: Date.now() })
    .onConflictDoNothing({ target: [absences.userId, absences.workDate] })
    .run();
  const row = db
    .select({ workDate: absences.workDate, createdAt: absences.createdAt })
    .from(absences)
    .where(and(eq(absences.userId, userId), eq(absences.workDate, workDate)))
    .get();
  if (!row) {
    throw new Error('Failed to mark absence');
  }
  return row;
}

/** Idempotent: deleting a day that is not marked is a no-op. */
export function unmarkAbsence(userId: number, workDate: string): void {
  getDb()
    .delete(absences)
    .where(and(eq(absences.userId, userId), eq(absences.workDate, workDate)))
    .run();
}
