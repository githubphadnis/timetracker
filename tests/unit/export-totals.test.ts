import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let userId: number;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetracker-export-totals-'));
  process.env.DATA_DIR = tempDir;

  const { runMigrations } = await import('../../server/db/migrate.js');
  const { getDb } = await import('../../server/db/client.js');
  const { users, entries } = await import('../../server/db/schema.js');

  runMigrations();
  const db = getDb();
  const now = Date.now();
  const user = db
    .insert(users)
    .values({ name: 'Totals User', label: null, role: 'member', pinHash: 'x', createdAt: now })
    .returning({ id: users.id })
    .get();
  userId = user.id;

  const base = 1_800_000_000_000;
  const second = 1000;
  db.insert(entries)
    .values([
      {
        userId,
        workDate: '2026-12-17',
        startAt: base,
        endAt: base + 30 * second,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      },
      {
        userId,
        workDate: '2026-12-17',
        startAt: base + 600_000,
        endAt: base + 600_000 + 30 * second,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      },
      {
        userId,
        workDate: '2026-12-17',
        startAt: base + 1_200_000,
        endAt: base + 1_200_000 + 3 * 3_600_000,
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

describe('export totals exact ms aggregation', () => {
  it('sums exact ms then rounds once for export, summary, and calendar', async () => {
    const { generateExport, generateExportSummary, generateCalendar } = await import(
      '../../server/services/export.js'
    );

    // Two 30-second entries: per-entry rounding would be 1+1 = 2 minutes;
    // exact total is 60 seconds = 1 minute.
    const exported = generateExport('2026-12-01', '2026-12-31', userId);
    expect(exported.totalMinutes).toBe(1);
    const totalRow = exported.rows[exported.rows.length - 1];
    expect(totalRow?.user).toBe('TOTAL');
    expect(totalRow?.hoursHhmm).toBe('00:01');
    expect(totalRow?.hoursDecimal).toBe('0.02');

    const summary = generateExportSummary('2026-12-01', '2026-12-31');
    expect(summary.find((row) => row.id === userId)?.totalMinutes).toBe(1);

    const calendar = generateCalendar('2026-12-01', '2026-12-31');
    expect(calendar).toEqual([{ date: '2026-12-17', count: 1, totalMinutes: 1 }]);
  });
});
