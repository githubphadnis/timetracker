# SPEC.md — Time Registration App ("Punch")

**Status:** DRAFT v0.4 — all decisions answered; ready for sign-off. No application code is written until this is signed off.
**Owner:** Principal Architect
**Target:** Small fixed team (roster grows by config), mobile-first, self-hosted (Docker → reverse proxy / tunnel).

> **v1.4 additions:** admin-only day-level absences (`absences` table; `GET/PUT/DELETE /api/admin/users/:userId/absences`, Absences toggle section in Admin Entries; independent of hours/pay; members have no controls) (§17).
> **v1.3 additions:** admin hard-delete of users (`DELETE /api/admin/users/:id`, self/last-admin guards), admin-only retroactive entry corrections via Admin Entries (`/admin/entries`, `/api/admin/users/:userId/entries`), read-only member My Week/My Pay, the "Configure Shift & Pay" label, and the static GitHub Pages site under `docs/` (§16).
> **v1.2 additions:** admin-selectable IANA timezone stored in `app_settings` (Admin → Settings), DST-aware date/time helpers, 03:00 backup in the configured timezone (§15).
> **v1.1 additions:** admin user management (create, edit shift/pay terms, reset PIN, deactivate/reactivate), forced first-login PIN change, configurable `CURRENCY`, overtime Rule A, employee My Pay view, and admin Monthly Summary + CSV (§14).
> **v0.4 changelog:** beep schedule finalised (hourly 8 h→17 h, 10 max, §6a); admin export is per-user only, no combined file (§7.4); Cloudflare Access declined — accepted risk recorded in §12 with compensating controls; roster is insert-only config, so people can be added without code (§9).
> **v0.3 changelog:** roster recorded (§12) — 3 people, not 5; roster size is configuration, not a constant. Added optional `label` column for the designation shown on login. Added the PIN-is-a-string rule (a PIN may have a leading zero).
> **v0.2 changelog:** India-only timezone (per-user tz column dropped); shift-length beep reminders added (§6a); admin export redesigned to one download button per registered user (§7.4).

---

## 1. Scope

### In scope (v1)
- A fixed roster seeded from configuration (example roster of 3 — see §12). **Roster size is data, never a constant**: no "5 users" hardcoded in the UI, grid, tests, or seed logic.
- Login by tapping your name + 4-digit PIN.
- One-tap **Clock In** / **Clock Out** with unmistakable confirmation.
- Admin-only manual entry (date, start, end, optional note), edit/delete and open-entry close for any user from Admin Entries; admin-only per-day absence markers for any user in the same screen; members clock In/Out and have read-only My Week.
- **Shift-length reminders:** a beep series every hour from 8 h to 17 h, ten beeps maximum, then silence (see §6a).
- Screens: **Today**, **My Week** (member, read-only), **My Pay** (v1.1), **Admin Users** (v1.1), **Admin Entries** (v1.3), **Admin Export (CSV)**, **Admin Staff Calendar**, **Admin Monthly Summary** (v1.1), **Admin Settings** (v1.2), plus **Login** and **Change PIN**.
- Single admin role: **one download button per registered user** for a date range. No combined file. Monthly summary export is a separate admin CSV (§14).

### Explicitly out of scope (v1)
Projects/tasks, break tracking, approvals workflows, payroll integrations, multi-tenancy, email/SMS/push, OAuth/SSO, offline action queue, i18n, Excel/PDF export, audit-log UI.

Each of these is deliberately deferred so the app stays 3 screens and stays boring in production.

---

## 2. Stack recommendation

**Chosen: Vite + React + TypeScript + Tailwind (SPA) served by a Fastify API in the same Node process, with SQLite via Drizzle.**

| Layer | Choice | Why this and not the alternative |
|---|---|---|
| Frontend | React 19 + Vite 7 + TypeScript (strict) | Fast dev loop, tiny build, no framework runtime to debug |
| Styling | Tailwind CSS 4 | Enforces consistent large-touch-target primitives, no CSS files to drift |
| Server | Fastify 5 | One process serves API **and** the built SPA; best-in-class schema validation, `trustProxy` built in, easy to unit test with `app.inject()` |
| DB | SQLite (`better-sqlite3`) + Drizzle ORM | A handful of users, a dozen entries a week. One file, one volume, trivially backed up. Synchronous driver removes async footguns |
| Validation | Zod 4 schemas in `shared/` | Single source of truth for client + server types |
| Auth | Name-select + 4-digit PIN → scrypt hash, DB-backed opaque session cookie | No passwords to reset, no OAuth, no email infrastructure |
| Tests | Vitest (unit + API integration), 1 Playwright smoke | Fast, no mocks needed — tests hit a real temp SQLite file |
| Tooling | ESLint 9 flat + typescript-eslint, Prettier, `tsc --noEmit` | Matches AGENTS.md "must pass lint, typecheck, tests" |

### Why not Next.js
Nothing here needs SSR, SEO, RSC, or image optimisation — every screen is behind auth and used by 3 people. Next.js would add: a heavier build (RAM pressure on a small VPS), `output: "standalone"` + native-module friction for `better-sqlite3`, and two competing ways to write a mutation (Server Actions vs route handlers). It buys us nothing and costs a class of Docker bugs. (The team is 3 people, not 5 — no hardcoded count anywhere.)

### Also considered and rejected
- **Remix / React Router v7** — same result, more concepts.
- **Prisma** — engine binary + codegen for a 3-table schema; Drizzle is thinner and stays SQL-first.
- **Postgres** — extra container, extra backups, extra failure mode for a handful of users.
- **PocketBase / Supabase** — external dependency, contradicts "easy self-host".
- **HTMX + server-rendered templates** — genuinely leaner; rejected only because the confirmation/toast UX and future edits are cheaper in React.
- **`node:sqlite`** — avoids a native build entirely, but is still stabilising; keep as fallback if `better-sqlite3` prebuilds ever fail in the image.

---

## 3. Architecture

```
Cloudflare Tunnel (TLS terminates at Cloudflare)
        │  X-Forwarded-Proto: https, X-Forwarded-For
        ▼
┌──────────────────────────── Docker container ────────────────────────────┐
│  node server/index.js   (0.0.0.0:$PORT, default 3000)                    │
│   ├── /api/*      Fastify routes  → services → Drizzle → SQLite          │
│   └── /*          static SPA from dist/web (client-route fallback)       │
│                                                                          │
│  /data/app.db  (WAL)   /data/backups/  ← mounted volume                  │
└──────────────────────────────────────────────────────────────────────────┘
```

