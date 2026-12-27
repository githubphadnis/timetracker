import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let userId: number;
let lockUserId: number;
let app: ReturnType<(typeof import('../../server/app.js'))['buildApp']>;

const originHeaders = { origin: 'http://localhost', host: 'localhost' };

function firstCookie(setCookie: unknown): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  if (typeof raw !== 'string') throw new Error('expected a session cookie');
  return raw.split(';')[0] ?? '';
}

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetracker-change-pin-'));
  process.env.DATA_DIR = tempDir;
  process.env.LOG_LEVEL = 'silent';
  process.env.COOKIE_SECURE = 'false';

  const { runMigrations } = await import('../../server/db/migrate.js');
  const { getDb } = await import('../../server/db/client.js');
  const { users } = await import('../../server/db/schema.js');
  const { hashPin } = await import('../../server/auth/pin.js');
  const { buildApp } = await import('../../server/app.js');

  runMigrations();
  const now = Date.now();
  const inserted = getDb()
    .insert(users)
    .values({
      name: 'Member 1',
      label: 'Staff',
      role: 'member',
      pinHash: hashPin('1234'),
      createdAt: now,
    })
    .returning({ id: users.id })
    .get();
  userId = inserted.id;
  const lockUser = getDb()
    .insert(users)
    .values({
      name: 'LockTest',
      label: 'Helper',
      role: 'member',
      pinHash: hashPin('2468'),
      createdAt: now,
    })
    .returning({ id: users.id })
    .get();
  lockUserId = lockUser.id;
  app = buildApp();
  await app.ready();
});

afterAll(async () => {
  await app.close();
  const { closeDb } = await import('../../server/db/client.js');
  closeDb();
  fs.rmSync(tempDir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
  delete process.env.LOG_LEVEL;
  delete process.env.COOKIE_SECURE;
});

describe('POST /api/auth/change-pin', () => {
  it('validates the current PIN, updates it, and rotates the session', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: originHeaders,
      payload: { userId, pin: '1234' },
    });
    expect(login.statusCode).toBe(200);
    const oldCookie = firstCookie(login.headers['set-cookie']);

    const malformed = await app.inject({
      method: 'POST',
      url: '/api/auth/change-pin',
      headers: { ...originHeaders, cookie: oldCookie },
      payload: { currentPin: '1234', newPin: '567' },
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error.code).toBe('VALIDATION_FAILED');

    const wrongCurrent = await app.inject({
      method: 'POST',
      url: '/api/auth/change-pin',
      headers: { ...originHeaders, cookie: oldCookie },
      payload: { currentPin: '9999', newPin: '5678' },
    });
    expect(wrongCurrent.statusCode).toBe(401);
    expect(wrongCurrent.json().error.code).toBe('INVALID_CREDENTIALS');

    const samePin = await app.inject({
      method: 'POST',
      url: '/api/auth/change-pin',
      headers: { ...originHeaders, cookie: oldCookie },
      payload: { currentPin: '1234', newPin: '1234' },
    });
    expect(samePin.statusCode).toBe(400);
    expect(samePin.json().error.code).toBe('VALIDATION_FAILED');

    const changed = await app.inject({
      method: 'POST',
      url: '/api/auth/change-pin',
      headers: { ...originHeaders, cookie: oldCookie },
      payload: { currentPin: '1234', newPin: '5678' },
    });
    expect(changed.statusCode).toBe(204);
    const newCookie = firstCookie(changed.headers['set-cookie']);

    const oldSession = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { cookie: oldCookie },
    });
    expect(oldSession.statusCode).toBe(401);

    const newSession = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { cookie: newCookie },
    });
    expect(newSession.statusCode).toBe(200);

    const oldPinLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: originHeaders,
      payload: { userId, pin: '1234' },
    });
    expect(oldPinLogin.statusCode).toBe(401);

    const newPinLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: originHeaders,
      payload: { userId, pin: '5678' },
    });
    expect(newPinLogin.statusCode).toBe(200);
  });

  it('uses the login lockout schedule for wrong current PINs', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: originHeaders,
      payload: { userId: lockUserId, pin: '2468' },
    });
    expect(login.statusCode).toBe(200);
    const cookie = firstCookie(login.headers['set-cookie']);

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const wrong = await app.inject({
        method: 'POST',
        url: '/api/auth/change-pin',
        headers: { ...originHeaders, cookie },
        payload: { currentPin: '0000', newPin: '1357' },
      });
      expect(wrong.statusCode).toBe(401);
      expect(wrong.json().error.code).toBe('INVALID_CREDENTIALS');
    }

    const fifth = await app.inject({
      method: 'POST',
      url: '/api/auth/change-pin',
      headers: { ...originHeaders, cookie },
      payload: { currentPin: '0000', newPin: '1357' },
    });
    expect(fifth.statusCode).toBe(423);
    expect(fifth.json().error.code).toBe('LOCKED_OUT');
    expect(fifth.json().error.details.retryAfter).toBeGreaterThan(0);

    const correctWhileLocked = await app.inject({
      method: 'POST',
      url: '/api/auth/change-pin',
      headers: { ...originHeaders, cookie },
      payload: { currentPin: '2468', newPin: '1357' },
    });
    expect(correctWhileLocked.statusCode).toBe(423);

    const stillSignedIn = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { cookie },
    });
    expect(stillSignedIn.statusCode).toBe(200);
  });
});
