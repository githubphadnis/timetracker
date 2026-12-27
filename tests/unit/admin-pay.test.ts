import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let tempDir: string;
let app: ReturnType<(typeof import('../../server/app.js'))['buildApp']>;
let adminId: number;
let memberId: number;
let pendingId: number;
let secondAdminId: number;
let resetTargetId: number;
let formerStaffId: number;
let formerNoEntriesId: number;
let adminCookie: string;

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
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timetracker-admin-pay-'));
  process.env.DATA_DIR = tempDir;
  process.env.LOG_LEVEL = 'silent';
  process.env.COOKIE_SECURE = 'false';
  process.env.CURRENCY = 'INR';

  const { runMigrations } = await import('../../server/db/migrate.js');
  const { getDb } = await import('../../server/db/client.js');
  const { users } = await import('../../server/db/schema.js');
  const { hashPin } = await import('../../server/auth/pin.js');
  const { buildApp } = await import('../../server/app.js');

  runMigrations();
  const db = getDb();
  const now = Date.now();
  const adminHash = hashPin('1234');
  const memberHash = hashPin('5678');
  const pendingHash = hashPin('2468');

  const insertUser = (values: {
    name: string;
    label: string | null;
    role: 'member' | 'admin';
    pinHash: string;
    isActive?: boolean;
    mustChangePin?: boolean;
    initialPin?: string | null;
  }) =>
    db
      .insert(users)
      .values({
        name: values.name,
        label: values.label,
        role: values.role,
        pinHash: values.pinHash,
        failedAttempts: 0,
        lockedUntil: null,
        isActive: values.isActive ?? true,
        mustChangePin: values.mustChangePin ?? false,
        initialPin: values.initialPin ?? null,
        createdAt: now,
      })
      .returning({ id: users.id })
      .get().id;

  adminId = insertUser({ name: 'Admin One', label: 'Manager', role: 'admin', pinHash: adminHash });
  memberId = insertUser({ name: 'Member One', label: 'Staff', role: 'member', pinHash: memberHash });
  pendingId = insertUser({
    name: 'Pending User',
    label: 'New',
    role: 'member',
    pinHash: pendingHash,
    mustChangePin: true,
    initialPin: '2468',
  });
  secondAdminId = insertUser({
    name: 'Second Admin',
    label: 'Deputy',
    role: 'admin',
    pinHash: memberHash,
    isActive: false,
  });
  resetTargetId = insertUser({
    name: 'Reset Target',
    label: 'Staff',
    role: 'member',
    pinHash: memberHash,
  });
  formerStaffId = insertUser({
    name: 'Former Staff',
    label: '=Ops, Team',
    role: 'member',
    pinHash: 'x',
    isActive: false,
  });
  formerNoEntriesId = insertUser({
    name: 'Former NoEntries',
    label: null,
    role: 'member',
    pinHash: 'x',
    isActive: false,
  });

  app = buildApp();
  await app.ready();

  const adminLogin = await login(adminId, '1234');
  expect(adminLogin.statusCode).toBe(200);
  expect(adminLogin.json().user.mustChangePin).toBe(false);
  adminCookie = firstCookie(adminLogin.headers['set-cookie']);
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
  delete process.env.SEED_USERS;
});

describe('forced PIN change', () => {
  it('blocks protected routes while mustChangePin, allows me and change-pin, and clears on change', async () => {
    const pendingLogin = await login(pendingId, '2468');
    expect(pendingLogin.statusCode).toBe(200);
    expect(pendingLogin.json().user.mustChangePin).toBe(true);
    const pendingCookie = firstCookie(pendingLogin.headers['set-cookie']);

    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: pendingCookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.mustChangePin).toBe(true);

    const entries = await app.inject({
      method: 'GET',
      url: '/api/entries?from=2026-12-01&to=2026-12-31',
      headers: { cookie: pendingCookie },
    });
    expect(entries.statusCode).toBe(403);
    expect(entries.json().error).toEqual({
      code: 'PIN_CHANGE_REQUIRED',
      message: 'Change your PIN first',
    });

    const mePay = await app.inject({
      method: 'GET',
      url: '/api/me/pay?month=2026-12',
      headers: { cookie: pendingCookie },
    });
    expect(mePay.statusCode).toBe(403);
    expect(mePay.json().error.code).toBe('PIN_CHANGE_REQUIRED');

    const changed = await app.inject({
      method: 'POST',
      url: '/api/auth/change-pin',
      headers: authHeaders(pendingCookie),
      payload: { currentPin: '2468', newPin: '9753' },
    });
    expect(changed.statusCode).toBe(204);
    const newCookie = firstCookie(changed.headers['set-cookie']);

    const entriesAfter = await app.inject({
      method: 'GET',
      url: '/api/entries?from=2026-12-01&to=2026-12-31',
      headers: { cookie: newCookie },
    });
    expect(entriesAfter.statusCode).toBe(200);

    const { getDb } = await import('../../server/db/client.js');
    const { users } = await import('../../server/db/schema.js');
    const { eq } = await import('drizzle-orm');
    const row = getDb().select().from(users).where(eq(users.id, pendingId)).get();
    expect(row?.mustChangePin).toBe(false);
    expect(row?.initialPin).toBeNull();

    const adminUsers = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
    });
    expect(adminUsers.statusCode).toBe(200);
    const pendingView = adminUsers.json().users.find((u: { id: number }) => u.id === pendingId);
    expect(pendingView.initialPin).toBeNull();
    expect(pendingView.mustChangePin).toBe(false);
  }, 20000);
});

