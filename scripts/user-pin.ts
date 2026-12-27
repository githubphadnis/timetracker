import { eq } from 'drizzle-orm';
import { loadEnv } from '../server/config.js';
import { runMigrations } from '../server/db/migrate.js';
import { closeDb, getDb } from '../server/db/client.js';
import { users } from '../server/db/schema.js';
import { hashPin } from '../server/auth/pin.js';
import { revokeAllSessionsForUser } from '../server/auth/session.js';
import { seedUserSchema } from '../shared/schema.js';
import { findUserByName, parseCliArgs, promptPin } from './lib.js';

const USAGE = 'Usage: npm run user:pin -- --user "<Name>"';

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }
  if (!args.name) {
    throw new Error(`Missing --user "<Name>"\n${USAGE}`);
  }

  loadEnv();
  runMigrations();

  const user = findUserByName(args.name);
  if (!user) {
    throw new Error(`No user named "${args.name}"`);
  }
  if (!user.isActive) {
    throw new Error(`User "${user.name}" is deactivated. Reactivate them before rotating the PIN.`);
  }

  const pin = await promptPin(`New 4-digit PIN for ${user.name}: `);
  const parsed = seedUserSchema.shape.pin.safeParse(pin);
  if (!parsed.success) {
    // Never echo the entered PIN.
    throw new Error('PIN must be exactly 4 digits. Nothing was changed.');
  }

  const pinHash = hashPin(parsed.data);
  getDb()
    .update(users)
    .set({
      pinHash,
      failedAttempts: 0,
      lockedUntil: null,
      mustChangePin: false,
      initialPin: null,
    })
    .where(eq(users.id, user.id))
    .run();
  revokeAllSessionsForUser(user.id);

  console.log(`PIN updated for ${user.name}.`);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  })
  .finally(() => {
    closeDb();
  });
