# Timetracker Project Status

## Milestone 1 Foundation: COMPLETE

### ✅ Tests: 12/12 passing
- `tests/unit/time.test.ts`: 8 tests (durationMinutes, durationHHMM, durationDecimal, computeStartAt, computeEndAt, getWeekBounds)
- `tests/unit/pin.test.ts`: 5 tests (verifies correct PIN, rejects wrong PIN, handles leading zeros, different PINs produce different hashes, rejects malformed hash)

### ✅ Typecheck: Passes with no errors
- `tsc --noEmit && tsc -p tsconfig.server.json --noEmit`

### ✅ Lint: No errors
- `eslint .` — 0 errors (only pre-existing `any` type warnings from Fastify v5 migration)

### ✅ Build: Vite production build succeeds
- 68 modules transformed
- 398.93 kB JS + 21.49 kB CSS (gzip compressed)

### ✅ Key Implementation Complete
- **Drizzle ORM schema**: `users`, `sessions`, `entries` tables
- **Fastify server**: Auth (PIN verify), routes (health, auth, entries, export), plugins (errors, security, static)
- **React SPA**: LoginScreen, TodayScreen, WeekScreen, ExportScreen components
- **Time helpers**: `useShiftReminder` hook, `computeStartAt`, `computeEndAt`, `getWeekBounds`
- **PIN hashing**: PBKDF2-HMAC-SHA256 (Node.js v22 + OpenSSL 3 compatible replacement for scrypt)
- **CSV export**: Per-user with `TOTAL` trailing row
- **Docker deployment**: container + Docker Compose, reverse-proxy/tunnel compatible
- **Configuration**: Insert-only roster via `SEED_USERS` env, India-only timezone `Asia/Kolkata`

### Project Files
- `SPEC.md` v0.4 — the binding contract
- `Dockerfile` + `docker-compose.yml` — Docker Compose deployment
- `.gitignore` — excludes `.env`, `data/`, `node_modules`
- `package.json`, `.env.example`, `.dockerignore`

### Ready For
Build agent to continue Milestone 1 implementation — verifying end-to-end user flows (login → clock in/out → My Week → Admin Export) on a fresh Docker Compose deployment.

## Framework migration (2026-12-26)

- Global OC Baseline applied: `AGENTS.md` has the global-framework section; no repo `.opencode/` copy.
- Global gate from repo root: 4/4 steps passed — `node-typecheck`, `node-lint`, `node-test`, `node-build` — exit 0 (`status: passed`, `--keep-going`, Node 22.17.1 via nvm).
- Environment notes: `better-sqlite3@11.10.0` has no prebuilt binary for Node 24 on this host (no VS Build Tools), so the active Node 24 fails `node-test` with an ABI mismatch.

## Users, shift & pay (2026-12-26)

### Shipped
- **Admin user management (`/admin/users`)**: New User form with role, shift, grace, salary and overtime terms; generated random 4-digit initial PIN shown to the admin only while the user has not chosen their own PIN (then masked as `****`); Reset PIN (new PIN, sessions revoked); Edit shift & pay with effective date; Deactivate / Reactivate. Last-active-admin and self-deactivation rules remain server-enforced with plain messages.
- **Forced first-login PIN change**: server-side `403 PIN_CHANGE_REQUIRED` on protected routes until the user chooses their own PIN, mirrored by the SPA `AuthGate` redirect to `/change-pin` (no back link); admins cannot see the PIN once set. Client-side admin guard blocks non-admins from `/admin/users`, `/admin/pay`, `/export` and `/calendar`.
- **Roster seeding**: new `SEED_USERS` entries are inserted as admin accounts; existing users are untouched (insert-only sync).
- **Shift & pay terms**: goal shift length `8h` / `10h` / `12h`, grace `15` / `30` minutes, overtime on/off with "No overtime" checkbox, monthly salary reference and overtime hourly rate stored in integer minor units, configurable `CURRENCY` (ISO 4217, default `INR`). Overtime follows **Rule A**: past shift + grace the whole excess beyond the shift counts (grace band included); at or below the threshold overtime is zero. Overtime pay is rounded once at month end; salary uses the term effective on the month's last day.
- **Employee My Pay (`/my-pay`)**: read-only month navigation, applicable terms, worked time, overtime time, overtime pay, monthly base and total reference, labelled "Reference only — not a payslip"; empty/no-terms state.
- **Admin Monthly Summary (`/admin/pay`)**: month navigation, per-employee reference cards plus total card, and CSV download (`GET /api/admin/pay-export.csv?month=YYYY-MM`, filename `pay-summary-YYYY-MM.csv`); loaded from the built server.
- **Fixes**: awaited backups with post-success rotation; clock-in overlap guard; exact-millisecond totals (no per-entry rounding drift); impossible-date rejection; `APP_TIMEZONE` fail-fast (`Asia/Kolkata` only).

