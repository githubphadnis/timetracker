import { buildApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { seedUsers } from './db/seed.js';
import { loadEnv } from './config.js';
import { scheduleDailyBackup } from './services/backup.js';

const env = loadEnv();

async function main() {
  // 1. Migrate schema
  runMigrations();

  // 2. Seed roster (insert-only)
  seedUsers();

  // 3. Build app and listen
  const app = buildApp();
  const host = '0.0.0.0';
  const port = env.PORT;

  await app.listen({ host, port });
  app.log.info(`timetracker listening on ${host}:${port} (DATA_DIR=${env.DATA_DIR})`);
  scheduleDailyBackup((message, error) => {
    if (error) app.log.error({ err: error }, message);
    else app.log.info(message);
  });
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
