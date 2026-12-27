import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let tempDir: string;
let app: ReturnType<(typeof import('../../server/app.js'))['buildApp']>;
let adminId: number;
let memberId: number;
let adminCookie: string;
let memberCookie: string;
let originalAppTimezone: string | undefined;
let originalCurrency: string | undefined;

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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetracker-settings-'));
  originalAppTimezone = process.env.APP_TIMEZONE;
  originalCurrency = process.env.CURRENCY;
  delete process.env.APP_TIMEZONE;
  process.env.DATA_DIR = tempDir;
  process.env.LOG_LEVEL = 'silent';
  process.env.COOKIE_SECURE = 'false';
  process.env.CURRENCY = 'INR';

  const { runMigrations } = await import('../../server/db/migrate.js');
  const { getDb } = await import('../../server/db/client.js');
  const { entries, users } = await import('../../server/db/schema.js');
  const { hashPin } = await import('../../server/auth/pin.js');
  const { buildApp } = await import('../../server/app.js');

  runMigrations();
  const db = getDb();
  const now = Date.now();
  const adminHash = hashPin('1234');
  const memberHash = hashPin('5678');

  adminId = db
    .insert(users)
    .values({
      name: 'Settings Admin',
      label: 'Manager',
      role: 'admin',
      pinHash: adminHash,
      createdAt: now,
    })
    .returning({ id: users.id })
    .get().id;
  memberId = db
    .insert(users)
    .values({
      name: 'Settings Member',
      label: 'Staff',
      role: 'member',
      pinHash: memberHash,
      createdAt: now,
    })
    .returning({ id: users.id })
    .get().id;

  // Fixed winter instant: 14:00 UTC = 09:00 EST = 19:30 IST.
  db.insert(entries)
    .values({
      userId: memberId,
      workDate: '2026-01-15',
      startAt: Date.UTC(2026, 0, 15, 14, 0),
      endAt: Date.UTC(2026, 0, 15, 15, 0),
      source: 'manual',
      createdAt: now,
      updatedAt: now,
    })
    .run();

  app = buildApp();

  const adminLogin = await login(adminId, '1234');
  expect(adminLogin.statusCode).toBe(200);
  adminCookie = firstCookie(adminLogin.headers['set-cookie']);
  const memberLogin = await login(memberId, '5678');
  expect(memberLogin.statusCode).toBe(200);
  memberCookie = firstCookie(memberLogin.headers['set-cookie']);
});

afterAll(async () => {
  await app.close();
  const { closeDb } = await import('../../server/db/client.js');
  closeDb();
  fs.rmSync(tempDir, { recursive: true, force: true });
  delete process.env.DATA_DIR;
  delete process.env.LOG_LEVEL;
  delete process.env.COOKIE_SECURE;
  if (originalAppTimezone === undefined) delete process.env.APP_TIMEZONE;
  else process.env.APP_TIMEZONE = originalAppTimezone;
  if (originalCurrency === undefined) delete process.env.CURRENCY;
  else process.env.CURRENCY = originalCurrency;
});

