import fs from 'node:fs';
import path from 'node:path';
import { getRawDb } from '../db/client.js';
import { loadEnv } from '../config.js';
import { addDays, getWorkDateFromUtc, wallClockToUtcMs } from '../../shared/time.js';
import { getTimeZone } from './settings.js';

export async function runBackup(): Promise<{ path: string; kept: number }> {
  const env = loadEnv();
  const dataDir = env.DATA_DIR ?? './data';
  const backupDir = path.join(dataDir, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
  const backupPath = path.join(backupDir, `app-${stamp}.db`);

  const db = getRawDb();
  await db.backup(backupPath);

  // Rotate only after the backup succeeds: keep only BACKUP_KEEP most recent.
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('app-') && f.endsWith('.db'))
    .sort()
    .reverse();
  let kept = 0;
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (!file) continue;
    if (i < env.BACKUP_KEEP) {
      kept++;
    } else {
      fs.unlinkSync(path.join(backupDir, file));
    }
  }

  return { path: backupPath, kept };
}

export function restoreBackup(backupPath: string): void {
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Backup not found: ${backupPath}`);
  }
  fs.copyFileSync(backupPath, path.join(loadEnv().DATA_DIR ?? './data', 'app.db'));
}

/** Milliseconds until the next 03:00 in `timeZone` (DST-aware). */
export function msUntilNextBackup(
  now: number = Date.now(),
  timeZone: string = getTimeZone(),
): number {
  const today = getWorkDateFromUtc(now, timeZone);
  const [year, month, day] = today.split('-').map(Number);
  let target = wallClockToUtcMs(year!, month!, day!, 3, 0, timeZone);
  if (target <= now) {
    const [nextYear, nextMonth, nextDay] = addDays(today, 1).split('-').map(Number);
    target = wallClockToUtcMs(nextYear!, nextMonth!, nextDay!, 3, 0, timeZone);
  }
  return target - now;
}

let backupTimer: ReturnType<typeof setTimeout> | null = null;
let backupLogger: ((message: string, error?: unknown) => void) | null = null;

function armBackupTimer(): void {
  const log = backupLogger;
  if (!log) return;
  if (backupTimer !== null) {
    clearTimeout(backupTimer);
    backupTimer = null;
  }
  const timer = setTimeout(() => {
    backupTimer = null;
    void (async () => {
      try {
        await runBackup();
        log('Daily backup complete');
      } catch (error) {
        log('Daily backup failed', error);
      } finally {
        armBackupTimer();
      }
    })();
  }, msUntilNextBackup(Date.now(), getTimeZone()));
  timer.unref?.();
  backupTimer = timer;
}

/** Schedules the daily in-process SQLite backup job (SPEC §9). */
export function scheduleDailyBackup(
  log: (message: string, error?: unknown) => void,
): void {
  backupLogger = log;
  armBackupTimer();
}

/** Re-arms the pending backup for the next 03:00 in the current app timezone. */
export function rescheduleDailyBackup(): void {
  if (backupLogger) armBackupTimer();
}
