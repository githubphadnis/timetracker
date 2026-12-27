import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { loadEnv } from '../config.js';

let db: ReturnType<typeof drizzle> | null = null;
let raw: Database.Database | null = null;

export function getDb() {
  if (db) return db;

  const env = loadEnv();
  fs.mkdirSync(env.DATA_DIR, { recursive: true });
  const dbPath = path.join(env.DATA_DIR, 'app.db');

  raw = new Database(dbPath);
  raw.pragma('journal_mode = WAL');
  raw.pragma('foreign_keys = ON');
  raw.pragma('busy_timeout = 5000');

  db = drizzle(raw);
  return db;
}

export function getRawDb(): Database.Database {
  if (!raw) getDb();
  return raw!;
}

export function closeDb(): void {
  if (raw) {
    raw.close();
    raw = null;
    db = null;
  }
}