describe('admin settings API', () => {
  it('requires an admin and defaults to APP_TIMEZONE with env currency', async () => {
    const unauthenticated = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: originHeaders,
    });
    expect(unauthenticated.statusCode).toBe(401);

    const asMember = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: authHeaders(memberCookie),
    });
    expect(asMember.statusCode).toBe(403);
    expect(asMember.json().error.code).toBe('FORBIDDEN');

    const asAdmin = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: authHeaders(adminCookie),
    });
    expect(asAdmin.statusCode).toBe(200);
    expect(String(asAdmin.headers['cache-control'])).toContain('no-store');
    expect(asAdmin.json()).toEqual({ timeZone: 'Asia/Kolkata', currency: 'INR' });
  });

  it('rejects non-admin PUT and invalid time zones with 400', async () => {
    const asMember = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: authHeaders(memberCookie),
      payload: { timeZone: 'America/New_York' },
    });
    expect(asMember.statusCode).toBe(403);

    for (const payload of [
      { timeZone: 'Mars/Phobos' },
      { timeZone: '+05:30' },
      { timeZone: '' },
      {},
    ]) {
      const invalid = await app.inject({
        method: 'PUT',
        url: '/api/admin/settings',
        headers: authHeaders(adminCookie),
        payload,
      });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().error.code).toBe('VALIDATION_FAILED');
    }

    const stillDefault = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: authHeaders(adminCookie),
    });
    expect(stillDefault.json().timeZone).toBe('Asia/Kolkata');
  });

  it('persists a valid update and exposes it on GET /admin/settings and /me', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: authHeaders(adminCookie),
      payload: { timeZone: 'America/New_York' },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toEqual({ timeZone: 'America/New_York', currency: 'INR' });

    const fetched = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: authHeaders(adminCookie),
    });
    expect(fetched.json()).toEqual({ timeZone: 'America/New_York', currency: 'INR' });

    const me = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: authHeaders(memberCookie),
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().timeZone).toBe('America/New_York');
    expect(me.json().currency).toBe('INR');

    const loginAgain = await login(memberId, '5678');
    expect(loginAgain.statusCode).toBe(200);
    expect(loginAgain.json().timeZone).toBe('America/New_York');
    expect(loginAgain.json().currency).toBe('INR');
  });

  it('formats export local times using the configured time zone', async () => {
    await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: authHeaders(adminCookie),
      payload: { timeZone: 'America/New_York' },
    });
    const nyExport = await app.inject({
      method: 'GET',
      url: `/api/admin/export.csv?from=2026-01-15&to=2026-01-15&userId=${memberId}`,
      headers: authHeaders(adminCookie),
    });
    expect(nyExport.statusCode).toBe(200);
    expect(nyExport.body).toContain(
      'Settings Member,Staff,2026-01-15,09:00,10:00,1.00,01:00',
    );

    await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: authHeaders(adminCookie),
      payload: { timeZone: 'Asia/Kolkata' },
    });
    const istExport = await app.inject({
      method: 'GET',
      url: `/api/admin/export.csv?from=2026-01-15&to=2026-01-15&userId=${memberId}`,
      headers: authHeaders(adminCookie),
    });
    expect(istExport.statusCode).toBe(200);
    expect(istExport.body).toContain(
      'Settings Member,Staff,2026-01-15,19:30,20:30,1.00,01:00',
    );
  });

  it('keeps stored times on unchanged entry edits after a timezone change, and recomputes on real time changes', async () => {
    const { getDb } = await import('../../server/db/client.js');
    const { entries } = await import('../../server/db/schema.js');

    await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: authHeaders(adminCookie),
      payload: { timeZone: 'Asia/Kolkata' },
    });

    // Saved under Asia/Kolkata as 00:30–08:00 IST on 2026-01-15 (workDate 2026-01-15).
    // In America/New_York those instants are 14:00–21:30 EST on 2026-01-14, so the
    // saved workDate no longer matches the local date.
    const startAt = Date.UTC(2026, 0, 14, 19, 0);
    const endAt = Date.UTC(2026, 0, 15, 2, 30);
    const now = Date.now();
    const inserted = getDb()
      .insert(entries)
      .values({
        userId: memberId,
        workDate: '2026-01-15',
        startAt,
        endAt,
        note: 'original',
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: entries.id })
      .get();

    await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: authHeaders(adminCookie),
      payload: { timeZone: 'America/New_York' },
    });

    const noteOnly = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${memberId}/entries/${inserted.id}`,
      headers: authHeaders(adminCookie),
      payload: { note: 'note only' },
    });
    expect(noteOnly.statusCode).toBe(200);
    expect(noteOnly.json().entry.note).toBe('note only');
    expect(noteOnly.json().entry.startAt).toBe(startAt);
    expect(noteOnly.json().entry.endAt).toBe(endAt);

    // Same payload the edit sheet sends when only the note changed: the supplied
    // workDate and local NY times equal the entry's current values, so no shift.
    const unchangedTimes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${memberId}/entries/${inserted.id}`,
      headers: authHeaders(adminCookie),
      payload: {
        workDate: '2026-01-15',
        startTime: '14:00',
        endTime: '21:30',
        note: 'note via sheet',
      },
    });
    expect(unchangedTimes.statusCode).toBe(200);
    expect(unchangedTimes.json().entry.startAt).toBe(startAt);
    expect(unchangedTimes.json().entry.endAt).toBe(endAt);

    // Changing the times still recomputes both instants in the active timezone.
    const changedTimes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${memberId}/entries/${inserted.id}`,
      headers: authHeaders(adminCookie),
      payload: {
        workDate: '2026-01-15',
        startTime: '18:00',
        endTime: '20:00',
        note: 'moved',
      },
    });
    expect(changedTimes.statusCode).toBe(200);
    expect(changedTimes.json().entry.startAt).toBe(Date.UTC(2026, 0, 15, 23, 0));
    expect(changedTimes.json().entry.endAt).toBe(Date.UTC(2026, 0, 16, 1, 0));
  }, 20000);

  it('falls back to APP_TIMEZONE when the stored row is invalid', async () => {
    const { getDb } = await import('../../server/db/client.js');
    const { appSettings } = await import('../../server/db/schema.js');
    const { getTimeZone, setTimeZone } = await import('../../server/services/settings.js');

    getDb()
      .insert(appSettings)
      .values({ id: 1, timeZone: 'Not/AZone', updatedAt: Date.now() })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: { timeZone: 'Not/AZone', updatedAt: Date.now() },
      })
      .run();

    expect(getTimeZone()).toBe('Asia/Kolkata');

    process.env.APP_TIMEZONE = 'Europe/London';
    expect(getTimeZone()).toBe('Europe/London');
    const settingsRes = await app.inject({
      method: 'GET',
      url: '/api/admin/settings',
      headers: authHeaders(adminCookie),
    });
    expect(settingsRes.json().timeZone).toBe('Europe/London');
    delete process.env.APP_TIMEZONE;

    expect(() => setTimeZone('Not/AZone')).toThrowError(/valid time zone/i);
    try {
      setTimeZone('Not/AZone');
    } catch (error) {
      expect((error as { code?: string }).code).toBe('VALIDATION_FAILED');
    }

    const repair = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings',
      headers: authHeaders(adminCookie),
      payload: { timeZone: 'Asia/Kolkata' },
    });
    expect(repair.statusCode).toBe(200);
    expect(repair.json().timeZone).toBe('Asia/Kolkata');
    expect(repair.json().currency).toBe('INR');
  }, 20000);

  it('reschedules the daily backup timer when the timezone is updated via PUT', async () => {
    const { msUntilNextBackup, scheduleDailyBackup } = await import(
      '../../server/services/backup.js'
    );
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const isBackupDelay = (delay: unknown): delay is number =>
      typeof delay === 'number' && delay > 60_000;
    try {
      await app.inject({
        method: 'PUT',
        url: '/api/admin/settings',
        headers: authHeaders(adminCookie),
        payload: { timeZone: 'Asia/Kolkata' },
      });
      scheduleDailyBackup(() => {});

      const firstIndex = setTimeoutSpy.mock.calls.findIndex((call) => isBackupDelay(call[1]));
      expect(firstIndex).toBeGreaterThanOrEqual(0);
      const oldHandle = setTimeoutSpy.mock.results[firstIndex]?.value;
      const oldDelay = setTimeoutSpy.mock.calls[firstIndex]?.[1] as number;
      expect(oldDelay).toBeGreaterThan(0);

      const before = msUntilNextBackup(Date.now(), 'America/New_York');
      const put = await app.inject({
        method: 'PUT',
        url: '/api/admin/settings',
        headers: authHeaders(adminCookie),
        payload: { timeZone: 'America/New_York' },
      });
      expect(put.statusCode).toBe(200);
      const after = msUntilNextBackup(Date.now(), 'America/New_York');

      expect(clearTimeoutSpy).toHaveBeenCalledWith(oldHandle);
      const rearmIndex = setTimeoutSpy.mock.calls.findIndex(
        (call, index) => index > firstIndex && isBackupDelay(call[1]),
      );
      expect(rearmIndex).toBeGreaterThan(firstIndex);
      const newDelay = setTimeoutSpy.mock.calls[rearmIndex]?.[1] as number;
      // Allow for wall-clock drift between the request and these measurements.
      expect(newDelay).toBeGreaterThanOrEqual(after - 1000);
      expect(newDelay).toBeLessThanOrEqual(before + 1000);
      expect(Math.abs(newDelay - oldDelay)).toBeGreaterThan(60 * 60 * 1000);

      for (let i = firstIndex; i < setTimeoutSpy.mock.calls.length; i++) {
        if (isBackupDelay(setTimeoutSpy.mock.calls[i]?.[1])) {
          const result = setTimeoutSpy.mock.results[i];
          if (result?.type === 'return') clearTimeout(result.value as ReturnType<typeof setTimeout>);
        }
      }
    } finally {
      setTimeoutSpy.mockRestore();
      clearTimeoutSpy.mockRestore();
    }
  }, 20000);
});
