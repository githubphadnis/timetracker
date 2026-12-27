import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetracker-calendar-'));
  process.env.DATA_DIR = tempDir;

  const { runMigrations } = await import('../../server/db/migrate.js');
  const { getDb } = await import('../../server/db/client.js');
  const { users, entries } = await import('../../server/db/schema.js');

  runMigrations();
  const db = getDb();
  const now = Date.now();
  db.insert(users)
    .values([
      { name: 'Member 1', label: 'Staff', role: 'member', pinHash: 'x', createdAt: now },
      { name: 'Member 2', label: 'Staff', role: 'member', pinHash: 'x', createdAt: now },
    ])
    .run();

  const insertedUsers = db.select({ id: users.id, name: users.name }).from(users).all();
  const member1 = insertedUsers.find((user) => user.name === 'Member 1')!.id;
  const member2 = insertedUsers.find((user) => user.name === 'Member 2')!.id;

  db.insert(entries)
    .values([
      {
        userId: member1,
        workDate: '2026-12-17',
        startAt: now - 7 * 60 * 60 * 1000,
        endAt: now - 3 * 60 * 60 * 1000,
        source: 'clock',
        createdAt: now,
        updatedAt: now,
      },
      {
        userId: member1,
        workDate: '2026-12-17',
        startAt: now - 2 * 60 * 60 * 1000,
        endAt: now - 60 * 60 * 1000,
        source: 'clock',
        createdAt: now,
        updatedAt: now,
      },
      {
        userId: member2,
        workDate: '2026-12-17',
        startAt: now - 4 * 60 * 60 * 1000,
        endAt: now - 2 * 60 * 60 * 1000,
        source: 'clock',
        createdAt: now,
        updatedAt: now,
      },
      {
        userId: member2,
        workDate: '2026-12-18',
        startAt: now - 2 * 60 * 60 * 1000,
        endAt: now - 60 * 60 * 1000,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      },
      {
        userId: member2,
        workDate: '2026-12-18',
        startAt: now - 2 * 60 * 60 * 1000,
        endAt: now - 60 * 60 * 1000,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
        deletedAt: now,
      },
    ])
    .run();
});

afterAll(async () => {
  const { closeDb } = await import('../../server/db/client.js');
  closeDb();
  fs.rmSync(tempDir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
});

describe('generateCalendar', () => {
  it('counts distinct people per day and ignores deleted entries', async () => {
    const { generateCalendar } = await import('../../server/services/export.js');
    const rows = generateCalendar('2026-12-01', '2026-12-31');

    expect(rows).toEqual([
      { date: '2026-12-17', count: 2, totalMinutes: 7 * 60 },
      { date: '2026-12-18', count: 1, totalMinutes: 60 },
    ]);
  });
});
