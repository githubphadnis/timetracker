import type { FastifyPluginAsync } from 'fastify/types/plugin.js';
import { and, eq, isNull } from 'drizzle-orm';
import { verifyPin, hashPin } from '../auth/pin.js';
import {
  issueSession,
  verifySession,
  revokeSession,
  revokeAllSessionsForUser,
  getSessionCookieName,
} from '../auth/session.js';
import { requireUser } from '../auth/guards.js';
import { loginSchema, changePinSchema, mePayQuerySchema } from '../../shared/schema.js';
import { getMePay } from '../services/pay.js';
import { getTimeZone } from '../services/settings.js';
import { loadEnv } from '../config.js';
import { getDb } from '../db/client.js';
import { entries, users } from '../db/schema.js';
import { getWorkDateFromUtc, durationMs } from '../../shared/time.js';

const MAX_USER_FAILURES = 5;
const LOCK_BASE_MS = 60 * 1000;
const LOCK_CAP_MS = 15 * 60 * 1000;

const MAX_IP_FAILURES = 20;
const IP_WINDOW_MS = 60 * 60 * 1000;

const GENERIC_INVALID_MESSAGE = "That PIN didn't work. Try again.";

// Per-user lockout schedule: 5th consecutive failure locks for 60s, then 120s, ...
// doubling for every further failure, capped at 15 minutes.
function lockDurationMs(failedAttempts: number): number {
  const doublings = Math.max(0, failedAttempts - MAX_USER_FAILURES);
  return Math.min(LOCK_BASE_MS * Math.pow(2, doublings), LOCK_CAP_MS);
}

interface IpFailureRecord {
  failures: number;
  windowStart: number;
}