### Verified
- **Gate (Node 22.17.1)**: 4/4 steps passed — typecheck, lint, test, build — exit 0 (`status: passed`, `ok: true`); 12 test files / 54 tests passing; lint 0 errors.
- **Rendered Playwright smoke** against the built server: admin login, new user with initial PIN, member forced PIN change, My Pay, admin guard, masked PIN after change, and admin monthly summary.
- **API smoke** (built server, temp `DATA_DIR`): health, users, admin login/me, create member, initial PIN visibility/hiding, `403 PIN_CHANGE_REQUIRED`, forced PIN change, member My Pay, admin reset PIN/revocation, pay summary and CSV download.
## Timezone correction (2026-12-26)
### Shipped
- **Admin-selectable IANA timezone**: new `app_settings` table (`id` 1, `time_zone`, `updated_at`; migration `0002_icy_nico_minoru.sql`) + `server/services/settings.ts` (`getTimeZone`, `getSettings`, `setTimeZone`). `APP_TIMEZONE` is now an initial default only: any valid IANA zone is accepted at boot, invalid values fail fast, and a missing/invalid stored row falls back to the env default. `CURRENCY` stays env-configured.
- **Timezone-aware shared helpers** (`shared/time.ts`): `isValidTimeZone`, DST-aware `getTimeZoneOffsetMinutes`, `wallClockToUtcMs`, and timezone-string variants of `computeStartAt`, `computeEndAt`, `getWorkDateFromUtc`, `utcMsToWorkDate`, `utcMsToTimeString`. Removed `INDIA_OFFSET_MINUTES`. Ambiguous fall-back wall times resolve to the earlier instant; nonexistent spring-forward times shift forward by the gap; `Asia/Kolkata` behavior is unchanged.
- **All server computation sites use the configured zone**: entries (clock-in/out `work_date`, manual start/end, resolve-open, edit), `/me` today and `/me/pay` default month, admin user/pay-term default effective dates, CSV export local times, and the daily 03:00 backup (`msUntilNextBackup(now, timeZone)`; scheduler re-reads the zone each cycle).
- **API**: `GET /api/admin/settings` → `{timeZone, currency}` and `PUT /api/admin/settings` (`{timeZone}` validated with `adminPutSettingsSchema`, invalid → `400 VALIDATION_FAILED`), both admin-only. `/api/me` and `/api/auth/login` now include top-level `timeZone` and `currency`.
- **Client**: `web/lib/format.ts` keeps an active timezone (default `Asia/Kolkata`, set from `/me`, updated on admin save); `AuthGate` applies it before rendering the outlet and exposes `timeZone`/`applyTimeZone` in context, with `/admin/settings` in the admin-only paths. New `/admin/settings` screen (linked from the admin Today nav): timezone `<select>` from `Intl.supportedValuesOf('timeZone')` plus the current zone (handles `Asia/Calcutta` vs `Asia/Kolkata`), text-input fallback, plain-language date/week/month/report/03:00-backup helper copy, read-only currency note, 72px Save with pending/disabled state and toast. Existing entries keep their stored `work_date` when the zone changes.
- **Docs**: README and SPEC updated (settings API/UI, timezone behavior, backup time in the configured zone, `APP_TIMEZONE` as initial default only, v1.2 §15).
### Verified
- **Gate (Node 22.17.1)**: `python ~/.config/opencode/oc-baseline/verify.py --json --keep-going` — 4/4 steps passed (`node-typecheck`, `node-lint`, `node-test`, `node-build`), exit 0, `status: passed`, `ok: true`; 13 test files / 73 tests passing; lint 0 errors (114 pre-existing warnings).
- **Tests added/updated**: `tests/unit/time.test.ts` (isValidTimeZone, DST offsets, NY spring-forward/fall-back, London DST, midnight across zones, round-trips), `tests/unit/config.test.ts`, `tests/unit/backup.test.ts` (`msUntilNextBackup` Kolkata/NY DST/next-day), `tests/unit/format.test.ts` (active timezone), `tests/unit/admin-pay.test.ts`, `tests/unit/clock-in-overlap.test.ts`, new `tests/unit/admin-settings.test.ts` (401/403 guards, invalid tz 400, persistence, `/me` + login reflect, export local times in NY vs Kolkata, invalid stored fallback + service validation, currency preserved).
- **API smoke** (built server, temp `DATA_DIR` + `SEED_USERS`): health, admin login (`timeZone=Asia/Kolkata`, `currency=INR`), unauth GET settings 401, GET default, PUT `America/New_York` persisted, `/api/me` reflects `America/New_York`, invalid `Mars/Phobos` PUT rejected 400 `VALIDATION_FAILED` and stored value unchanged — 9/9 checks passed; temp dir and server cleaned up.
- **Rendered Playwright check** (Chrome, Node 22, built server): admin login → Today Settings link → `/admin/settings` renders 419 zone options with current `Asia/Kolkata`, helper + `INR` note, Save disabled while unchanged, switching to `America/New_York` + Save shows `Timezone saved ✓`, reload keeps `America/New_York`; temp artifacts removed.

