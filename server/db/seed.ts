import { eq } from 'drizzle-orm';
import { getDb } from './client.js';
import { users } from './schema.js';
import { loadEnv } from '../config.js';
import { hashPin } from '../auth/pin.js';
import { seedUserSchema } from '../../shared/schema.js';

type SeedUser = { name: string; label: string | null; role: 'member' | 'admin'; pin: string };

/**
 * Parse SEED_USERS (`name:label:role:pin`, comma-separated) and validate every
 * entry with the shared zod schema (R12 — PIN is a 4-character string).
 *
 * Error messages identify the entry position/name and the failing field, but
 * NEVER echo the PIN or the raw entry text.
 */
export function parseSeedUsers(raw: string | undefined): SeedUser[] {
  if (!raw || raw.trim() === '') return [];

  const entries: SeedUser[] = [];
  const seenNames = new Set<string>();
  const parts = raw.split(',');

  for (let i = 0; i < parts.length; i++) {
    const part = (parts[i] ?? '').trim();
    if (part === '') {
      throw new Error(`Invalid SEED_USERS entry #${i + 1}: empty entry (expected name:label:role:pin)`);
    }

    const fields = part.split(':').map((field) => field.trim());
    if (fields.length !== 4) {
      throw new Error(
        `Invalid SEED_USERS entry #${i + 1}: expected 4 colon-separated fields name:label:role:pin`,
      );
    }

    const [name, labelRaw, role, pin] = fields as [string, string, string, string];
    const parsed = seedUserSchema.safeParse({
      name,
      label: labelRaw === '' ? null : labelRaw,
      role,
      pin,
    });

    if (!parsed.success) {
      // Only report field paths + validation messages; never the input values.
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(entry)'}: ${issue.message}`)
        .join('; ');
      throw new Error(`Invalid SEED_USERS entry #${i + 1}${name ? ` (${name})` : ''}: ${issues}`);
    }

    if (seenNames.has(parsed.data.name)) {
      throw new Error(`Invalid SEED_USERS: duplicate user name "${parsed.data.name}"`);
    }
    seenNames.add(parsed.data.name);

    entries.push({
      name: parsed.data.name,
      label: parsed.data.label,
      role: parsed.data.role,
      pin: parsed.data.pin,
    });
  }

  return entries;
}

/**
 * Insert-only roster sync (SPEC §9): a name that is not in the database is
 * inserted as an admin (the seeded operator account runs the team); existing
 * users are never modified (a rotated PIN must not be clobbered by a stale env
 * value) and never deleted.
 */
export function seedUsers(): void {
  const env = loadEnv();
  const roster = parseSeedUsers(env.SEED_USERS);
  if (roster.length === 0) return;

  const db = getDb();
  for (const su of roster) {
    const existing = db.select({ id: users.id }).from(users).where(eq(users.name, su.name)).get();
    if (existing) continue;

    db.insert(users)
      .values({
        name: su.name,
        label: su.label,
        role: 'admin',
        pinHash: hashPin(su.pin),
        createdAt: Date.now(),
      })
      .run();
  }
}