const auth: FastifyPluginAsync = async (fastify: any) => {
  const env = loadEnv();
  const cookieName = getSessionCookieName();

  // A throwaway hash so unknown user ids take the same time as wrong PINs.
  const dummyPinHash = hashPin('0000');

  const ipFailures = new Map<string, IpFailureRecord>();

  function getIpRecord(ip: string, now: number): IpFailureRecord | null {
    const record = ipFailures.get(ip);
    if (!record) return null;
    if (now - record.windowStart >= IP_WINDOW_MS) {
      ipFailures.delete(ip);
      return null;
    }
    return record;
  }

  // Keep the map bounded without a background timer that would outlive the app.
  const MAX_TRACKED_IPS = 500;
  function sweepExpiredIps(now: number): void {
    for (const [ip, record] of ipFailures) {
      if (now - record.windowStart >= IP_WINDOW_MS) ipFailures.delete(ip);
    }
  }

  function recordIpFailure(ip: string, now: number): IpFailureRecord {
    if (ipFailures.size >= MAX_TRACKED_IPS) sweepExpiredIps(now);
    const existing = getIpRecord(ip, now);
    if (existing) {
      existing.failures += 1;
      return existing;
    }
    const fresh: IpFailureRecord = { failures: 1, windowStart: now };
    ipFailures.set(ip, fresh);
    return fresh;
  }

  function sendIpThrottled(reply: any, retryAfterMs: number) {
    reply.header('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
    return reply.status(429).send({
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many attempts from this device. Try again later.',
        details: { retryAfter: retryAfterMs },
      },
    });
  }

  function sendLockedOut(reply: any, retryAfterMs: number) {
    reply.header('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
    return reply.status(423).send({
      error: {
        code: 'LOCKED_OUT',
        message: 'Too many tries. Wait a minute.',
        details: { retryAfter: retryAfterMs },
      },
    });
  }

  function cookieOptions(request: any) {
    const isSecure =
      env.COOKIE_SECURE === 'true' || (env.COOKIE_SECURE === 'auto' && request.protocol === 'https');
    return {
      path: '/',
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: isSecure,
      maxAge: env.SESSION_DAYS * 24 * 60 * 60,
    };
  }

  fastify.post('/auth/login', async (request: any, reply: any) => {
    const ip: string = request.ip;
    const now = Date.now();
    const { userId, pin } = loginSchema.parse(request.body ?? {});

    const ipRecord = getIpRecord(ip, now);
    if (ipRecord && ipRecord.failures >= MAX_IP_FAILURES) {
      const retryAfterMs = ipRecord.windowStart + IP_WINDOW_MS - now;
      return sendIpThrottled(reply, Math.max(1000, retryAfterMs));
    }

    const d = getDb();
    const user = d.select().from(users).where(eq(users.id, userId)).get();

    // Unknown or deactivated user: burn the same CPU as a real verify, then fail generically.
    if (!user || !user.isActive) {
      verifyPin(pin, dummyPinHash);
      recordIpFailure(ip, now);
      return reply.status(401).send({
        error: { code: 'INVALID_CREDENTIALS', message: GENERIC_INVALID_MESSAGE },
      });
    }

    if (user.lockedUntil !== null && user.lockedUntil > now) {
      return sendLockedOut(reply, user.lockedUntil - now);
    }

    const pinOk = verifyPin(pin, user.pinHash);

    if (!pinOk) {
      recordIpFailure(ip, now);
      const failedAttempts = user.failedAttempts + 1;
      let lockedUntil: number | null = null;
      if (failedAttempts >= MAX_USER_FAILURES) {
        lockedUntil = now + lockDurationMs(failedAttempts);
      }
      d.update(users)
        .set({ failedAttempts, lockedUntil })
        .where(eq(users.id, user.id))
        .run();

      if (lockedUntil !== null) {
        return sendLockedOut(reply, lockedUntil - now);
      }
      return reply.status(401).send({
        error: { code: 'INVALID_CREDENTIALS', message: GENERIC_INVALID_MESSAGE },
      });
    }

    // Success: clear the per-user lockout counters.
    if (user.failedAttempts !== 0 || user.lockedUntil !== null) {
      d.update(users)
        .set({ failedAttempts: 0, lockedUntil: null })
        .where(eq(users.id, user.id))
        .run();
    }

    const { token } = issueSession(user.id, env.SESSION_DAYS);
    reply.setCookie(cookieName, token, cookieOptions(request));

    return reply.status(200).send({
      user: {
        id: user.id,
        name: user.name,
        label: user.label,
        role: user.role,
        mustChangePin: user.mustChangePin,
      },
      timeZone: getTimeZone(),
      currency: env.CURRENCY,
    });
  });

  fastify.post(
    '/auth/change-pin',
    { preHandler: requireUser as any },
    async (request: any, reply: any) => {
      const userId = request.user.userId;
      const { currentPin, newPin } = changePinSchema.parse(request.body ?? {});
      const now = Date.now();
      const d = getDb();
      const user = d.select().from(users).where(eq(users.id, userId)).get();

      if (!user || !user.isActive) {
        return reply.status(401).send({
          error: { code: 'UNAUTHORIZED', message: 'Session expired' },
        });
      }

      if (user.lockedUntil !== null && user.lockedUntil > now) {
        return sendLockedOut(reply, user.lockedUntil - now);
      }

      if (!verifyPin(currentPin, user.pinHash)) {
        const failedAttempts = user.failedAttempts + 1;
        let lockedUntil: number | null = null;
        if (failedAttempts >= MAX_USER_FAILURES) {
          lockedUntil = now + lockDurationMs(failedAttempts);
        }
        d.update(users)
          .set({ failedAttempts, lockedUntil })
          .where(eq(users.id, user.id))
          .run();

        if (lockedUntil !== null) {
          return sendLockedOut(reply, lockedUntil - now);
        }
        return reply.status(401).send({
          error: { code: 'INVALID_CREDENTIALS', message: GENERIC_INVALID_MESSAGE },
        });
      }

      // The current PIN was correct: reset lockout counters before any new-PIN validation.
      if (user.failedAttempts !== 0 || user.lockedUntil !== null) {
        d.update(users)
          .set({ failedAttempts: 0, lockedUntil: null })
          .where(eq(users.id, user.id))
          .run();
      }

      if (newPin === currentPin) {
        return reply.status(400).send({
          error: {
            code: 'VALIDATION_FAILED',
            message: 'Choose a PIN different from your current one.',
          },
        });
      }

      d.update(users)
        .set({
          pinHash: hashPin(newPin),
          failedAttempts: 0,
          lockedUntil: null,
          mustChangePin: false,
          initialPin: null,
        })
        .where(eq(users.id, user.id))
        .run();

      // Changing the PIN signs out other devices, then keeps this device signed in.
      revokeAllSessionsForUser(user.id);
      const { token } = issueSession(user.id, env.SESSION_DAYS);
      reply.setCookie(cookieName, token, cookieOptions(request));
      return reply.status(204).send();
    },
  );

  fastify.post('/auth/logout', async (request: any, reply: any) => {
    const token = request.cookies?.[cookieName];
    if (token) revokeSession(token);
    reply.clearCookie(cookieName, { path: '/' });
    return reply.status(204).send();
  });

  fastify.get(
    '/me/pay',
    { preHandler: requireUser as any },
    async (request: any, reply: any) => {
      const { month } = mePayQuerySchema.parse(request.query ?? {});
      const resolvedMonth = month ?? getWorkDateFromUtc(Date.now(), getTimeZone()).slice(0, 7);
      const body = getMePay(request.user.userId, resolvedMonth);
      reply.header('Cache-Control', 'no-store');
      return reply.status(200).send({
        month: resolvedMonth,
        currency: env.CURRENCY,
        terms: body.terms,
        summary: body.summary,
      });
    },
  );

  fastify.get('/me', async (request: any, reply: any) => {
    const token = request.cookies?.[cookieName];
    if (!token) {
      return reply.status(401).send({ error: { code: 'UNAUTHORIZED', message: 'Not signed in' } });
    }
    const session = verifySession(token);
    if (!session) {
      reply.clearCookie(cookieName, { path: '/' });
      return reply.status(401).send({ error: { code: 'UNAUTHORIZED', message: 'Session expired' } });
    }

    const d = getDb();
    const now = Date.now();
    const timeZone = getTimeZone();
    const todayDate = getWorkDateFromUtc(now, timeZone);

    const openEntry = d
      .select({ id: entries.id, workDate: entries.workDate, startAt: entries.startAt })
      .from(entries)
      .where(and(eq(entries.userId, session.userId), isNull(entries.endAt), isNull(entries.deletedAt)))
      .get();

    const todayEntries = d
      .select({
        id: entries.id,
        startAt: entries.startAt,
        endAt: entries.endAt,
        note: entries.note,
        source: entries.source,
      })
      .from(entries)
      .where(
        and(
          eq(entries.userId, session.userId),
          eq(entries.workDate, todayDate),
          isNull(entries.deletedAt),
        ),
      )
      .orderBy(entries.startAt)
      .all();

    const totalMs = todayEntries.reduce(
      (sum, e) => (e.endAt !== null ? sum + durationMs(e.startAt, e.endAt) : sum),
      0,
    );
    const totalMinutes = Math.round(totalMs / 60_000);

    return reply.status(200).send({
      user: {
        id: session.user.id,
        name: session.user.name,
        label: session.user.label,
        role: session.user.role,
        mustChangePin: session.user.mustChangePin,
      },
      timeZone,
      currency: env.CURRENCY,
      openEntry: openEntry ?? null,
      today: { entries: todayEntries, totalMinutes },
    });
  });
};

export default auth;
