import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let app: ReturnType<(typeof import('../../server/app.js'))['buildApp']>;
let adminId: number;
let memberId: number;
let otherMemberId: number;
let adminCookie: string;
let memberCookie: string;

const originHeaders = { origin: 'http://localhost', host: 'localhost' };
const TZ = 'Asia/Kolkata';

function firstCookie(setCookie: unknown): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (typeof raw !== 'string') throw new Error('expected a session cookie');
  return raw.split(';')[0] ?? '';
}

function authHeaders(cookie: string): Record<string, string> {
  return { ...originHeaders, cookie };
}

async function login(userId: number, pin: string) {
  return app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: originHeaders,
    payload: { userId, pin },
  });
}

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetracker-admin-entries-'));
  process.env.DATA_DIR = tempDir;
  process.env.LOG_LEVEL = 'silent';
  process.env.COOKIE_SECURE = 'false';
  process.env.CURRENCY = 'INR';
  delete process.env.APP_TIMEZONE;

  const { runMigrations } = await import('../../server/db/migrate.js');
  const { getDb } = await import('../../server/db/client.js');
  const { users } = await import('../../server/db/schema.js');
  const { hashPin } = await import('../../server/auth/pin.js');
  const { buildApp } = await import('../../server/app.js');

  runMigrations();
  const db = getDb();
  const now = Date.now();
  const insertUser = (name: string, role: 'member' | 'admin', pin: string) =>
    db
      .insert(users)
      .values({
        name,
        label: role === 'admin' ? 'Manager' : 'Staff',
        role,
        pinHash: hashPin(pin),
        failedAttempts: 0,
        lockedUntil: null,
        isActive: true,
        mustChangePin: false,
        initialPin: null,
        createdAt: now,
      })
      .returning({ id: users.id })
      .get().id;

  adminId = insertUser('Entries Admin', 'admin', '1234');
  memberId = insertUser('Entries Member', 'member', '5678');
  otherMemberId = insertUser('Entries Other', 'member', '9012');

  app = buildApp();
  await app.ready();

  const adminLogin = await login(adminId, '1234');
  expect(adminLogin.statusCode).toBe(200);
  adminCookie = firstCookie(adminLogin.headers['set-cookie']);
  const memberLogin = await login(memberId, '5678');
  expect(memberLogin.statusCode).toBe(200);
  memberCookie = firstCookie(memberLogin.headers['set-cookie']);
}, 30000);