Rules that follow from AGENTS.md:
- Bind `0.0.0.0`, port from `PORT`.
- `trustProxy: true`; cookie `Secure` when `X-Forwarded-Proto === https` (env `COOKIE_SECURE=auto`).
- No absolute URLs, no self-managed TLS, no `localhost` assumptions.
- SQLite lives only under `DATA_DIR` (`/data` in the container).

**Time model (the decision everything else depends on):**
Every timestamp is stored as **UTC epoch milliseconds**. Each entry also stores `work_date` as a local calendar date (`YYYY-MM-DD`) computed in the **single app timezone** at write time. The app timezone is one admin-selectable **IANA zone** (DST-aware), stored in `app_settings` and defaulting to `APP_TIMEZONE` (`Asia/Kolkata`) when unset or invalid. There is no per-user timezone column — one less thing to get wrong, and no "which zone was this shift in?" ambiguity. Result: all grouping, "my week", and CSV range filters are pure string/date comparisons — no UTC-vs-local boundary bugs. Timestamps are converted with the configured zone (and its DST rules) only when computing `work_date`/local times on write, display, export and the backup schedule; entries already saved keep their stored `work_date` if the timezone changes.

---

## 4. Database schema

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE users (
  id              INTEGER PRIMARY KEY,
  name            TEXT    NOT NULL UNIQUE,
  label           TEXT,                          -- designation, e.g. 'Manager', 'Staff'; shown on login + in CSV
  role            TEXT    NOT NULL DEFAULT 'member'
                          CHECK (role IN ('member','admin')),
  pin_hash        TEXT    NOT NULL,              -- scrypt, "salt:hash", never plaintext
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until    INTEGER,                       -- epoch ms, NULL = not locked
  is_active       INTEGER NOT NULL DEFAULT 1,
  created_at      INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash  TEXT    PRIMARY KEY,               -- sha256(random 32 bytes)
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE app_settings (
  id         INTEGER PRIMARY KEY DEFAULT 1,      -- single row (id = 1)
  time_zone  TEXT    NOT NULL,                   -- IANA zone, e.g. 'Asia/Kolkata'
  updated_at INTEGER NOT NULL                    -- epoch ms
);

CREATE TABLE entries (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_date   TEXT    NOT NULL,                  -- 'YYYY-MM-DD' in user's tz
  start_at    INTEGER NOT NULL,                  -- epoch ms UTC
  end_at      INTEGER,                           -- NULL = currently clocked in
  note        TEXT,                              -- max 500 chars
  source      TEXT    NOT NULL CHECK (source IN ('clock','manual')),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER                            -- soft delete; payroll history never vanishes
);

-- HARD INVARIANT: a user can have at most one open entry. Enforced by the DB,
-- not by UI state. Double taps, two tabs, and retries cannot break this.
CREATE UNIQUE INDEX entries_one_open_per_user
  ON entries(user_id) WHERE end_at IS NULL AND deleted_at IS NULL;

CREATE INDEX entries_user_date ON entries(user_id, work_date) WHERE deleted_at IS NULL;
CREATE INDEX entries_date      ON entries(work_date)          WHERE deleted_at IS NULL;

CREATE TABLE absences (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_date  TEXT    NOT NULL,                  -- 'YYYY-MM-DD', validated real calendar date
  created_at INTEGER NOT NULL                   -- epoch ms UTC
);

CREATE UNIQUE INDEX absences_user_date
  ON absences(user_id, work_date);              -- at most one absence per user per day
```

Notes:
- **One table for both flows.** A clock-in creates a row with `end_at = NULL`; clock-out fills it. Manual entries are complete rows with `source = 'manual'`. No second table, no reconciliation job.
- **Soft delete** costs one column and one `WHERE` clause, and makes "I never deleted that" answerable.
- **Session tokens are stored hashed**, so a leaked DB backup does not hand out live sessions.
- **Login throttling lives on `users`** (no extra table): 5 failures → 60s lock, doubling to a 15-minute cap.
- **Absences are a separate day marker**, not entry data: one row per (user, day) with `ON DELETE CASCADE`. Marking or unmarking never creates, edits or deletes entries and never changes worked hours, overtime or pay reference figures.

Migrations: Drizzle-kit generates plain SQL into `drizzle/`, applied on container boot by a migrator that runs before the server listens (idempotent, transactional).

---

## 5. API

Base: `/api`. JSON in/out. Uniform error envelope:

```json
{ "error": { "code": "ALREADY_CLOCKED_IN", "message": "You are still clocked in.", "details": { "openEntry": { } } } }
```

| Method | Path | Auth | Body / Query | Success | Errors |
|---|---|---|---|---|---|
| GET | `/health` | none | – | `200 {status,version}` | – |
| GET | `/users` | none (rate-limited) | – | `200 [{id,name,label,role}]` (no PIN data) | 429 |
| POST | `/auth/login` | none | `{userId, pin}` | `200 {user, timeZone, currency}` + `Set-Cookie` | 401 `INVALID_CREDENTIALS`, 423 `LOCKED_OUT`, 429 |
| POST | `/auth/logout` | user | – | `204` | – |
| GET | `/me` | user | – | `200 {user, timeZone, currency, openEntry, today:{entries,totalMinutes}}` | 401 |
| GET | `/admin/settings` | admin | – | `200 {timeZone, currency}` | 401, 403 |
| PUT | `/admin/settings` | admin | `{timeZone}` (valid IANA zone) | `200 {timeZone, currency}` | 400 `VALIDATION_FAILED`, 401, 403 |
| POST | `/entries/clock-in` | user | `{idempotencyKey?}` | `201 {entry}` | 409 `ALREADY_CLOCKED_IN` |
| POST | `/entries/clock-out` | user | `{idempotencyKey?}` | `200 {entry}` | 409 `NOT_CLOCKED_IN` |
| POST | `/entries/resolve-open` | admin (self) | `{endedAt, clockInNow}` | `200 {closed, entry?}` | 403, 409, 400 |
| GET | `/entries` | user | `?from=YYYY-MM-DD&to=YYYY-MM-DD` | `200 {entries, days:[{date,totalMinutes}]}` | 400 |
| POST | `/entries` | admin (self) | `{workDate,startTime,endTime,note?}` | `201 {entry}` | 400 `VALIDATION_FAILED`, 403, 409 `ENTRY_OVERLAP` |
| PATCH | `/entries/:id` | admin (self) | partial of the above | `200 {entry}` | 403, 404, 409 |
| DELETE | `/entries/:id` | admin (self) | – | `204` | 403, 404 |
| GET | `/admin/users/:userId/entries` | admin | `?from=YYYY-MM-DD&to=YYYY-MM-DD` | `200 {entries, days:[{date,totalMinutes}]}` | 400, 401, 403, 404 |
| POST | `/admin/users/:userId/entries` | admin | `{workDate,startTime,endTime,note?}` | `201 {entry}` | 400 `VALIDATION_FAILED`, 401, 403, 404, 409 `ENTRY_OVERLAP` |
| PATCH | `/admin/users/:userId/entries/:entryId` | admin | partial of the above (end time closes an open entry) | `200 {entry}` | 400, 401, 403, 404, 409 |
| DELETE | `/admin/users/:userId/entries/:entryId` | admin | – | `204` | 401, 403, 404 |
| DELETE | `/admin/users/:id` | admin | – | `204` | 401, 403, 404, 409 `CONFLICT` (self), `LAST_ADMIN` |
| GET | `/admin/users/:userId/absences` | admin | `?from=YYYY-MM-DD&to=YYYY-MM-DD` | `200 {absences:[{workDate, createdAt}]}` (ascending by date) | 400, 401, 403, 404 |
| PUT | `/admin/users/:userId/absences/:workDate` | admin | – (real calendar date in path) | `200 {absence}` (idempotent; re-marking returns the existing record) | 400, 401, 403, 404 |
| DELETE | `/admin/users/:userId/absences/:workDate` | admin | – | `204` (idempotent; unmarking an unmarked day is a no-op) | 400, 401, 403, 404 |
| GET | `/admin/export.csv` | admin | `?from=YYYY-MM-DD&to=YYYY-MM-DD&userId=<required>` | `200 text/csv` + `Content-Disposition` | 403, 400, 404 |

Cross-cutting:
- All state-changing requests require `Content-Type: application/json` and a matching `Origin` header (cheap CSRF defence alongside `SameSite=Lax`).
- Entry mutations (manual add, edit, delete, `resolve-open`) are admin-only; member requests return `403 FORBIDDEN`. Admin Entries uses the target-user `/admin/users/:userId/entries` routes.
- All absence routes require admin (`401` unauthenticated, `403` for members); unknown target user → `404`; malformed or impossible `workDate`/range dates → `400`. Deleting a user cascades to their absences.
- Cookie: `tt_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` per `COOKIE_SECURE`, 30-day absolute expiry.
- 401 clears the cookie. Every 4xx/5xx is logged with a request id, never with a PIN.

**CSV columns:** `user, designation, date, start_local, end_local, hours_decimal, hours_hhmm, note, source, flags, start_utc, end_utc, updated_at`
`hours_decimal` (e.g. `7.75`) is included so Excel `SUM()` just works. `flags` marks `open`, `long_shift`, `modified` so the admin can spot anomalies without another screen. Filenames are `hours-<name>-<from>-<to>.csv`, and every file ends with a `TOTAL` row so one file is self-contained for payroll without touching another.

---

## 6. Business rules (the part that actually decides quality)

| # | Rule |
|---|---|
| R1 | At most one open entry per user, enforced by a partial unique index. |
| R2 | Duration = `end_at − start_at`, no rounding, no break deduction. |
| R3 | **Forgot to clock out:** a clock-in while an entry is open returns `409 ALREADY_CLOCKED_IN`. Members see *"You are still clocked in. Ask an admin to close an old shift."* An admin closes the open entry with the real finish time in Admin Entries (edit the open entry and set an end time). Honest data, no fabrication. |
| R4 | Manual entry: if `endTime <= startTime` the end is treated as the **next day** (overnight shift). Duration must be 1 min – 16 h. |
| R5 | No two non-deleted entries for a user may overlap. Checked inside a `BEGIN IMMEDIATE` transaction (SQLite has no exclusion constraint). |
| R6 | No future start times (2-minute clock-skew grace). |
| R7 | `work_date` = local date of `start_at` in the configured app timezone; an overnight shift belongs to the day it started. |
| R8 | Retroactive corrections are **admin-only**: admins add, edit, delete and close open entries for any user from Admin Entries (`/admin/entries`); members only clock In/Out and view read-only My Week. Edited entries set `modified=true`; entry deletion is a soft delete + `updated_at`; hard-deleting a user removes their entries permanently. |
| R9 | Week = Monday → Sunday (single configured app timezone, default `Asia/Kolkata`; admin-selectable in Settings). |
| R10 | Only `role='admin'` sees admin areas: Users, Entries, Monthly Summary, Export CSV, Staff Calendar and Settings; the server enforces this on every admin route (members get `403`). |
| R11 | Idempotency: `idempotencyKey` (client-generated UUID) is recorded on the entry; a repeat POST returns the original result instead of a duplicate. |
| R12 | A PIN is a **4-character string** (`/^\d{4}$/`), never parsed as a number — leading zeros are significant (`0987` ≠ `987`). Enforced in `shared/schema.ts`, the seed parser and the PIN pad (which only submits on the 4th digit). |
| R13 | A user with `must_change_pin=true` must change their PIN before any other protected action; only `/api/me`, `/api/auth/change-pin` and `/api/auth/logout` are allowed (others return `403 PIN_CHANGE_REQUIRED`) until the change succeeds. |
| R14 | **Overtime Rule A:** per work day, if worked time is past shift hours + grace, overtime is the whole excess beyond shift hours (grace band included); at or below that threshold it is zero. Disabled overtime always yields zero (§14). |
| R15 | **Absences are admin-only day markers.** Admins mark/unmark one real calendar date per user (`PUT/DELETE /api/admin/users/:userId/absences/:workDate`, idempotent, unique per user+day); members get `403` and see no absence controls or data. An absence is independent of entries and pay: marking/unmarking never edits, deletes or blocks entries and never changes worked time, overtime or pay totals. Hard-deleting a user cascades to their absences. |

### 6a. Shift-length reminders (hourly beeps from 8 h, ten maximum)

A courtesy nudge so nobody forgets to clock out. It must never block clocking out, never require a permission prompt, and never depend on the network.

- **Schedule, measured from the actual clock-in time:** first beep at **8 h**, then one every hour — 8, 9, 10, 11, 12, 13, 14, 15, 16, 17 h — **10 beeps total, then silence.** A normal 8–9 hour shift is silent; only overtime gets interrupted.
- **Configuration:** `ALERT_FROM_HOUR=8`, `ALERT_EVERY_HOURS=1`, `ALERT_MAX_BEEPS=10`. Beep *n* (0-based) fires at `FROM + n × EVERY` while `n < MAX`. Changing the policy later is an env change, not a code change.
- **What happens at each beep:** **3 short tones** (Web Audio oscillator, 880 Hz, 150 ms on / 150 ms off — no audio asset to load), `navigator.vibrate([200,100,200,100,200])`, and a transient toast: *"8 hours logged — still working?"* that auto-dismisses. The two buttons and the status card are untouched; this adds no permanent UI.
- **Dedupe:** fired stages are tracked in `localStorage` per entry id (`alert:42:8`), so a page reload or clock-tick never re-beeps the same hour. On load, if the entry has *already* passed stages that were never fired on this device, it fires **once** for the most recent one (e.g. phone asleep at 8 h, opened at 11 h → one beep series, not four).
- **Timing:** one `setInterval` (30 s) compares `now − start_at` against the next unfired stage. No server timer, no push infrastructure, no background job.
- **iOS/Android audio unlock:** browsers block audio until a user gesture. The clock-in tap is that gesture — `AudioContext` is created/resumed inside the clock-in handler. If audio is somehow still locked (e.g. page reloaded, no tap since), fall back to vibration + toast.
- **Honest limitation:** a web app **cannot** beep when the browser tab is closed or the phone is locked. This is a browser platform rule, not an implementation gap. Mitigation already in the spec: the `open` flag in the CSV and the "still clocked in for 17 h" hint on the Today screen. A true background push would require a push service and is out of scope for v1.
- **Why client-side:** this is a nudge, not payroll data. Keeping it in the browser means zero schema changes, zero API calls, and it still works offline. The cost is that a second device (phone clocked in, laptop opened at 9 h) can beep again — harmless.

---

## 7. UI specification

Global: mobile-first, base font 16px+, AA contrast, min 64px touch targets (primary actions 72px), `env(safe-area-inset-bottom)` respected, no icon-only buttons, `aria-live="polite"` on status changes, `navigator.vibrate(30)` on save where supported.

### 7.1 Login
- One large button per active user, in a single column, labelled **name + designation** (`Admin · Manager`, `Member 1 · Staff`, `Member 2 · Staff`). The list comes from the database — no hardcoded count, no username field, no "forgot password".
- Tap name → numeric **PIN pad** (custom 0–9 grid, 72px keys, no OS keyboard, no clipboard). It auto-submits on the 4th digit, so a 3-digit entry is impossible and leading zeros are typed naturally.
- Wrong PIN: shake + *"That PIN didn't work. Try again."* After 5 failures: *"Too many tries. Wait a minute."*

### 7.2 Today (the only screen most users will ever see)
- Greeting: *"Hi Member 1"*.
- Status card: **"Clocked in since 9:12 AM · 2h 14m"** (ticks every 30s) or **"Not clocked in"**.
- **Exactly two full-width buttons: `In` and `Out`.** The inactive one is disabled with a short reason underneath (`Already clocked in` / `Not clocked in yet`). Nothing else on this screen.
- Save confirmation: green toast *"Clocked in at 9:12 AM ✓"* for 2.5s, optimistic status update, rollback + red toast on failure. No modal, no page reload.
- Shift reminders (§6a) are audio + vibration + a transient toast — this screen gains no new permanent elements.
- Small link row at the bottom: `My Week` · `My Pay` · `Change PIN` · `Sign out`.
- Admin accounts do not punch: Today shows the **Admin account** panel and links to **Users**, **Entries**, **Monthly Summary**, **Export CSV**, **Staff Calendar** and **Settings**, with footer `My Pay` · `Change PIN` · `Sign out`.

### 7.3 My Week (member, read-only)
- Header: `‹  Mon 15 – Sun 21 Dec  ›`, plus the week total.
- One row per entry: `9:12 AM – 5:40 PM · 8h 28m` + note preview. Rows are read-only (no Edit/Delete buttons, no Add entry button); the screen notes *"Read-only. Ask an admin to correct a missed entry."*
- Empty state: *"No hours this week yet."* Admins make corrections in **Admin → Entries**.

### 7.4 Admin Export
- From / To date inputs (default: current month) at the top.
- Then **one row per registered user**, each showing that person's entry count and hours for the range, with its own **Download** button → `hours-<name>-<from>-<to>.csv`.
- **Per-user only.** No combined file (confirmed). Each CSV ends with a `TOTAL` row, so one person's file is self-contained.
- An empty range still downloads a valid CSV: header row + a `TOTAL` of `0.00` (an empty file looks like a bug).
- Nothing else: no charts, no editing, no user management.

### 7.5 Admin Entries (v1.3)
- `/admin/entries` (admin-only; reachable from the admin Today nav and from each user row's **Entries** button, which opens `/admin/entries?userId=<id>`): user dropdown (active and inactive), Monday–Sunday week navigation, entries list and week total, **+ Add entry** (Date / Start / End / Note), **Edit** (open entries show *"This entry is open. Set an end time to close it."*), and **Delete** confirmation (*"Delete this entry? This can't be undone."*).
- Page copy: *"Retroactive changes are admin-only. Edits are marked modified."* Member `/week` is read-only.
- **Absences (v1.4):** the same screen shows an **Absences** section for the selected employee and the viewed Monday–Sunday week: seven day buttons labelled **Mark absent** when unmarked and **Absent ✓** when marked (tapping toggles mark ↔ unmark). Admin-only — hidden from and unreachable by members. It is independent of entries and pay: marking does not create/delete entries or change hours/pay totals, and days with or without entries can be marked.

---

## 8. Folder structure

```
timetracker/
├── AGENTS.md
├── SPEC.md
├── README.md                    # local dev, deploy, backup/restore runbook
├── .gitignore                   # includes .env, data/, local secret files
├── .dockerignore
├── .env.example
├── Dockerfile
├── docker-compose.yml           # local parity + reference for a Compose stack
├── package.json                 # single package, no workspace ceremony
├── tsconfig.json                # strict base + path aliases (@shared, @web, @server)
├── tsconfig.server.json
├── vite.config.ts
├── vitest.config.ts
├── eslint.config.js
├── drizzle.config.ts
├── drizzle/
│   └── 0000_init.sql
├── shared/                      # imported by BOTH client and server
│   ├── schema.ts                # zod: login, entry create/patch, export range
│   ├── types.ts                 # inferred types, API DTOs, error codes
│   └── time.ts                  # tz helpers, duration, week bounds, HH:MM parsing
├── server/
│   ├── index.ts                 # migrate → seed → listen 0.0.0.0
│   ├── app.ts                   # fastify factory (testable, no side effects)
│   ├── config.ts                # env parsing + validation (zod)
│   ├── db/
│   │   ├── client.ts            # connection, pragmas
│   │   ├── schema.ts            # drizzle table defs
│   │   ├── migrate.ts
│   │   └── seed.ts              # idempotent user seeding from SEED_USERS
│   ├── auth/
│   │   ├── pin.ts               # scrypt hash / verify / throttle
│   │   ├── session.ts           # issue, verify, revoke, cookie handling
│   │   └── guards.ts            # requireUser, requireAdmin
│   ├── routes/
│   │   ├── health.ts
│   │   ├── auth.ts
│   │   ├── entries.ts
│   │   └── export.ts
│   ├── services/
│   │   ├── entries.ts           # clock in/out, overlap, resolve-open, validation
│   │   ├── export.ts            # CSV generation
│   │   └── backup.ts            # daily sqlite .backup(), keep N
│   └── plugins/
│       ├── errors.ts            # error envelope + request id
│       ├── security.ts          # origin check, headers
│       └── static.ts            # SPA serving + history fallback
├── web/
│   ├── index.html
│   ├── main.tsx
│   ├── App.tsx                  # router: /, /week, /export, /login
│   ├── styles.css
│   ├── components/              # BigButton, Toast, Sheet, PinPad, EntryRow, WeekNav, StatusCard, Field
│   ├── screens/                 # LoginScreen, TodayScreen, WeekScreen, ExportScreen
│   ├── lib/                     # api.ts, useSession.ts, useToast.ts, format.ts
│   └── assets/
└── tests/
    ├── unit/                    # time.ts, overlap, csv, pin throttle
    ├── api/                     # fastify.inject against temp db
    └── e2e/smoke.spec.ts        # login → in → out → week → csv
```

---

## 9. Docker & deployment

**Dockerfile** (multi-stage): `node:22-bookworm-slim` builder → `npm ci && npm run build` → runtime stage with production deps only, non-root `node` user, `HEALTHCHECK` hitting `/api/health`, `CMD ["node","server/index.js"]`. Debian (not Alpine) because `better-sqlite3` prebuilds target glibc — avoids a compiler in the runtime image.

**Compose stack** (`docker-compose.yml`):
```yaml
services:
  app:
    build: .
    image: "${IMAGE:-timetracker:latest}"
    restart: unless-stopped
    ports: ["3000:3000"]
    environment:
      PORT: "3000"
      DATA_DIR: /data
      APP_TIMEZONE: Asia/Kolkata
      COOKIE_SECURE: auto
      SEED_USERS: ${SEED_USERS}      # injected from the deployment environment, never committed
    volumes:
      - timetracker-data:/data
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 30s
      timeout: 5s
      retries: 3
volumes:
  timetracker-data:
```

**Two deployment notes:**
1. `docker-compose.yml` builds locally by default; set `IMAGE` to run a prebuilt image. GitHub Actions can build and push to GHCR (`ghcr.io/<owner>/<repo>:latest`) so deployments only need to pull the image.
2. Keep secrets and credentials in the deployment environment only (`.env` or stack env), never in git or image layers. `.gitignore` and `.dockerignore` exclude `.env` and local data files.

**Backups:** an in-process job at 03:00 in the configured timezone (Admin → Settings; defaults to `APP_TIMEZONE`) runs `db.backup('/data/backups/app-YYYY-MM-DD.db')`, keeps 14, deletes older. The schedule re-reads the timezone after every backup cycle, so a changed setting takes effect without a restart. No host cron, no extra container.

**Env vars:** `PORT`, `DATA_DIR`, `APP_TIMEZONE` (valid IANA zone; initial default `Asia/Kolkata`, overridden by the stored admin setting), `COOKIE_SECURE`, `SEED_USERS`, `ALERT_FROM_HOUR` (default `8`), `ALERT_EVERY_HOURS` (default `1`), `ALERT_MAX_BEEPS` (default `10`), `LOG_LEVEL`, `BACKUP_KEEP`, `SESSION_DAYS`.

`SEED_USERS` format is `name:label:role:pin`, comma-separated, e.g. `Admin:Manager:admin:••••,Member 1:Staff:member:••••,Member 2:Staff:member:••••`. Every field is parsed as a string and validated by the same zod schema the API uses, so a malformed roster fails at boot, loudly, instead of creating a half-seeded database. PINs are scrypt-hashed immediately; plaintext is never logged or persisted.

**Roster growth ("allow for additions"):** the seed is an **insert-only roster sync** run on every boot, not a first-boot-only seed.
- A name in `SEED_USERS` that is not in the DB is inserted. So adding a 4th person is: append `Name:Label:member:••••` to the stack env, redeploy. No code change, no admin UI.
- An existing user is **never modified** (a PIN rotated with `npm run user:pin` must not be clobbered by a stale env value) and **never deleted** (typo or omission in the env cannot wipe someone's history).
- Removing a person is explicit: `npm run user:deactivate -- --name "X"` sets `is_active = 0`. Inactive users vanish from the login list but keep their entries and still export.
- A full admin screen for adding/removing people is deferred to v1.1; this keeps v1 to three screens.

**PIN rotation:** `npm run user:pin -- --user "Member 1"` prompts for a new PIN, hashes, updates. No plaintext ever persisted.

---

## 10. Testing strategy

| Level | Tool | Covers |
|---|---|---|
| Unit | Vitest | duration math, overnight detection, week bounds, DST edges, CSV escaping, PIN throttle, **alert ladder (beep at 8→17 h, silent after the 10th, missed stages collapse to one, per-stage dedupe)** |
| API | Vitest + `app.inject()` on a temp SQLite file | login/lockout, clock-in/out, double-tap 409, overlap rejection, edit/delete ownership (403), export 403 for members, per-user export (userId required), CSV byte-for-byte incl. TOTAL row, insert-only roster sync (re-boot never clobbers a rotated PIN) |
| E2E | Playwright (1 spec) | login → clock in → toast → clock out → My Week → admin CSV download |
| CI | GitHub Actions | `lint` → `typecheck` → `test` → `build` → `docker build` → push GHCR |

No mocking of the DB — a temp file is faster and catches real SQL/index behaviour (including the partial unique index).

---

## 11. Implementation plan

### Milestone 1 — Walking skeleton + auth (foundation)
Scaffold repo, strict TS, Tailwind, ESLint/Prettier, Vitest. Drizzle schema + `0000_init.sql` + migrator + insert-only roster sync (a re-boot adds new names, never overwrites a rotated PIN). Fastify factory, config validation, health route, SPA static serving, error envelope. scrypt PIN verify (4-char string, R12), session issue/verify, `requireUser`/`requireAdmin`, login throttling. Login screen (name + designation, PIN pad). Dockerfile + compose + `.dockerignore` + `.gitignore`. CI: lint/typecheck/test/build.
**Done when:** container starts behind the reverse proxy/tunnel, health check green, a user can log in and land on an empty Today screen, and all checks pass.

### Milestone 2 — Core time flow
`POST /entries/clock-in` and `/clock-out` with idempotency + the one-open-entry invariant. `/me` with open entry and today's total. Today screen with status card, the two big buttons, disabled states, toast + haptics + optimistic rollback. `resolve-open` is admin-only; Admin Entries (v1.3, §7.5) handles manual entries, edits, deletes and closing open entries for any user; member My Week is read-only. Shift-length reminders per §6a (audio unlock on the clock-in tap, 30 s ticker, per-stage dedupe, vibration fallback). Full API test suite for R1–R11.
**Done when:** the complete user journey works on a phone (clock in → beep at 8 h → clock out → fix a mistake → add a forgotten day) with zero dead ends, and every rule in §6 has a passing test.

### Milestone 3 — Export, hardening, ship
`/admin/export.csv` with date-range validation, required `userId`, local-time formatting, decimal hours, flags and the `TOTAL` row. Export screen: date range + one Download button per registered user (no combined file). Daily backup job + restore runbook. Security pass for a **public hostname with no edge auth** (see §12 accepted risk): per-user lockout, per-IP failure throttle, security headers, origin check, cookie flags verified behind the tunnel, PIN rotation and user deactivate scripts. Accessibility + empty/error/offline states, PWA manifest. README with deployment/backup instructions. Playwright smoke in CI (including the per-user CSV download), GHCR publish, first production deploy + restore drill.
**Done when:** the admin downloads each person's CSV and it opens cleanly in Excel with a correct TOTAL, a container restart loses no data, a restore from backup is proven, and CI is green end-to-end.

---

## 12. Decisions — all confirmed (2026-12-16 / 17)

| # | Decision | Status |
|---|---|---|
| 1 | Stack: Vite + React + Fastify + SQLite (not Next.js) | ✅ confirmed |
| 2 | Timezone: single app timezone, **admin-selectable IANA zone** stored in `app_settings` (defaults to `APP_TIMEZONE=Asia/Kolkata`), no per-user timezone column | ✅ confirmed (updated 2026-12-26, §15) |
| 3 | Forgotten clock-out resolved by asking *"when did you finish?"*, never auto-closing | ✅ confirmed |
| 4 | Beeps: hourly from **8 h to 17 h** measured from clock-in, **10 max**, then silence (§6a) | ✅ confirmed |
| 5 | Retroactive entry corrections are admin-only in Admin Entries; members have read-only My Week; soft delete + `modified` flag on entries | ✅ confirmed (updated v1.3, §16) |
| 6 | 4-digit PIN with lockout | ✅ confirmed |
| 7 | No offline queue — the write must reach the server | ✅ confirmed |
| 8 | No break tracking; duration = end − start | ✅ confirmed |
| 9 | Admin export: date range + **one Download button per registered user**. No combined file (§7.4) | ✅ confirmed |
| 10 | **Cloudflare Access declined** → risk accepted below | ⚠️ accepted |
| 11 | Roster grows by config — insert-only seed sync creates admin accounts; further users are managed in Admin → Users (including deactivate, reactivate and permanent delete, v1.3, §14/§16) | ✅ confirmed |

**No open questions remain.** Ready to sign off and hand to Build.

### Accepted risk — public hostname, 4-digit PIN, no edge auth

With Cloudflare Access declined, the login endpoint is reachable by anyone who finds the hostname. Documented rather than argued, with compensating controls inside the app:

- Per-user lockout: 5 failures → 60 s, doubling per further failure, capped at 15 min. A distributed attacker still gets only a handful of guesses per window per user.
- Per-IP failure throttle: 20 failed logins/hour/IP → `429`, so one source cannot hammer all names.
- One generic error for wrong name or wrong PIN; constant-time hash comparison; no user enumeration beyond the public name list (which the login screen needs anyway).
- scrypt PIN hashes, hashed session tokens, `HttpOnly` + `SameSite=Lax` + `Secure` cookies, `Origin` check on every mutation.
- `npm run user:pin` for rotation and `user:deactivate` for removal, no redeploy needed.

**Residual risk is dominated by PIN choice, not by the code.** `1234` and `0987` are on every guess-list. Recommendation: rotate any example PIN before go-live, and avoid repeated digits, sequences and years for everyone. If the hostname ever leaks, the fix is still 15 minutes of adding edge access control — the app needs no change.

### Roster (recorded 2026-12-16)

| Name | Designation (`label`) | Role | PIN |
|---|---|---|---|
| Admin | Manager | `admin` | supplied out-of-band |
| Member 1 | Staff | `member` | supplied out-of-band |
| Member 2 | Staff | `member` | supplied out-of-band |

PINs are deliberately **not** written into this spec, the repo, or the plan file. They live only as `SEED_USERS` in the deployment environment (or are set later with `npm run user:pin`). Two standing notes:

1. **A member's PIN may start with a `0`.** Handled by R12 — stored and validated as a 4-character string, never as a number, and the PIN pad only submits on the 4th digit.
2. **Roster size is 3 for now.** Adding a 4th person is one line appended to `SEED_USERS` plus a redeploy; existing users and PINs are untouched by the sync (§9).

---

## 13. Risks

| Risk | Mitigation |
|---|---|
| Users forget to clock out | Hourly beeps from 8 h to 17 h, 10 max (§6a) + `resolve-open` flow + `open` flag in CSV + a "still clocked in for 17 h" hint on Today |
| Beeps cannot fire when the tab is closed or the phone is locked | Platform limit, documented in §6a; the `open` flag and Today hint still surface the problem; push is a separate milestone if wanted |
| Public hostname, 4-digit PIN, no edge auth | Accepted risk (§12): per-user lockout, per-IP throttle, generic errors, origin check. Strongest lever is PIN choice — rotate any example/default PIN before go-live |
| Adding a person requires editing stack env + redeploy | Admin → Users adds users in-app (§14); insert-only seed sync still works for initial admin accounts |
| Users forget to clock in at all | Admin can add a manual entry for any user in Admin Entries; CSV `modified` flag reveals retro-fixes |
| SQLite lock contention | 3 users, WAL, `busy_timeout`, single-process writes — not a real risk at this scale |
| Volume misconfiguration loses data | Health check fails if `/data` is unwritable; README pins the volume path |
| Secrets or credentials leaking into git/image | Keep them in the deployment environment only; `.gitignore` + `.dockerignore` exclude `.env` and local data |
| Cloudflare Tunnel + cookie flags mismatch | `COOKIE_SECURE=auto` reads `X-Forwarded-Proto`; verified in Milestone 3 |

---

## 14. v1.1 additions — Users, forced PIN change, shift/pay terms, Monthly Summary

These extend the v1 contract without changing the core clock-in/out flow.

### Data and config
- `users` gains `must_change_pin` (boolean, default false) and `initial_pin` (nullable text, cleared as soon as the user chooses their own PIN). Admin-created and PIN-reset users have `must_change_pin=true` and a generated 4-digit initial PIN. Seed (`SEED_USERS`) accounts are inserted as admins and are not forced through the first-login change.
- `user_pay_terms` is keyed by `(user_id, effective_from)` and stores `shift_minutes` (480/600/720), `overtime_grace_minutes` (15/30), `overtime_enabled`, nullable `monthly_salary_minor`, and nullable `overtime_hourly_minor`. Terms are effective-dated; the latest row for a date governs that date.
- Money is stored and computed as integer minor units. `CURRENCY` is a valid ISO 4217 code (default `INR`) and amounts are displayed with 2 decimals and the currency code. Overtime hourly rate is required when overtime is enabled.
- **Overtime Rule A (R14):** per work day, `excess = max(0, worked − shift)`; if `excess <= grace` overtime is 0, otherwise overtime is the whole `excess` (including the grace band). Overtime pay uses the term effective on each work date and rounds once at month end; worked/overtime minutes are rounded once from exact milliseconds; monthly salary uses the term effective on the last day of the month. `total_reference = monthly_salary + overtime_pay`.

### Forced first-login PIN change
- Login and `/api/me` include `user.mustChangePin`. While true, every protected endpoint except `/api/me`, `/api/auth/change-pin` and `/api/auth/logout` returns `403 PIN_CHANGE_REQUIRED`.
- The SPA redirects to `/change-pin` in forced mode (no back link) on login and on any protected route/API response; the user enters the initial/current PIN, then a new PIN and confirmation. On success `must_change_pin` is cleared, `initial_pin` is nulled, other sessions are revoked and this device stays signed in; the user lands on Today.
- Admins see the initial PIN on `/admin/users` only while `mustChangePin` is true and `initialPin` exists, with the label "PIN not set yet — share this with them"; otherwise the PIN shows as `****`. PINs are never exposed to non-admin users.

### Admin endpoints and screens
- `GET /api/admin/users` → `{currency, users:[{id,name,label,role,isActive,mustChangePin,initialPin,payTerms,entryCount}]}` (v1.3 adds `entryCount`); `POST /api/admin/users` creates a user + initial terms and returns `{user, initialPin}`; `PATCH /api/admin/users/:id` updates `label`/`role`/`isActive`; `DELETE /api/admin/users/:id` hard-deletes the user (v1.3, §16); `POST /api/admin/users/:id/reset-pin` returns `{initialPin}` and revokes sessions; `PUT /api/admin/users/:id/pay-terms` upserts terms (optional `effectiveFrom`, default today).
- Last active admin cannot be removed/demoted/deactivated/deleted, and an admin cannot demote, deactivate or delete their own account; errors are `LAST_ADMIN` / `CONFLICT` with plain messages.
- `/admin/users` (admin only): list users with name/label/role/active state, entry count and PIN status; "New User" sheet (name, label, role, shift hours, grace, optional base salary, overtime hourly rate or "No overtime"); one-time **Share this PIN** card after create/reset; per-user **Configure Shift & Pay** (effective date), **Entries**, **Reset PIN**, **Deactivate**/**Reactivate** and **Delete** with confirmation for destructive actions.

### My Pay and Monthly Summary
- `GET /api/me/pay?month=YYYY-MM` → `{month, currency, terms, summary:{workedMinutes,overtimeMinutes,overtimePayMinor,monthlySalaryMinor,totalReferenceMinor}}` for the signed-in user. `/my-pay` shows month navigation, read-only terms (shift hours, grace, overtime on/"No overtime", overtime rate, monthly salary reference), the month summary, an empty/no-terms message, and the note "Reference only — not a payslip". Employees cannot edit.
- `GET /api/admin/pay-summary?month=YYYY-MM` → `{month, currency, rows:[{userId,name,label,isActive,shiftMinutes,workedMinutes,overtimeMinutes,overtimePayMinor,monthlySalaryMinor,totalReferenceMinor}]}` including active users and inactive users with entries in the month. `/admin/pay` shows month navigation, per-employee cards plus a total card, and a Download CSV button.
- `GET /api/admin/pay-export.csv?month=YYYY-MM` returns `text/csv` with header `user_id,user,designation,is_active,shift_minutes,worked_minutes,overtime_minutes,overtime_pay,monthly_salary,total_reference` and filename `pay-summary-YYYY-MM.csv`. Pay screens are reference-only and labelled as not a payslip.

---

## 15. v1.2 additions — Admin-selectable timezone (2026-12-26)

- `app_settings` is a single-row table (`id` = 1) with `time_zone` (IANA name) and `updated_at`. `APP_TIMEZONE` is an initial default only: it must be a valid IANA zone (e.g. `Asia/Kolkata`, `America/New_York`), any valid zone is accepted, and an invalid env value fails fast at boot. A missing, invalid, or unreadable stored value falls back to `APP_TIMEZONE`.
- `GET /api/admin/settings` → `{timeZone, currency}`; `PUT /api/admin/settings` with `{timeZone}` validates the IANA name (invalid → `400 VALIDATION_FAILED`), upserts row 1 and returns `{timeZone, currency}`. Both require an admin (`401`/`403`). `currency` remains server-configured via `CURRENCY`.
- `/me` and `/auth/login` include top-level `timeZone` and `currency` so signed-in clients display times and dates in the active zone. `/admin/settings` (admin only, also in the admin Today nav) offers a timezone `<select>` (all supported IANA zones plus the current value; text input fallback when the runtime has no zone list), shows currency read-only, and explains that the zone controls dates, week/month boundaries, reports and the 03:00 daily backup. Saving applies the zone immediately in the browser and via `/me` on other devices.
- Timezone math lives in `shared/time.ts` and works in Node and the browser: `isValidTimeZone`, DST-aware `getTimeZoneOffsetMinutes`, `wallClockToUtcMs`, and timezone-string variants of `computeStartAt`, `computeEndAt`, `getWorkDateFromUtc`, `utcMsToWorkDate`, `utcMsToTimeString`. An ambiguous fall-back wall time resolves to the earlier instant; a nonexistent spring-forward wall time shifts forward by the gap. `Asia/Kolkata` (UTC+5:30, no DST) behaves exactly as before.
- Every server computation site uses the configured zone (clock-in/out and manual entry `work_date`, manual start/end resolution, editing/resolving entries, admin user/pay-term default effective dates, `/me` today and default pay month, CSV export local times, and the daily 03:00 backup schedule in that zone).
- Changing the zone never rewrites history: entries keep their stored `work_date`; new entries, boundaries, reports and the backup schedule use the new zone from then on. The backup scheduler re-reads the zone each cycle.

---

## 16. v1.3 additions — user deletion, admin-only corrections, docs site (2026-12-26)

- **Delete user (hard delete):** `DELETE /api/admin/users/:id` (admin-only) deletes the user row in one immediate transaction; foreign-key cascades remove their sessions, pay terms and time entries permanently. Self-deletion returns `409 CONFLICT` (*"You cannot delete your own account"*); deleting the last active admin returns `409 LAST_ADMIN` (*"At least one active admin is required"*); unknown id returns `404 NOT_FOUND`. `GET /api/admin/users` includes `entryCount` (live entries) for the confirmation warning. In `/admin/users`, each row has **Delete** → **Delete this user?** sheet stating *"This permanently deletes <name> and their N time entries. This cannot be undone."* with **Delete permanently** / **Cancel**, alongside **Deactivate / Reactivate**.
- **Admin-only retroactive corrections:** members keep only clock-in/clock-out (`/entries/clock-in`, `/entries/clock-out`), `GET /entries`, `/me`, My Pay and Change PIN; `POST /entries`, `PATCH /entries/:id`, `DELETE /entries/:id` and `POST /entries/resolve-open` require admin (`403 FORBIDDEN` for members). Members' `/week` is read-only (*"Read-only. Ask an admin to correct a missed entry."*). New admin target-user API: `GET/POST /api/admin/users/:userId/entries`, `PATCH/DELETE /api/admin/users/:userId/entries/:entryId` (unknown user/entry or mismatched entry → `404`/`403`; open entry closed by PATCHing its `endTime`, which sets `modified=true`). New `/admin/entries` screen (admin guard + `AuthGate`), linked from the admin Today nav and each `/admin/users` row via `/admin/entries?userId=<id>`: user dropdown (active + inactive), week navigation, add/edit/delete sheets, and edit sheet hint for open entries.
- **Label:** admin user button and sheet title are **Configure Shift & Pay** (was "Edit shift & pay"); the sheet still edits effective-dated shift/pay terms only.
- **Docs site:** `README.md` is the complete public how-to; `docs/` holds a dependency-free static site (`index.html`, `guide.html`, `styles.css`, `favicon.svg`) with relative links only, deployed by `.github/workflows/pages.yml` (GitHub Actions Pages; push to `main` touching `docs/**` or manual dispatch) at `https://<owner>.github.io/<repo>/`. No personal names or absolute host paths.

---

## 17. v1.4 additions — admin-marked absences (2026-12-27)

- **Schema:** `absences` (`id`, `user_id` → `users.id` `ON DELETE CASCADE`, `work_date` `'YYYY-MM-DD'`, `created_at`) with a unique index on `(user_id, work_date)`, so each employee has at most one absence per day. Dates must be real calendar dates (impossible dates rejected).
- **API (admin-only):** `GET /api/admin/users/:userId/absences?from=YYYY-MM-DD&to=YYYY-MM-DD` returns `{absences:[{workDate, createdAt}]}` for the user in the range (ascending by date); `PUT /api/admin/users/:userId/absences/:workDate` marks the day and returns `{absence}`; `DELETE /api/admin/users/:userId/absences/:workDate` unmarks it and returns `204`. PUT and DELETE are idempotent (marking a marked day returns the existing record; unmarking an unmarked day is a no-op). Unknown user → `404`; invalid/impossible date or malformed parameters → `400`; unauthenticated → `401`; members → `403 FORBIDDEN`, same as other admin routes. Hard-deleting a user removes their absences via cascade.
- **Rules:** absences are an independent day marker, not entry data. Marking or unmarking never creates, edits, deletes or blocks time entries, and never changes worked minutes, overtime or pay reference figures. Members cannot mark or view absences.
- **UI:** in `/admin/entries`, for the selected employee and viewed week, an **Absences** section (heading `Absences`, helper copy *"Admin-only. Marking a day absent does not change hours or pay."*) lists the seven days as toggle buttons: **Mark absent** when unmarked, **Absent ✓** when marked (`aria-pressed` reflects state; buttons are disabled while a save is in flight). Marking toasts *"Marked absent ✓"*, unmarking toasts *"Absence removed"*. Admin-only; members see no absence controls.
- **Docs:** README (features, roles, Admin Entries how-to, FAQ, stored data), SPEC (§4, §5, §6 R15, §7.5, this section), STATUS (2026-12-27 note), and the static docs site (`docs/guide.html`, `docs/index.html`) updated. Verification recorded in `STATUS.md` once run.
