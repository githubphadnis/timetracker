import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { getDb } from './client.js';
import path from 'node:path';
import fs from 'node:fs';

export function runMigrations(): void {
  const db = getDb();
  const migrationsFolder = path.join(process.cwd(), 'drizzle');
  fs.mkdirSync(migrationsFolder, { recursive: true });
  migrate(db, { migrationsFolder });
}