describe('admin user creation', () => {
  it('creates a user with a generated initial PIN, pay terms, and forced change', async () => {
    const { getWorkDateFromUtc } = await import('../../shared/time.js');
    const today = getWorkDateFromUtc(Date.now(), 'Asia/Kolkata');

    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: authHeaders(adminCookie),
      payload: {
        name: 'Created Staff',
        label: 'Ops',
        role: 'member',
        shiftMinutes: 600,
        overtimeGraceMinutes: 30,
        overtimeEnabled: true,
        monthlySalaryMinor: 2_500_000,
        overtimeHourlyMinor: 15_000,
      },
    });
    expect(created.statusCode).toBe(201);
    expect(String(created.headers['cache-control'])).toContain('no-store');
    const body = created.json();
    expect(body.initialPin).toMatch(/^\d{4}$/);
    expect(body.user).toMatchObject({
      name: 'Created Staff',
      label: 'Ops',
      role: 'member',
      isActive: true,
      mustChangePin: true,
      initialPin: body.initialPin,
      payTerms: {
        effectiveFrom: today,
        shiftMinutes: 600,
        overtimeGraceMinutes: 30,
        overtimeEnabled: true,
        monthlySalaryMinor: 2_500_000,
        overtimeHourlyMinor: 15_000,
      },
    });
    const createdId = body.user.id;

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: authHeaders(adminCookie),
      payload: {
        name: 'Created Staff',
        shiftMinutes: 480,
        overtimeEnabled: false,
      },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe('CONFLICT');

    const badPay = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: authHeaders(adminCookie),
      payload: {
        name: 'Bad Pay',
        shiftMinutes: 480,
        overtimeEnabled: true,
        monthlySalaryMinor: null,
      },
    });
    expect(badPay.statusCode).toBe(400);
    expect(badPay.json().error.code).toBe('VALIDATION_FAILED');

    const adminUsers = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
    });
    expect(adminUsers.statusCode).toBe(200);
    expect(String(adminUsers.headers['cache-control'])).toContain('no-store');
    expect(adminUsers.json().currency).toBe('INR');
    const names = adminUsers.json().users.map((u: { name: string }) => u.name);
    expect(names).toEqual([...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    const listed = adminUsers.json().users.find((u: { id: number }) => u.id === createdId);
    expect(listed.initialPin).toBe(body.initialPin);
    expect(listed.payTerms.monthlySalaryMinor).toBe(2_500_000);

    const publicUsers = await app.inject({ method: 'GET', url: '/api/users' });
    expect(publicUsers.statusCode).toBe(200);
    const publicCreated = publicUsers.json().find((u: { id: number }) => u.id === createdId);
    expect(publicCreated).toMatchObject({ id: createdId, name: 'Created Staff', label: 'Ops' });
    expect(publicCreated).not.toHaveProperty('initialPin');
    expect(publicCreated).not.toHaveProperty('mustChangePin');
    expect(publicCreated).not.toHaveProperty('payTerms');

    const newUserLogin = await login(createdId, body.initialPin);
    expect(newUserLogin.statusCode).toBe(200);
    expect(newUserLogin.json().user.mustChangePin).toBe(true);
    const newUserCookie = firstCookie(newUserLogin.headers['set-cookie']);
    const blocked = await app.inject({
      method: 'GET',
      url: '/api/entries?from=2026-12-01&to=2026-12-31',
      headers: { cookie: newUserCookie },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('PIN_CHANGE_REQUIRED');
  }, 20000);
});

