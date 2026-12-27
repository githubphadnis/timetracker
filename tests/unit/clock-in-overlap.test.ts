import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let userA: number;
let userB: number;
let clockIn: typeof import('../../server/services/entries.js')['clockIn'];
let getOpenEntry: typeof import('../../server/services/entries.js')['getOpenEntry'];
let ServiceError: typeof import('../../server/services/entries.js')['ServiceError'];

function serviceErrorCode(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (error) {
    return error instanceof ServiceError ? error.code : null;
  }
}

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetracker-clockin-'));
  process.env.DATA_DIR = tempDir;

  const { runMigrations } = await import('../../server/db/migrate.js');
  const { getDb } = await import('../../server/db/client.js');
  const { users } = await import('../../server/db/schema.js');
  const entriesService = await import('../../server/services/entries.js');
  clockIn = entriesService.clockIn;
  getOpenEntry = entriesService.getOpenEntry;
  ServiceError = entriesService.ServiceError;

  runMigrations();
  const now = Date.now();
  const db = getDb();
  userA = db
    .insert(users)
    .values({ name: 'Clock A', label: null, role: 'member', pinHash: 'x', createdAt: now })
    .returning({ id: users.id })
    .get().id;
  userB = db
    .insert(users)
    .values({ name: 'Clock B', label: null, role: 'member', pinHash: 'x', createdAt: now })
    .returning({ id: users.id })
    .get().id;
});

afterAll(async () => {
  const { closeDb } = await import('../../server/db/client.js');
  closeDb();
  fs.rmSync(tempDir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
});

describe('clockIn overlap guard', () => {
  it('rejects clock-in inside an existing closed live shift, but ignores deleted shifts', async () => {
    const now = Date.now();
    const { getDb } = await import('../../server/db/client.js');
    const { entries, users } = await import('../../server/db/schema.js');
    const { getWorkDateFromUtc } = await import('../../shared/time.js');
    const { eq } = await import('drizzle-orm');
    const db = getDb();
    const workDate = getWorkDateFromUtc(now, 'Asia/Kolkata');

    const covering = db
      .insert(entries)
      .values({
        userId: userA,
        workDate,
        startAt: now - 10 * 60_000,
        endAt: now + 10 * 60_000,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: entries.id })
      .get();

    expect(serviceErrorCode(() => clockIn(userA))).toBe('ENTRY_OVERLAP');
    expect(getOpenEntry(userA)).toBeNull();

    db.update(entries).set({ deletedAt: now }).where(eq(entries.id, covering.id)).run();
    const created = clockIn(userA);
    expect(created.userId).toBe(userA);
    expect(created.endAt).toBeNull();
    expect(getOpenEntry(userA)?.id).toBe(created.id);

    // A closed shift that already ended does not block a fresh clock-in.
    db.update(entries)
      .set({ deletedAt: null, startAt: now - 20 * 60_000, endAt: now - 10 * 60_000 })
      .where(eq(entries.id, covering.id))
      .run();
    const createdB = clockIn(userB);
    expect(createdB.userId).toBe(userB);
    expect(db.select({ id: users.id }).from(users).where(eq(users.id, userB)).get()?.id).toBe(userB);
  });
});
