import { eq } from 'drizzle-orm';
import { loadEnv } from '../server/config.js';
import { runMigrations } from '../server/db/migrate.js';
import { closeDb, getDb } from '../server/db/client.js';
import { users } from '../server/db/schema.js';
import { revokeAllSessionsForUser } from '../server/auth/session.js';
import { findUserByName, parseCliArgs } from './lib.js';

const USAGE = 'Usage: npm run user:deactivate -- --name "<Name>"';

function main(): void {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }
  if (!args.name) {
    throw new Error(`Missing --name "<Name>"\n${USAGE}`);
  }

  loadEnv();
  runMigrations();

  const user = findUserByName(args.name);
  if (!user) {
    throw new Error(`No user named "${args.name}"`);
  }

  if (!user.isActive) {
    console.log(`${user.name} is already deactivated.`);
    return;
  }

  // Soft-deactivate: hidden from the login list, but entries remain and still export.
  getDb().update(users).set({ isActive: false }).where(eq(users.id, user.id)).run();
  revokeAllSessionsForUser(user.id);

  console.log(`${user.name} deactivated. Their entries remain and still export.`);
}

try {
  main();
} catch (err: unknown) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
} finally {
  closeDb();
}