describe('admin user updates and last-admin protection', () => {
  it('protects the last active admin and self, revokes sessions on deactivation', async () => {
    const selfDemote = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${adminId}`,
      headers: authHeaders(adminCookie),
      payload: { role: 'member' },
    });
    expect(selfDemote.statusCode).toBe(409);
    expect(selfDemote.json().error.code).toBe('LAST_ADMIN');

    const selfDeactivate = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${adminId}`,
      headers: authHeaders(adminCookie),
      payload: { isActive: false },
    });
    expect(selfDeactivate.statusCode).toBe(409);
    expect(selfDeactivate.json().error.code).toBe('LAST_ADMIN');

    const reactivated = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${secondAdminId}`,
      headers: authHeaders(adminCookie),
      payload: { isActive: true },
    });
    expect(reactivated.statusCode).toBe(200);
    expect(reactivated.json().isActive).toBe(true);

    const secondLogin = await login(secondAdminId, '5678');
    expect(secondLogin.statusCode).toBe(200);
    const secondCookie = firstCookie(secondLogin.headers['set-cookie']);

    const secondSelfDemote = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${secondAdminId}`,
      headers: authHeaders(secondCookie),
      payload: { role: 'member' },
    });
    expect(secondSelfDemote.statusCode).toBe(409);
    expect(secondSelfDemote.json().error.code).toBe('CONFLICT');

    const deactivated = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${secondAdminId}`,
      headers: authHeaders(adminCookie),
      payload: { isActive: false },
    });
    expect(deactivated.statusCode).toBe(200);
    expect(deactivated.json().isActive).toBe(false);

    const revoked = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { cookie: secondCookie },
    });
    expect(revoked.statusCode).toBe(401);

    const relabeled = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${secondAdminId}`,
      headers: authHeaders(adminCookie),
      payload: { isActive: true, label: '  Deputy Lead  ' },
    });
    expect(relabeled.statusCode).toBe(200);
    expect(relabeled.json()).toMatchObject({ isActive: true, label: 'Deputy Lead', role: 'admin' });

    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/admin/users/999999',
      headers: authHeaders(adminCookie),
      payload: { label: 'Nobody' },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('NOT_FOUND');
  }, 20000);
});

