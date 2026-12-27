import { eq } from 'drizzle-orm';
import { getDb } from '../db/client.js';
import { appSettings } from '../db/schema.js';
import { loadEnv } from '../config.js';
import { isValidTimeZone } from '../../shared/time.js';
import { ServiceError } from './entries.js';

export interface AppSettings {
  timeZone: string;
  currency: string;
}

/**
 * Active IANA time zone: the persisted admin setting when present and valid,
 * otherwise the APP_TIMEZONE env default. Currency stays env-configured.
 */
export function getTimeZone(): string {
  const db = getDb();
  const row = db
    .select({ timeZone: appSettings.timeZone })
    .from(appSettings)
    .where(eq(appSettings.id, 1))
    .get();
  if (row && isValidTimeZone(row.timeZone)) return row.timeZone;
  return loadEnv().APP_TIMEZONE;
}

export function getSettings(): AppSettings {
  return { timeZone: getTimeZone(), currency: loadEnv().CURRENCY };
}

export function setTimeZone(timeZone: string): AppSettings {
  if (!isValidTimeZone(timeZone)) {
    throw new ServiceError('VALIDATION_FAILED', 'Choose a valid time zone');
  }
  const db = getDb();
  const now = Date.now();
  db.insert(appSettings)
    .values({ id: 1, timeZone, updatedAt: now })
    .onConflictDoUpdate({ target: appSettings.id, set: { timeZone, updatedAt: now } })
    .run();
  return getSettings();
}
