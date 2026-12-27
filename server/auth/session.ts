import crypto from 'node:crypto';
import { getDb } from '../db/client.js';
import { sessions, users } from '../db/schema.js';
import { eq, and } from 'drizzle-orm';
import { loadEnv } from '../config.js';

const SESSION_NAME = 'tt_session';

/** Session tokens are opaque 32-byte random values; only their SHA-256 hash is stored. */
function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function issueSession(
  userId: number,
  sessionDays: number,
): { token: string; tokenHash: string; expiresAt: number } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = Date.now();
  const expiresAt = now + sessionDays * 24 * 60 * 60 * 1000;

  const db = getDb();
  db.insert(sessions).values({ tokenHash, userId, createdAt: now, expiresAt }).run();

  return { token, tokenHash, expiresAt };
}

export function verifySession(token: string): {
  userId: number;
  user: { id: number; name: string; label: string | null; role: string; mustChangePin: boolean };
} | null {
  const tokenHash = hashToken(token);
  const now = Date.now();

  const db = getDb();
  const row = db
    .select({
      tokenHash: sessions.tokenHash,
      userId: sessions.userId,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .where(and(eq(sessions.tokenHash, tokenHash)))
    .get();

  if (!row) return null;
  if (row.expiresAt <= now) {
    // Already holding the hash here — delete by hash, never hash a second time.
    revokeSessionByHash(row.tokenHash);
    return null;
  }

  const user = db
    .select({
      id: users.id,
      name: users.name,
      label: users.label,
      role: users.role,
      isActive: users.isActive,
      mustChangePin: users.mustChangePin,
    })
    .from(users)
    .where(eq(users.id, row.userId))
    .get();

  if (!user || !user.isActive) {
    revokeSessionByHash(row.tokenHash);
    return null;
  }

  return {
    userId: user.id,
    user: {
      id: user.id,
      name: user.name,
      label: user.label,
      role: user.role,
      mustChangePin: user.mustChangePin,
    },
  };
}

/**
 * Revoke a session given the raw cookie token. The raw token is 64 hex chars
 * (32 random bytes hex-encoded), which is indistinguishable in shape from its
 * SHA-256 hash — so callers must never "guess" by length. Always pass raw tokens here.
 */
export function revokeSession(token: string): void {
  revokeSessionByHash(hashToken(token));
}

/** Internal helper for callers that already hold the stored token hash. */
function revokeSessionByHash(tokenHash: string): void {
  const db = getDb();
  db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)).run();
}

export function revokeAllSessionsForUser(userId: number): void {
  const db = getDb();
  db.delete(sessions).where(eq(sessions.userId, userId)).run();
}

export function getSessionCookieName(): string {
  return SESSION_NAME;
}

export function getSessionDays(env: ReturnType<typeof loadEnv>): number {
  return env.SESSION_DAYS;
}