describe('admin PIN reset', () => {
  it('returns a new distinct PIN, forces change, and revokes existing sessions', async () => {
    const targetLogin = await login(resetTargetId, '5678');
    expect(targetLogin.statusCode).toBe(200);
    const targetCookie = firstCookie(targetLogin.headers['set-cookie']);

    const beforeEntries = await app.inject({
      method: 'GET',
      url: '/api/entries?from=2026-12-01&to=2026-12-31',
      headers: { cookie: targetCookie },
    });
    expect(beforeEntries.statusCode).toBe(200);

    const reset = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${resetTargetId}/reset-pin`,
      headers: authHeaders(adminCookie),
      payload: {},
    });
    expect(reset.statusCode).toBe(200);
    expect(String(reset.headers['cache-control'])).toContain('no-store');
    const newPin = reset.json().initialPin;
    expect(newPin).toMatch(/^\d{4}$/);
    expect(newPin).not.toBe('5678');

    const revoked = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { cookie: targetCookie },
    });
    expect(revoked.statusCode).toBe(401);

    const oldPinLogin = await login(resetTargetId, '5678');
    expect(oldPinLogin.statusCode).toBe(401);

    const newPinLogin = await login(resetTargetId, newPin);
    expect(newPinLogin.statusCode).toBe(200);
    expect(newPinLogin.json().user.mustChangePin).toBe(true);

    const resetSelf = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${adminId}/reset-pin`,
      headers: authHeaders(adminCookie),
      payload: {},
    });
    expect(resetSelf.statusCode).toBe(409);
    expect(resetSelf.json().error.code).toBe('CONFLICT');

    const resetInactive = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${formerStaffId}/reset-pin`,
      headers: authHeaders(adminCookie),
      payload: {},
    });
    expect(resetInactive.statusCode).toBe(409);
    expect(resetInactive.json().error.code).toBe('CONFLICT');
  }, 20000);
});

describe('pay terms, admin pay summary, CSV export, and member pay view', () => {
  it('saves effective-dated terms, computes summary, exports CSV, and serves own pay', async () => {
    const termBase = {
      shiftMinutes: 480,
      overtimeGraceMinutes: 15 as const,
      overtimeEnabled: true,
      monthlySalaryMinor: 1_000_000,
      overtimeHourlyMinor: 20_000,
    };

    const putFirst = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/pay-terms`,
      headers: authHeaders(adminCookie),
      payload: { ...termBase, effectiveFrom: '2026-12-01' },
    });
    expect(putFirst.statusCode).toBe(200);
    expect(putFirst.json()).toEqual({
      effectiveFrom: '2026-12-01',
      ...termBase,
    });

    const correction = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/pay-terms`,
      headers: authHeaders(adminCookie),
      payload: { ...termBase, effectiveFrom: '2026-12-01', monthlySalaryMinor: 1_200_000 },
    });
    expect(correction.statusCode).toBe(200);
    expect(correction.json().monthlySalaryMinor).toBe(1_200_000);

    const putSecond = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/pay-terms`,
      headers: authHeaders(adminCookie),
      payload: {
        shiftMinutes: 600,
        overtimeGraceMinutes: 30,
        overtimeEnabled: true,
        monthlySalaryMinor: 1_500_000,
        overtimeHourlyMinor: 30_000,
        effectiveFrom: '2026-12-16',
      },
    });
    expect(putSecond.statusCode).toBe(200);
    expect(putSecond.json()).toEqual({
      effectiveFrom: '2026-12-16',
      shiftMinutes: 600,
      overtimeGraceMinutes: 30,
      overtimeEnabled: true,
      monthlySalaryMinor: 1_500_000,
      overtimeHourlyMinor: 30_000,
    });

    const { getDb } = await import('../../server/db/client.js');
    const { userPayTerms, entries, users } = await import('../../server/db/schema.js');
    const { eq } = await import('drizzle-orm');
    const db = getDb();
    const memberTerms = db
      .select()
      .from(userPayTerms)
      .where(eq(userPayTerms.userId, memberId))
      .all();
    expect(memberTerms).toHaveLength(2);

    const badDate = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/pay-terms`,
      headers: authHeaders(adminCookie),
      payload: { ...termBase, effectiveFrom: '2026-02-31' },
    });
    expect(badDate.statusCode).toBe(400);
    expect(badDate.json().error.code).toBe('VALIDATION_FAILED');

    const missingHourly = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${memberId}/pay-terms`,
      headers: authHeaders(adminCookie),
      payload: {
        shiftMinutes: 480,
        overtimeGraceMinutes: 15,
        overtimeEnabled: true,
        monthlySalaryMinor: null,
      },
    });
    expect(missingHourly.statusCode).toBe(400);
    expect(missingHourly.json().error.code).toBe('VALIDATION_FAILED');

    const disabledNormalizes = await app.inject({
      method: 'PUT',
      url: `/api/admin/users/${formerNoEntriesId}/pay-terms`,
      headers: authHeaders(adminCookie),
      payload: {
        shiftMinutes: 480,
        overtimeGraceMinutes: 15,
        overtimeEnabled: false,
        monthlySalaryMinor: null,
        overtimeHourlyMinor: 999,
        effectiveFrom: '2026-12-01',
      },
    });
    expect(disabledNormalizes.statusCode).toBe(200);
    expect(disabledNormalizes.json().overtimeHourlyMinor).toBeNull();

    const missingUser = await app.inject({
      method: 'PUT',
      url: '/api/admin/users/999999/pay-terms',
      headers: authHeaders(adminCookie),
      payload: { ...termBase, effectiveFrom: '2026-12-01' },
    });
    expect(missingUser.statusCode).toBe(404);

    const adminUsers = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
    });
    const memberView = adminUsers.json().users.find((u: { id: number }) => u.id === memberId);
    expect(memberView.payTerms).toEqual({
      effectiveFrom: '2026-12-16',
      shiftMinutes: 600,
      overtimeGraceMinutes: 30,
      overtimeEnabled: true,
      monthlySalaryMinor: 1_500_000,
      overtimeHourlyMinor: 30_000,
    });
    const memberTermsAfterCorrection = db
      .select()
      .from(userPayTerms)
      .where(eq(userPayTerms.userId, memberId))
      .all();
    expect(memberTermsAfterCorrection.find((t) => t.effectiveFrom === '2026-12-01')?.monthlySalaryMinor).toBe(
      1_200_000,
    );

    // Inactive former staff keeps their pay terms and appears because they have entries.
    db.insert(userPayTerms)
      .values({
        userId: formerStaffId,
        effectiveFrom: '2026-12-01',
        shiftMinutes: 480,
        overtimeGraceMinutes: 15,
        overtimeEnabled: true,
        monthlySalaryMinor: 500_000,
        overtimeHourlyMinor: 10_000,
        createdAt: Date.now(),
      })
      .run();

    const base = 1_800_000_000_000;
    const hour = 3_600_000;
    const minute = 60_000;
    const entryValues = [
      {
        userId: memberId,
        workDate: '2026-12-14',
        startAt: base,
        endAt: base + 9 * hour,
        source: 'clock' as const,
      },
      {
        userId: memberId,
        workDate: '2026-12-15',
        startAt: base + 10 * hour,
        endAt: base + 10 * hour + 4 * hour + 7 * minute + 30_000,
        source: 'manual' as const,
      },
      {
        userId: memberId,
        workDate: '2026-12-15',
        startAt: base + 20 * hour,
        endAt: base + 20 * hour + 4 * hour + 7 * minute + 30_000,
        source: 'manual' as const,
      },
      {
        userId: memberId,
        workDate: '2026-12-16',
        startAt: base + 30 * hour,
        endAt: base + 30 * hour + 11 * hour,
        source: 'clock' as const,
      },
      {
        userId: memberId,
        workDate: '2026-12-17',
        startAt: base + 40 * hour,
        endAt: null,
        source: 'clock' as const,
      },
      {
        userId: memberId,
        workDate: '2026-12-18',
        startAt: base + 50 * hour,
        endAt: base + 55 * hour,
        source: 'manual' as const,
        deletedAt: Date.now(),
      },
      {
        userId: formerStaffId,
        workDate: '2026-12-10',
        startAt: base,
        endAt: base + 9 * hour,
        source: 'clock' as const,
      },
    ].map((entry) => ({
      ...entry,
      note: null,
      idempotencyKey: null,
      modified: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      deletedAt: 'deletedAt' in entry ? entry.deletedAt : null,
    }));
    db.insert(entries).values(entryValues).run();
    expect(db.select({ id: users.id }).from(users).where(eq(users.id, memberId)).get()?.id).toBe(
      memberId,
    );

    const summary = await app.inject({
      method: 'GET',
      url: '/api/admin/pay-summary?month=2026-12',
      headers: { cookie: adminCookie },
    });
    expect(summary.statusCode).toBe(200);
    expect(summary.json().month).toBe('2026-12');
    expect(summary.json().currency).toBe('INR');
    const rows = summary.json().rows as Array<{
      userId: number;
      name: string;
      label: string | null;
      isActive: boolean;
      shiftMinutes: number | null;
      workedMinutes: number;
      overtimeMinutes: number;
      overtimePayMinor: number;
      monthlySalaryMinor: number;
      totalReferenceMinor: number;
    }>;
    expect(rows.map((r) => r.name)).toEqual(
      [...rows.map((r) => r.name)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    );
    expect(rows.find((r) => r.userId === memberId)).toEqual({
      userId: memberId,
      name: 'Member One',
      label: 'Staff',
      isActive: true,
      shiftMinutes: 600,
      workedMinutes: 1695,
      overtimeMinutes: 120,
      overtimePayMinor: 50_000,
      monthlySalaryMinor: 1_500_000,
      totalReferenceMinor: 1_550_000,
    });
    expect(rows.find((r) => r.userId === formerStaffId)).toEqual({
      userId: formerStaffId,
      name: 'Former Staff',
      label: '=Ops, Team',
      isActive: false,
      shiftMinutes: 480,
      workedMinutes: 540,
      overtimeMinutes: 60,
      overtimePayMinor: 10_000,
      monthlySalaryMinor: 500_000,
      totalReferenceMinor: 510_000,
    });
    expect(rows.some((r) => r.userId === formerNoEntriesId)).toBe(false);
    expect(rows.some((r) => r.userId === adminId)).toBe(true);

    const invalidMonth = await app.inject({
      method: 'GET',
      url: '/api/admin/pay-summary?month=2026-13',
      headers: { cookie: adminCookie },
    });
    expect(invalidMonth.statusCode).toBe(400);
    expect(invalidMonth.json().error.code).toBe('VALIDATION_FAILED');

    const missingMonth = await app.inject({
      method: 'GET',
      url: '/api/admin/pay-summary',
      headers: { cookie: adminCookie },
    });
    expect(missingMonth.statusCode).toBe(400);

    const csv = await app.inject({
      method: 'GET',
      url: '/api/admin/pay-export.csv?month=2026-12',
      headers: { cookie: adminCookie },
    });
    expect(csv.statusCode).toBe(200);
    expect(String(csv.headers['content-type'])).toContain('text/csv; charset=utf-8');
    expect(csv.headers['content-disposition']).toBe(
      'attachment; filename="pay-summary-2026-12.csv"',
    );
    const csvText = csv.body;
    expect(csvText.endsWith('\n')).toBe(true);
    const lines = csvText.trimEnd().split('\n');
    expect(lines[0]).toBe(
      'user_id,user,designation,is_active,shift_minutes,worked_minutes,overtime_minutes,overtime_pay,monthly_salary,total_reference',
    );
    const memberLine = lines.find((line) => line.startsWith(`${memberId},Member One,`));
    expect(memberLine).toBe(
      `${memberId},Member One,Staff,true,600,1695,120,500.00,15000.00,15500.00`,
    );
    const formerLine = lines.find((line) => line.startsWith(`${formerStaffId},Former Staff,`));
    expect(formerLine).toBe(
      `${formerStaffId},Former Staff,"'=Ops, Team",false,480,540,60,100.00,5000.00,5100.00`,
    );

    const memberLogin = await login(memberId, '5678');
    expect(memberLogin.statusCode).toBe(200);
    const memberCookie = firstCookie(memberLogin.headers['set-cookie']);

    const forbiddenSummary = await app.inject({
      method: 'GET',
      url: '/api/admin/pay-summary?month=2026-12',
      headers: { cookie: memberCookie },
    });
    expect(forbiddenSummary.statusCode).toBe(403);
    expect(forbiddenSummary.json().error.code).toBe('FORBIDDEN');

    const forbiddenUsers = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { cookie: memberCookie },
    });
    expect(forbiddenUsers.statusCode).toBe(403);

    const myPay = await app.inject({
      method: 'GET',
      url: '/api/me/pay?month=2026-12',
      headers: { cookie: memberCookie },
    });
    expect(myPay.statusCode).toBe(200);
    expect(myPay.json()).toEqual({
      month: '2026-12',
      currency: 'INR',
      terms: {
        effectiveFrom: '2026-12-16',
        shiftMinutes: 600,
        overtimeGraceMinutes: 30,
        overtimeEnabled: true,
        monthlySalaryMinor: 1_500_000,
        overtimeHourlyMinor: 30_000,
      },
      summary: {
        workedMinutes: 1695,
        overtimeMinutes: 120,
        overtimePayMinor: 50_000,
        monthlySalaryMinor: 1_500_000,
        totalReferenceMinor: 1_550_000,
      },
    });

    const { getWorkDateFromUtc } = await import('../../shared/time.js');
    const currentMonth = getWorkDateFromUtc(Date.now(), 'Asia/Kolkata').slice(0, 7);
    const myPayDefaultMonth = await app.inject({
      method: 'GET',
      url: '/api/me/pay',
      headers: { cookie: memberCookie },
    });
    expect(myPayDefaultMonth.statusCode).toBe(200);
    expect(myPayDefaultMonth.json().month).toBe(currentMonth);

    const adminMyPay = await app.inject({
      method: 'GET',
      url: '/api/me/pay?month=2026-12',
      headers: { cookie: adminCookie },
    });
    expect(adminMyPay.statusCode).toBe(200);
    expect(adminMyPay.json().terms).toBeNull();
    expect(adminMyPay.json().summary).toEqual({
      workedMinutes: 0,
      overtimeMinutes: 0,
      overtimePayMinor: 0,
      monthlySalaryMinor: 0,
      totalReferenceMinor: 0,
    });
  }, 30000);
});

describe('seed users role', () => {
  it('creates new SEED_USERS entries as admin while parser stays compatible', async () => {
    process.env.SEED_USERS = 'Seeded Boss:Manager:member:2468';
    try {
      const { seedUsers } = await import('../../server/db/seed.js');
      seedUsers();
      const { getDb } = await import('../../server/db/client.js');
      const { users } = await import('../../server/db/schema.js');
      const { eq } = await import('drizzle-orm');
      const row = getDb().select().from(users).where(eq(users.name, 'Seeded Boss')).get();
      expect(row?.role).toBe('admin');
      expect(row?.mustChangePin).toBe(false);
    } finally {
      delete process.env.SEED_USERS;
    }
  }, 10000);
});
