import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  msUntilNextBackup,
  rescheduleDailyBackup,
  scheduleDailyBackup,
} from '../../server/services/backup.js';
import { setTimeZone } from '../../server/services/settings.js';

let tempDir: string;
let backupPath: string;
let keptCount: number;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetracker-backup-'));
  process.env.DATA_DIR = tempDir;
  process.env.LOG_LEVEL = 'silent';
  process.env.BACKUP_KEEP = '1';

  const { runMigrations } = await import('../../server/db/migrate.js');
  const { getDb } = await import('../../server/db/client.js');
  const { users } = await import('../../server/db/schema.js');
  const { runBackup } = await import('../../server/services/backup.js');

  runMigrations();
  getDb()
    .insert(users)
    .values({ name: 'Backup User', label: null, role: 'member', pinHash: 'x', createdAt: Date.now() })
    .run();

  const backupDir = path.join(tempDir, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  fs.writeFileSync(path.join(backupDir, 'app-0000-01-01T00-00.db'), 'old');

  const result = await runBackup();
  backupPath = result.path;
  keptCount = result.kept;
});

afterAll(async () => {
  const { closeDb } = await import('../../server/db/client.js');
  closeDb();
  fs.rmSync(tempDir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
  delete process.env.LOG_LEVEL;
  delete process.env.BACKUP_KEEP;
});

describe('runBackup', () => {
  it('awaits the async SQLite backup before returning and rotating', () => {
    expect(fs.existsSync(backupPath)).toBe(true);
    expect(keptCount).toBe(1);
    const backupDir = path.join(tempDir, 'backups');
    const files = fs.readdirSync(backupDir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^app-.*\.db$/);

    const raw = new Database(backupPath, { readonly: true });
    try {
      const row = raw.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
      expect(row.count).toBe(1);
    } finally {
      raw.close();
    }
  });
});

describe('msUntilNextBackup', () => {
  it('computes the next 03:00 in Asia/Kolkata', () => {
    // 05:30 IST on 2026-12-26 → next 03:00 IST is 21:30 UTC the same day
    const now = Date.UTC(2026, 11, 26, 0, 0, 0);
    expect(msUntilNextBackup(now, 'Asia/Kolkata')).toBe(21.5 * 3600_000);
  });

  it('rolls to the next day once 03:00 local has passed', () => {
    // 04:00 IST on 2026-12-26 = 22:30 UTC on 2026-12-25
    const now = Date.UTC(2026, 11, 25, 22, 30, 0);
    expect(msUntilNextBackup(now, 'Asia/Kolkata')).toBe(23 * 3600_000);
  });

  it('is DST-aware in America/New_York', () => {
    // 07:00 EST on 2026-03-07 → next 03:00 is 03:00 EDT on 2026-03-08 = 07:00 UTC
    const springNow = Date.UTC(2026, 2, 7, 12, 0, 0);
    expect(msUntilNextBackup(springNow, 'America/New_York')).toBe(19 * 3600_000);
    // A fixed -05:00 calculation would wrongly give 20 hours.
  });
});

describe('daily backup scheduling', () => {
  it('rescheduleDailyBackup cancels the pending timer and re-arms for the current timezone', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 26, 0, 0, 0))); // 05:30 IST / 19:00 EST Dec 25
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    try {
      rescheduleDailyBackup(); // no logger registered yet: safe no-op
      expect(setTimeoutSpy).not.toHaveBeenCalled();

      scheduleDailyBackup(vi.fn());
      expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
      expect(setTimeoutSpy.mock.calls[0]?.[1]).toBe(21.5 * 3600_000);
      const firstHandle = setTimeoutSpy.mock.results[0]?.value;
      expect(vi.getTimerCount()).toBe(1);

      setTimeZone('America/New_York');
      rescheduleDailyBackup();

      expect(clearTimeoutSpy).toHaveBeenCalledWith(firstHandle);
      expect(setTimeoutSpy).toHaveBeenCalledTimes(2);
      expect(setTimeoutSpy.mock.calls[1]?.[1]).toBe(8 * 3600_000);
      expect(clearTimeoutSpy.mock.invocationCallOrder[0]).toBeLessThan(
        setTimeoutSpy.mock.invocationCallOrder[1] ?? 0,
      );
      expect(vi.getTimerCount()).toBe(1);
    } finally {
      vi.restoreAllMocks();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});