## Enhancements (2026-12-26)

- **Admin user deletion**: hard-delete users from Admin → Users (**Delete** → confirmation warning showing the entry count → **Delete permanently**); removes the user and all of their time entries. Self-delete and last-active-admin delete are server-blocked; Deactivate/Reactivate remain for keeping history.
- **Admin-only retroactive entry edits**: manual add/edit/delete and open-entry close are admin-only (`403` for members); members keep clock In/Out and read-only My Week/My Pay. New admin Entries screen (`/admin/entries`, reachable from admin Today nav and user rows) works for any user via `/api/admin/users/:userId/entries`; edited entries are marked `modified`.
- **Configure Shift & Pay**: admin Users button and sheet renamed from "Edit shift & pay".
- **Docs**: `README.md` rewritten as a complete public how-to; static docs site added under `docs/` (`index.html`, `guide.html`, `styles.css`, `favicon.svg`) with GitHub Pages workflow `.github/workflows/pages.yml`; `SPEC.md` updated (§16).
- **Verification**: Gate (Node 22.17.1): 4/4 steps passed (typecheck, lint, test, build), exit 0; 14 test files / 82 tests passing. Rendered Playwright smoke on built server: admin nav (Users, Entries, Monthly Summary, Export CSV, Staff Calendar, Settings); "Configure Shift & Pay" + Delete buttons + Entries links; admin created entry for member via /admin/entries; member forced PIN change; member /week read-only (no Add/Edit); member POST /api/entries → 403; member /admin/entries shows Admin only; admin UI delete confirmed and user removed; no page errors. Docs site mobile 390px: index.html and guide.html status 200, scrollWidth 390 clientWidth 390 (no overflow), no console errors, one h1 each.

## Absences (2026-12-27)

### Shipped
- **Admin-marked absences:** `absences` table (`userId`, `workDate`, `createdAt`; unique per user+day); admin-only APIs `GET /api/admin/users/:userId/absences?from&to` and `PUT/DELETE /api/admin/users/:userId/absences/:workDate` (requireAdmin, user must exist, real-date validation, idempotent mark/unmark, cascade on user delete, members `403`); an **Absences** section in `/admin/entries` with a per-day toggle (`Mark absent` ↔ `Absent ✓`) for the selected employee and viewed week. Independent of entries, hours and pay; members get no absence controls.
- **Docs:** `README.md` (features, roles, Admin Entries how-to, FAQ, stored data/deletion), `SPEC.md` (§1, §4 schema, §5 API, §6 R15, §7.5, §17 v1.4), `docs/guide.html` (Admin Entries Absences, overview/roles/FAQ), `docs/index.html` (feature and admin role cards).

### Verified
- **Gate (Node 22.17.1):** 4/4 steps passed (`node-typecheck`, `node-lint`, `node-test`, `node-build`), exit 0; 15 test files / 87 tests passing.
- **Rendered Playwright smoke** on the built server: admin `/admin/entries` Absences section renders 7 day toggle buttons; **Mark absent** → `Absent ✓`, tap again → back to `Mark absent`; admin `GET /api/admin/users/:userId/absences` returns `200`; no page errors.
