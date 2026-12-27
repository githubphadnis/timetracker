import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let app: ReturnType<(typeof import('../../server/app.js'))['buildApp']>;
let adminId: number;
let memberId: number;
let adminCookie: string;
let memberCookie: string;

const originHeaders = { origin: 'http://localhost', host: 'localhost' };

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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetracker-admin-absences-'));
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

  adminId = insertUser('Absence Admin', 'admin', '1234');
  memberId = insertUser('Absence Member', 'member', '5678');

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

describe('admin absences', () => {
  it('requires admin on GET, PUT and DELETE', async () => {
    const unauthGet = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/absences?from=2026-12-14&to=2026-12-20`,
      headers: originHeaders,
    });
    expect(unauthGet.statusCode).toBe(401);

    const memberGet = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/absences?from=2026-12-14&to=2026-12-20`,
      headers: authHeaders(memberCookie),
    });
    expect(memberGet.statusCode).toBe(403);
    expect(memberGet.json().error.code).toBe('FORBIDDEN');

    const memberPut = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/absences/2026-12-15`,
      headers: authHeaders(memberCookie),
    });
    expect(memberPut.statusCode).toBe(403);

    const memberDelete = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${memberId}/absences/2026-12-15`,
      headers: authHeaders(memberCookie),
    });
    expect(memberDelete.statusCode).toBe(403);

    const unauthPut = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/absences/2026-12-15`,
      headers: originHeaders,
    });
    expect(unauthPut.statusCode).toBe(401);

    const unauthDelete = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${memberId}/absences/2026-12-15`,
      headers: originHeaders,
    });
    expect(unauthDelete.statusCode).toBe(401);
  }, 20000);

  it('marks idempotently, lists a week range ordered by date, and unmarks idempotently', async () => {
    const first = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/absences/2026-12-16`,
      headers: authHeaders(adminCookie),
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().absence.workDate).toBe('2026-12-16');
    expect(typeof first.json().absence.createdAt).toBe('number');

    const again = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/absences/2026-12-16`,
      headers: authHeaders(adminCookie),
    });
    expect(again.statusCode).toBe(200);
    expect(again.json().absence.createdAt).toBe(first.json().absence.createdAt);

    const earlier = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/absences/2026-12-15`,
      headers: authHeaders(adminCookie),
    });
    expect(earlier.statusCode).toBe(200);
    const nextWeek = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/absences/2026-12-21`,
      headers: authHeaders(adminCookie),
    });
    expect(nextWeek.statusCode).toBe(200);

    const listed = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/absences?from=2026-12-14&to=2026-12-20`,
      headers: authHeaders(adminCookie),
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().absences.map((a: { workDate: string }) => a.workDate)).toEqual([
      '2026-12-15',
      '2026-12-16',
    ]);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${memberId}/absences/2026-12-16`,
      headers: authHeaders(adminCookie),
    });
    expect(removed.statusCode).toBe(204);

    const removedAgain = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${memberId}/absences/2026-12-16`,
      headers: authHeaders(adminCookie),
    });
    expect(removedAgain.statusCode).toBe(204);

    const afterRemove = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/absences?from=2026-12-14&to=2026-12-20`,
      headers: authHeaders(adminCookie),
    });
    expect(afterRemove.json().absences.map((a: { workDate: string }) => a.workDate)).toEqual([
      '2026-12-15',
    ]);
  }, 20000);

  it('rejects invalid or impossible dates and unknown users', async () => {
    const impossible = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/absences/2026-02-30`,
      headers: authHeaders(adminCookie),
    });
    expect(impossible.statusCode).toBe(400);
    expect(impossible.json().error.code).toBe('VALIDATION_FAILED');

    const malformed = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${memberId}/absences/not-a-date`,
      headers: authHeaders(adminCookie),
    });
    expect(malformed.statusCode).toBe(400);

    const badRange = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/absences?from=2026-12-20&to=2026-12-14`,
      headers: authHeaders(adminCookie),
    });
    expect(badRange.statusCode).toBe(400);

    const missingGet = await app.inject({
      method: 'GET',
      url: '/api/admin/users/999999/absences?from=2026-12-14&to=2026-12-20',
      headers: authHeaders(adminCookie),
    });
    expect(missingGet.statusCode).toBe(404);
    expect(missingGet.json().error.code).toBe('NOT_FOUND');

    const missingPut = await app.inject({
      method: 'PUT',
      url: '/api/admin/users/999999/absences/2026-12-15',
      headers: authHeaders(adminCookie),
    });
    expect(missingPut.statusCode).toBe(404);

    const missingDelete = await app.inject({
      method: 'DELETE',
      url: '/api/admin/users/999999/absences/2026-12-15',
      headers: authHeaders(adminCookie),
    });
    expect(missingDelete.statusCode).toBe(404);
  }, 20000);

  it('does not touch entries when marking or unmarking absences', async () => {
    const created = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${memberId}/entries`,
      headers: authHeaders(adminCookie),
      payload: { workDate: '2026-11-10', startTime: '09:00', endTime: '10:00' },
    });
    expect(created.statusCode).toBe(201);
    const entryId = created.json().entry.id as number;

    const marked = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/absences/2026-11-10`,
      headers: authHeaders(adminCookie),
    });
    expect(marked.statusCode).toBe(200);

    const listed = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/entries?from=2026-11-10&to=2026-11-10`,
      headers: authHeaders(adminCookie),
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().entries.map((e: { id: number }) => e.id)).toContain(entryId);

    const unmarked = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${memberId}/absences/2026-11-10`,
      headers: authHeaders(adminCookie),
    });
    expect(unmarked.statusCode).toBe(204);

    const afterUnmark = await app.inject({
      method: 'GET',
      url: `/api/admin/users/${memberId}/entries?from=2026-11-10&to=2026-11-10`,
      headers: authHeaders(adminCookie),
    });
    expect(afterUnmark.json().entries.map((e: { id: number }) => e.id)).toContain(entryId);
  }, 20000);

  it('removes absences when the user is deleted', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: authHeaders(adminCookie),
      payload: {
        name: 'Absence Temp',
        role: 'member',
        shiftMinutes: 480,
        overtimeEnabled: false,
      },
    });
    expect(created.statusCode).toBe(201);
    const tempId = created.json().user.id as number;

    const marked = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${tempId}/absences/2026-10-05`,
      headers: authHeaders(adminCookie),
    });
    expect(marked.statusCode).toBe(200);

    const { getDb } = await import('../../server/db/client.js');
    const { absences } = await import('../../server/db/schema.js');
    const { eq } = await import('drizzle-orm');
    const db = getDb();
    expect(db.select().from(absences).where(eq(absences.userId, tempId)).all()).toHaveLength(1);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${tempId}`,
      headers: authHeaders(adminCookie),
    });
    expect(deleted.statusCode).toBe(204);
    expect(db.select().from(absences).where(eq(absences.userId, tempId)).all()).toEqual([]);
  }, 20000);
});
