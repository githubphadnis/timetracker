import { closeDb } from '../server/db/client.js';
import { runMigrations } from '../server/db/migrate.js';

try {
  runMigrations();
  console.log('Migrations applied.');
} catch (error) {
  console.error('Migration failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  closeDb();
}