afterAll(async () => {
  await app.close();
  const { closeDb } = await import('../../server/db/client.js');
  closeDb();
  fs.rmSync(tempDir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
  delete process.env.LOG_LEVEL;
  delete process.env.COOKIE_SECURE;
  delete process.env.CURRENCY;
});

describe('admin delete user', () => {
  it('requires admin and blocks deleting self', async () => {
    const unauth = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${memberId}`,
      headers: originHeaders,
    });
    expect(unauth.statusCode).toBe(401);

    const forbidden = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${otherMemberId}`,
      headers: authHeaders(memberCookie),
    });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().error.code).toBe('FORBIDDEN');

    const self = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${adminId}`,
      headers: authHeaders(adminCookie),
    });
    expect(self.statusCode).toBe(409);
    expect(self.json().error.code).toBe('CONFLICT');

    const missing = await app.inject({
      method: 'DELETE',
      url: '/api/admin/users/999999',
      headers: authHeaders(adminCookie),
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('NOT_FOUND');
  }, 20000);

  it('hard-deletes user with sessions, pay terms and entries, and reports entryCount', async () => {
    const { getDb } = await import('../../server/db/client.js');
    const { entries, sessions, userPayTerms, users } = await import('../../server/db/schema.js');
    const { eq } = await import('drizzle-orm');

    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: authHeaders(adminCookie),
      payload: {
        name: 'Temp Delete',
        role: 'member',
        shiftMinutes: 480,
        overtimeEnabled: false,
      },
    });
    expect(created.statusCode).toBe(201);
    const tempId = created.json().user.id as number;
    const initialPin = created.json().initialPin as string;

    const tempLogin = await login(tempId, initialPin);
    expect(tempLogin.statusCode).toBe(200);
    const tempCookie = firstCookie(tempLogin.headers['set-cookie']);

    const db = getDb();
    const now = Date.now();
    const insertEntry = (deletedAt: number | null) =>
      db
        .insert(entries)
        .values({
          userId: tempId,
          workDate: '2026-01-10',
          startAt: Date.UTC(2026, 0, 10, 4, 0),
          endAt: Date.UTC(2026, 0, 10, 5, 0),
          source: 'manual',
          deletedAt,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    insertEntry(null);
    insertEntry(null);
    insertEntry(now);

    const listed = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: authHeaders(adminCookie),
    });
    expect(listed.statusCode).toBe(200);
    const listedTemp = listed.json().users.find((u: { id: number }) => u.id === tempId);
    expect(listedTemp.entryCount).toBe(2);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${tempId}`,
      headers: authHeaders(adminCookie),
    });
    expect(deleted.statusCode).toBe(204);

    expect(db.select().from(users).where(eq(users.id, tempId)).get()).toBeUndefined();
    expect(db.select().from(sessions).where(eq(sessions.userId, tempId)).all()).toEqual([]);
    expect(db.select().from(userPayTerms).where(eq(userPayTerms.userId, tempId)).all()).toEqual([]);
    expect(db.select().from(entries).where(eq(entries.userId, tempId)).all()).toEqual([]);

    const revoked = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { cookie: tempCookie },
    });
    expect(revoked.statusCode).toBe(401);
  }, 20000);

  it('allows deleting an admin when another active admin exists and guards the last active admin', async () => {
    const { getDb } = await import('../../server/db/client.js');
    const { users } = await import('../../server/db/schema.js');
    const { eq } = await import('drizzle-orm');
    const db = getDb();

    const secondAdminId = db
      .insert(users)
      .values({
        name: 'Delete Admin',
        label: 'Deputy',
        role: 'admin',
        pinHash: 'x',
        failedAttempts: 0,
        lockedUntil: null,
        isActive: true,
        mustChangePin: false,
        initialPin: null,
        createdAt: Date.now(),
      })
      .returning({ id: users.id })
      .get().id;

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${secondAdminId}`,
      headers: authHeaders(adminCookie),
    });
    expect(deleted.statusCode).toBe(204);
    expect(db.select().from(users).where(eq(users.id, secondAdminId)).get()).toBeUndefined();

    const { deleteAdminUser } = await import('../../server/services/admin-users.js');
    const { ServiceError } = await import('../../server/services/entries.js');
    let code: string | null = null;
    try {
      // Non-admin actor targeting the sole active admin hits the last-admin guard.
      deleteAdminUser(memberId, adminId);
    } catch (err) {
      code = err instanceof ServiceError ? err.code : null;
    }
    expect(code).toBe('LAST_ADMIN');
  }, 20000);
});

describe('admin-managed entries', () => {
  it('blocks member retroactive mutations but allows clock in and out', async () => {
    const clockIn = await app.inject({
      method: 'POST',
      url: '/api/entries/clock-in',
      headers: authHeaders(memberCookie),
      payload: {},
    });
    expect(clockIn.statusCode).toBe(201);
    const entryId = clockIn.json().entry.id as number;

    const create = await app.inject({
      method: 'POST',
      url: '/api/entries',
      headers: authHeaders(memberCookie),
      payload: { workDate: '2026-12-01', startTime: '09:00', endTime: '10:00' },
    });
    expect(create.statusCode).toBe(403);
    expect(create.json().error.code).toBe('FORBIDDEN');

    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/entries/${entryId}`,
      headers: authHeaders(memberCookie),
      payload: { note: 'self edit' },
    });
    expect(patch.statusCode).toBe(403);

    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/entries/${entryId}`,
      headers: authHeaders(memberCookie),
    });
    expect(remove.statusCode).toBe(403);

    const resolve = await app.inject({
      method: 'POST',
      url: '/api/entries/resolve-open',
      headers: authHeaders(memberCookie),
      payload: { endedAt: Date.now(), clockInNow: false },
    });
    expect(resolve.statusCode).toBe(403);

    const clockOut = await app.inject({
      method: 'POST',
      url: '/api/entries/clock-out',
      headers: authHeaders(memberCookie),
      payload: {},
    });
    expect(clockOut.statusCode).toBe(200);
    expect(clockOut.json().entry.endAt).not.toBeNull();
  }, 20000);

  it('lets an admin list, create, edit, delete and close entries for another user', async () => {
    const { getWorkDateFromUtc, addDays } = await import('../../shared/time.js');
    const workDate = addDays(getWorkDateFromUtc(Date.now(), TZ), -1);

    const unauth = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/entries?from=${workDate}&to=${workDate}`,
    });
    expect(unauth.statusCode).toBe(401);

    const forbidden = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/entries?from=${workDate}&to=${workDate}`,
      headers: authHeaders(memberCookie),
    });
    expect(forbidden.statusCode).toBe(403);

    const missingUser = await app.inject({
      method: 'GET',
      url: `/api/admin/users/999999/entries?from=${workDate}&to=${workDate}`,
      headers: authHeaders(adminCookie),
    });
    expect(missingUser.statusCode).toBe(404);
    expect(missingUser.json().error.code).toBe('NOT_FOUND');

    const created = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${memberId}/entries`,
      headers: authHeaders(adminCookie),
      payload: { workDate, startTime: '09:00', endTime: '10:00', note: 'missed' },
    });
    expect(created.statusCode).toBe(201);
    const entry = created.json().entry;
    expect(entry.userId).toBe(memberId);
    expect(entry.source).toBe('manual');

    const listed = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/entries?from=${workDate}&to=${workDate}`,
      headers: authHeaders(adminCookie),
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().entries.map((e: { id: number }) => e.id)).toContain(entry.id);
    expect(listed.json().days).toEqual([{ date: workDate, totalMinutes: 60 }]);

    const edited = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${memberId}/entries/${entry.id}`,
      headers: authHeaders(adminCookie),
      payload: { workDate, startTime: '09:30', endTime: '10:30', note: 'corrected' },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json().entry.note).toBe('corrected');
    expect(edited.json().entry.modified).toBe(true);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${memberId}/entries/${entry.id}`,
      headers: authHeaders(adminCookie),
    });
    expect(removed.statusCode).toBe(204);

    const afterDelete = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/entries?from=${workDate}&to=${workDate}`,
      headers: authHeaders(adminCookie),
    });
    expect(afterDelete.json().entries.map((e: { id: number }) => e.id)).not.toContain(entry.id);

    // Ownership isolation: an entry that belongs to another user is rejected.
    const otherEntry = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${otherMemberId}/entries`,
      headers: authHeaders(adminCookie),
      payload: { workDate, startTime: '09:00', endTime: '10:00' },
    });
    expect(otherEntry.statusCode).toBe(201);
    const otherEntryId = otherEntry.json().entry.id as number;

    const mismatchPatch = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${memberId}/entries/${otherEntryId}`,
      headers: authHeaders(adminCookie),
      payload: { note: 'wrong user' },
    });
    expect([403, 404]).toContain(mismatchPatch.statusCode);

    const mismatchDelete = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${memberId}/entries/${otherEntryId}`,
      headers: authHeaders(adminCookie),
    });
    expect([403, 404]).toContain(mismatchDelete.statusCode);
  }, 20000);

  it('lets an admin close an open entry by patching its end time', async () => {
    const { utcMsToTimeString } = await import('../../shared/time.js');

    const clockIn = await app.inject({
      method: 'POST',
      url: '/api/entries/clock-in',
      headers: authHeaders(memberCookie),
      payload: {},
    });
    expect(clockIn.statusCode).toBe(201);
    const openId = clockIn.json().entry.id as number;

    const closeTime = utcMsToTimeString(Date.now() + 5 * 60_000, TZ);
    const closed = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${memberId}/entries/${openId}`,
      headers: authHeaders(adminCookie),
      payload: { endTime: closeTime },
    });
    expect(closed.statusCode).toBe(200);
    expect(closed.json().entry.endAt).not.toBeNull();
    expect(closed.json().entry.modified).toBe(true);

    const open = await app.inject({
      method: 'GET',
      url: '/api/entries/open',
      headers: authHeaders(memberCookie),
    });
    expect(open.statusCode).toBe(200);
    expect(open.json().openEntry).toBeNull();
  }, 20000);
});
