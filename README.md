# Time Tracker ("Punch")

A mobile-first time clock for a small team: members tap **In** or **Out**, admins manage people and correct records, and everything lives in one self-hosted Docker container backed by SQLite.

> **Punch is a time clock, not a payroll system.** *My Pay* and *Monthly Summary* are read-only reference figures, not payslips. Official pay, tax and compliance calculations stay with your payroll process.

It is built for a small fixed team (roughly a handful of non-technical users on phones, with desktop as a secondary screen). It is not a SaaS product, has no external services, and stores all data on your own server.

- **Public how-to guide (HTML):** [`docs/guide.html`](docs/guide.html) — also published as a static site under `docs/` (see [Documentation site](#documentation-site-github-pages)).
- **Product and engineering contract:** [`SPEC.md`](SPEC.md).

## What it is — and what it isn't

| It is | It is not |
|---|---|
| A two-button **In / Out** time clock with an unmistakable status card | A payroll engine, payslip generator or tax tool |
| A 4-digit PIN roster login — tap your name, no usernames or passwords | An email/password or OAuth/SSO identity system |
| Read-only **My Week** and **My Pay** for members | An employee self-service editor for retroactive hours |
| Admin tools for users, shift/pay terms, corrections, admin-marked absences, exports, calendar, settings and backups | Leave balances, leave requests or approvals; project, task or break tracking |
| A single Node process serving the API and React SPA, with SQLite in a mounted volume | A multi-tenant service, offline queue, or push-notification system |

## Features and screens

**Roles**

- **Member** — clocks In/Out on Today, views *My Week* and *My Pay* read-only, and can change their own PIN. Members cannot add, edit, delete or retroactively close time entries, and cannot mark or view absences.
- **Admin** — manages users, retroactive entries, absences, exports, the staff calendar, monthly reference summaries and settings. Admin accounts do not punch In/Out.

**Screens**

| Screen | Path | Who | Purpose |
|---|---|---|---|
| Login | `/login` | Public | Tap your name and enter your 4-digit PIN. |
| Today | `/` | Member / Admin | Members get the **In** / **Out** buttons; admins get the admin actions panel (no punch buttons). |
| My Week | `/week` | Member | Read-only Monday–Sunday view of your entries and weekly total. |
| My Pay | `/my-pay` | Member / Admin | Read-only month-by-month reference summary — not a payslip. |
| Change PIN | `/change-pin` | Member / Admin | Forced first-login PIN choice for admin-created/reset accounts, or voluntary PIN change. |
| Users | `/admin/users` | Admin | New User, PIN handoff, Configure Shift & Pay, Reset PIN, Deactivate/Reactivate, Delete user. |
| Entries | `/admin/entries` | Admin | Retroactive corrections for any user: add, edit, delete, close an open entry, and mark/unmark absences per day. |
| Monthly Summary | `/admin/pay` | Admin | Per-employee reference figures for a month plus CSV download. |
| Admin Export | `/export` | Admin | Per-user CSV downloads for a date range. |
| Staff Calendar | `/calendar` | Admin | Monthly grid showing how many people logged in each day. |
| Settings | `/admin/settings` | Admin | Team timezone (IANA, DST-aware); currency shown read-only. |

**Highlights**

- **Roster login with a 4-digit PIN** — names are listed from the database; tapping a name opens a large numeric PIN pad that submits on the 4th digit (leading zeros are preserved).
- **Forced first-login PIN change** — admin-created or PIN-reset accounts receive a generated initial PIN and must choose their own PIN before opening any other screen. While unset, the initial PIN is visible to admins only; once chosen it shows as `****`.
- **Two-button Today** — exactly **In** and **Out**, one open entry at a time, confirmation toasts, live duration, and hourly shift-length reminders from 8 h to 17 h (configurable; browser-open only).
- **Read-only employee views** — *My Week* shows your week and entries; *My Pay* shows work terms, worked time, Rule A overtime and reference amounts, clearly labelled **Reference only — not a payslip**.
- **Admin Users** — create users with role, shift length (`8h`/`10h`/`12h`), grace (`15`/`30` min), optional base salary and overtime rate (or **No overtime**); **Configure Shift & Pay** with an effective date; **Reset PIN**; **Deactivate / Reactivate**; or permanently **Delete** a user and their time records.
- **Admin Entries** — retroactive changes are admin-only. Add manual entries, edit or delete entries, and close an open entry with a finish time for any user. Reachable from the admin Today nav and from user rows in Users.
- **Admin Absences** — in the same **Admin → Entries** screen, an **Absences** section marks or unmarks any day of the selected employee's viewed week (*Mark absent* ↔ *Absent ✓*; helper text *"Admin-only. Marking a day absent does not change hours or pay."*). Admin-only; it never changes hours, pay totals or entries. Members have no absence controls.
- **Exports and calendar** — per-user CSV export with a trailing `TOTAL` row and `open`/`long_shift`/`modified` flags; a **Staff Calendar** headcount grid; a **Monthly Summary** with per-employee cards and `pay-summary-YYYY-MM.csv`.
- **Effective-dated pay terms** — money is stored in integer minor units; configurable `CURRENCY` (default `INR`); amounts display with 2 decimals and the currency code.
- **Timezone in Settings** — one team timezone for dates, week/month boundaries, report times and the daily 03:00 backup. `APP_TIMEZONE` is only the initial default; existing entries keep their stored `work_date`.
- **Daily backups and installable app** — in-process SQLite online backup at 03:00 in the configured timezone with retention, plus a PWA manifest, service worker and install prompt.

## Quick start (Docker Compose)

Prerequisites: Docker Engine or Docker Desktop with Compose v2.

```sh
cp .env.example .env
# Edit .env and set SEED_USERS with your own admin name(s) and 4-digit PIN(s)
docker compose up -d --build
```

Open `http://localhost:${PORT:-3000}` (default `http://localhost:3000`). Check health:

```sh
curl http://localhost:3000/api/health
```

Data persists in the `timetracker-data` volume at `/data` (`app.db` plus `backups/`). Compose builds the image locally by default. To run a prebuilt image instead, set `IMAGE` in `.env` (for example `IMAGE=ghcr.io/<owner>/<repo>:latest`) and run:

```sh
docker compose pull && docker compose up -d
```

A minimal `.env` for first boot:

```sh
PORT=3000
APP_TIMEZONE=Asia/Kolkata
CURRENCY=INR
SEED_USERS=Admin:Manager:admin:<pin>
```

`SEED_USERS` creates each new seeded name as an **admin** account. Add members (and any further admins) from **Admin → Users** after signing in.

## Configuration

Environment variables are read at process start. Never commit a real `.env` or real PINs; `.gitignore` and `.dockerignore` exclude `.env` and local data.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port the server binds to on `0.0.0.0`. Also used by Compose port mapping. |
| `DATA_DIR` | `./data` | SQLite database (`app.db`) and `backups/` directory. Compose mounts `/data`. |
| `APP_TIMEZONE` | `Asia/Kolkata` | Initial default IANA timezone. Must be a valid IANA zone (invalid fails at boot). An admin can change the active zone in **Settings**; the stored value overrides this default. |
| `CURRENCY` | `INR` | ISO 4217 currency code used for all pay amount labels. Validated at boot; shown read-only in Settings. |
| `COOKIE_SECURE` | `auto` | `auto` sets the session cookie `Secure` flag when `X-Forwarded-Proto: https`; `true` or `false` forces it. |
| `SESSION_DAYS` | `30` | Session cookie lifetime in days. |
| `ALERT_FROM_HOUR` | `8` | First shift-length reminder, hours after clock-in. |
| `ALERT_EVERY_HOURS` | `1` | Hours between reminder beeps. |
| `ALERT_MAX_BEEPS` | `10` | Maximum reminder beeps per shift. |
| `BACKUP_KEEP` | `14` | Number of daily SQLite backups retained. |
| `LOG_LEVEL` | `info` | Fastify/Pino log level (`fatal` … `silent`). |
| `SEED_USERS` | — | Insert-only roster sync, comma-separated `Name:Label:role:4-digit-pin`. New names are created as admins; existing users are never modified or deleted. A malformed entry fails at boot without echoing PINs. |
| `IMAGE` | `timetracker:latest` (Compose build) | Compose-only: image name to build/tag or pull instead of building locally. |
| `DATABASE_URL` | — | Optional path used by Drizzle tooling (`drizzle.config.ts`); the runtime uses `DATA_DIR/app.db`. |

## Local development

Requires Node 22 (use Node 22 for `better-sqlite3` compatibility; the Docker image also uses Node 22).

```sh
npm ci
cp .env.example .env
npm run build
npm start
```

`npm run build && npm start` serves the API and SPA together on `0.0.0.0:$PORT`. `npm run dev` starts only the Vite frontend dev server on port `5173` (no API proxy). Migrations run automatically on server start; `npm run db:generate` creates Drizzle migrations from the schema and `npm run db:migrate` applies them manually.

CLI helpers (run from the repo root with `DATA_DIR` pointing at the app's data directory):

```sh
npm run user:pin -- --user "Member 1"
npm run user:deactivate -- --name "Member 1"
```

`user:pin` prompts for a new PIN; `user:deactivate` hides the user from login and revokes their sessions while keeping entries and exports.

## Step-by-step usage guide

### 1. First login and choosing your own PIN

1. Open the app URL. The login screen lists active users (name and designation); inactive users are hidden.
2. Tap your name, then enter your 4-digit PIN on the numeric pad. The form submits automatically on the fourth digit. A leading zero is a real digit (`0987` is not `987`).
3. **Forced first change:** if an admin created your account or reset your PIN, you receive a generated initial PIN. After login you are taken to **Choose your own PIN** and cannot open any other screen until you enter the PIN you were given, then a new PIN and its confirmation. A new PIN must be different from the current one.
4. After the change, the initial PIN is cleared and the admin's Users list shows `****`. Other sessions for your account are signed out; this device stays signed in.
5. To change your PIN later, use **Change PIN** in the Today footer (signs out your other sessions).

Accounts seeded from `SEED_USERS` already have their own PIN and are not forced through the first-login change. Five wrong PIN attempts lock that account for 60 seconds, doubling for further failures up to 15 minutes. Twenty failed attempts in an hour from one IP return `429`. Error messages do not reveal whether the name or PIN was wrong.

### 2. Member guide

**Clock in / clock out (Today)**

- The Today screen has one status card and exactly two large buttons: **In** and **Out**. The inactive button is disabled with a short reason (`Already clocked in` / `Not clocked in yet`).
- Tap **In** to open a shift; tap **Out** to close it at the current time. A toast confirms the time and duration; the status card ticks while the shift is open.
- Only one shift can be open at a time. While a shift is open, **In** stays disabled.
- **Shift reminders:** if the app stays open in a browser tab, it beeps hourly from 8 hours after clock-in through 17 hours (10 beeps maximum by default; configurable with `ALERT_*`). Browsers cannot beep when the tab is closed or the phone is locked — that is a platform limit, not an error.
- **Forgot to clock out?** Tap **Out** to close your current open shift at the current time. If an old shift was left open (for example from an earlier day), tapping **In** shows *"You are still clocked in. Ask an admin to close an old shift."* — an admin closes or corrects it in **Admin → Entries**. Members cannot add, edit, delete or retroactively close entries.

**My Week (read-only)**

- Footer link **My Week** opens the current Monday–Sunday week with your entries, notes and weekly total.
- Use the previous/next week arrows to browse. Members cannot add, edit or delete entries here; ask an admin to fix a mistake in Entries.

**My Pay (read-only)**

- Footer link **My Pay** shows a month-by-month view: applicable work terms (shift hours, grace, overtime on/off, overtime rate, monthly salary reference) and reference figures (worked time, overtime time, overtime pay, monthly base, total reference).
- Use the month arrows to move between months. If no terms are set for a month, the screen asks you to contact your admin.
- It is labelled **Reference only — not a payslip** and is never editable.

### 3. Admin guide

Admin accounts land on an **Admin account** Today panel (admins do not punch In/Out). Admin actions, in order: **Users**, **Entries**, **Monthly Summary**, **Export CSV**, **Staff Calendar** and **Settings**. The footer keeps **My Pay**, **Change PIN** and **Sign out**.

#### Users (`/admin/users`)

- Each row lists name, label, role, active/inactive state and PIN status. While a user has not chosen their own PIN, the generated initial PIN is displayed under **"PIN not set yet — share this with them"**; afterwards it shows `PIN: ****`.
- **New User** — enter name, optional label, role (**Member** or **Admin**), shift hours (`8h`, `10h`, `12h`), grace time (`15 min`, `30 min`), optional base salary, and either an overtime hourly rate or tick **No overtime**. On save, the server generates a 4-digit initial PIN and opens a **Share this PIN** card (it only shows once). Share it privately with the person; they must choose their own PIN on first sign-in.
- **PIN handoff** — the admin is responsible for passing the initial PIN to its owner. It is shown only while the user must still change it, then masked as `****` and never shown again. Admins cannot see a PIN a user has chosen.
- **Configure Shift & Pay** — opens the shift and pay sheet for that user: shift hours, grace, base salary, overtime on/off and overtime hourly rate, plus an **effective date** (default today). Saving adds a new effective-dated term; earlier months keep the terms that applied then.
- **Reset PIN** — generates a new initial PIN and signs the user out everywhere; they must choose a new PIN at next login. Not available for your own account or for inactive users.
- **Deactivate / Reactivate** — Deactivate asks for confirmation, hides the user from the login list and signs them out, but keeps their entries, history and exports. Reactivate lets them sign in again with their existing PIN. The server protects the last active admin from removal/deactivation/deletion and blocks self-deactivation, self-demotion and self-deletion; the screen shows the server's plain error message.
- **Delete** — permanently removes the user **and all of their time entries**. The **Delete this user?** confirmation states how many time entries will be removed and that this cannot be undone; confirm with **Delete permanently**. Use Deactivate when you may need the history; use Delete only for mistaken/duplicate accounts or when data must be erased. Deleting cannot be undone from the app (restore a backup if you need to recover).
- Every user row has an **Entries** button that opens **Admin → Entries** already filtered to that person.

#### Entries (`/admin/entries`)

Retroactive entry changes are **admin-only**. Open **Entries** from the admin Today nav, or jump in from a user row in Users.

- Pick the user from the **User** dropdown (active and inactive users are listed) and use the week arrows to choose a Monday–Sunday range. The page notes *"Retroactive changes are admin-only. Edits are marked modified."*
- **Add entry** — manual entry with date, start time, end time and optional note. If end time is on or before start time, the entry is treated as an overnight shift ending the next day. Duration must be 1 minute to 16 hours; start times in the future are rejected (2-minute clock-skew grace); overlapping entries for the same user are rejected.
- **Edit entry** — change date, start/end time or note. The same validation rules apply, and edited entries are flagged `modified` in CSV exports.
- **Delete entry** — asks for confirmation (*"Delete this entry? This can't be undone."*); deleted entries no longer appear in weeks, reports, pay reference figures or exports.
- **Close an open entry** — when a user forgot to clock out, tap **Edit** on the open entry (the sheet shows *"This entry is open. Set an end time to close it."*), enter the real finish time and **Save changes**. Use this for old open shifts that block a new clock-in.

**Absences**

- For the selected employee and the viewed Monday–Sunday week, the **Absences** section lists each day as a toggle button: **Mark absent** to record the day, and **Absent ✓** to unmark it (tap again to clear). A day can be marked whether or not it has entries. The section notes *"Admin-only. Marking a day absent does not change hours or pay."*
- Absences are **admin-only**; there is no member screen, toggle or view for them. Marking an absence does **not** delete entries and does **not** change worked hours, overtime or pay totals — it is an independent day marker.
- If a user is permanently deleted, their absences are removed with them.

#### Admin Export CSV (`/export`)

- Choose **From** and **To** dates (default: the current month), then use the **Download** button on a person's row. Each file covers one person only; there is no combined file.
- Files are named `hours-<name>-<from>-<to>.csv` and end with a `TOTAL` row so the file is self-contained. Columns: `user, designation, date, start_local, end_local, hours_decimal, hours_hhmm, note, source, flags, start_utc, end_utc, updated_at`.
- `flags` marks `open` (no end time; contributes 0 hours), `long_shift` (over 10 hours) and `modified` (admin-edited), helping spot anomalies.
- An empty date range still produces a valid CSV with the header and `TOTAL` of `0.00`. Local times use the configured team timezone.

#### Staff Calendar (`/calendar`)

- A month grid from **Admin → Staff Calendar**; each day shows how many distinct people have at least one live entry on that date (not total hours). Use the arrows to change month and **This month** to jump back.

#### Monthly Summary (`/admin/pay`)

- Month navigation with one reference card per employee and a total card. Includes active users and inactive users who have entries in that month.
- **Download CSV** saves `pay-summary-YYYY-MM.csv` (columns: `user_id,user,designation,is_active,shift_minutes,worked_minutes,overtime_minutes,overtime_pay,monthly_salary,total_reference`).
- Figures follow the same reference rules as My Pay below and are labelled **Reference only — not a payslip**.

#### Settings (`/admin/settings`)

- Choose the team **timezone** from the IANA list (with a text-input fallback if the browser has no zone list) and **Save**. The setting is stored in the database and overrides the `APP_TIMEZONE` default; any valid IANA zone is accepted. Currency is shown read-only from `CURRENCY`.
- The timezone controls which calendar date a new entry belongs to (`work_date`), week and month boundaries, "today"/"this month" defaults, local times in CSV exports, and the daily 03:00 backup schedule. It is DST-aware: an ambiguous fall-back wall time resolves to the earlier instant, and a nonexistent spring-forward time shifts forward by the gap.
- Changing the zone applies to new entries, boundaries, reports and backups. **Existing entries keep their stored `work_date`.** Signed-in clients pick up the change from `/api/me` (the admin's browser applies it immediately on save).

### 4. Pay reference rules (My Pay and Monthly Summary)

- **Shift and pay terms** are effective-dated per user: shift hours (`8h`, `10h`, `12h`), overtime grace (`15` or `30` minutes), overtime on/off with an hourly rate when on, and an optional monthly salary reference. Amounts are stored in integer minor units and displayed with 2 decimals plus the `CURRENCY` code.
- **Overtime Rule A:** overtime is evaluated per work day on the total closed time worked that day. If worked time is **past** shift hours plus grace, the entire excess beyond the shift hours counts as overtime (the grace band is included). At or below shift hours plus grace, overtime is zero. Worked time is aggregated from exact milliseconds of closed entries, with a single round at month end (no per-entry rounding drift). Open entries contribute 0 until closed.
- **Overtime pay** uses the terms effective on each work date and is rounded once at month end. **Monthly salary** uses the terms effective on the last day of the month. If overtime is off (**No overtime**), overtime is always zero. `total_reference = monthly_salary + overtime_pay`.
- Example: shift `8h`, grace `15 min`. Worked `8h 10m` → excess `10m` is within grace → overtime `0`. Worked `8h 20m` → excess `20m` is past grace → overtime `20m`. Worked `8h` → overtime `0`.
- If a user has no terms for a month, My Pay shows a no-terms message and the summary shows zero base/overtime unless terms apply.
- These screens are reference views only. They do not process payroll, taxes, deductions or payslips.

## Backup and restore

- An in-process job runs daily at **03:00 in the configured timezone** (Admin → Settings, defaulting to `APP_TIMEZONE`) and writes `app-<timestamp>.db` into `<DATA_DIR>/backups` using SQLite's online backup.
- Retention keeps the `BACKUP_KEEP` (default 14) most recent files and deletes older ones only after a successful backup.
- A backup is the complete SQLite database: users (including PIN hashes and any unset initial PINs), sessions, entries (including deleted-entry tombstones), effective-dated pay terms, and settings.
- Migrations run automatically on server start; restore a backup from the same or an older app version and let the app migrate forward.

**Restore**

1. Stop the app/container (`docker compose stop app`).
2. Replace `<DATA_DIR>/app.db` with the chosen backup file (for example copy `backups/app-<timestamp>.db` over `app.db` in the mounted volume) and remove any stale `app.db-wal` and `app.db-shm` files beside it.
3. Start the app (`docker compose start app`).

Do not restore while the app is running. Keep backups somewhere other than the same failing disk if the data matters.

## HTTPS and reverse proxy

- The server binds `0.0.0.0:$PORT` and expects a reverse proxy or tunnel to terminate TLS. There are no hardcoded `localhost` URLs and no self-managed certificates.
- `X-Forwarded-For` and `X-Forwarded-Proto` are trusted. Keep `COOKIE_SECURE=auto` behind an HTTPS tunnel/proxy so session cookies receive the `Secure` flag from `X-Forwarded-Proto: https`.
- Forward the original `Host` header and serve the app on the same hostname the browser uses; state-changing requests require a matching `Origin` header.
- `docker-compose.yml` is a starting point for any container platform; inject `SEED_USERS` through the deployment environment, never into the image.
- A 4-digit PIN is convenient, not strong. Put the app behind HTTPS at minimum; for public hostnames, consider an additional access layer (VPN/Tailscale, SSO proxy or tunnel access policy) and strong, non-obvious PINs.

## PWA install and updates

- The app ships a web manifest, icons and a service worker. Navigation is network-first, `/api/*` is never cached, and the cached shell is only an offline fallback. Writes require a network connection.
- On Android, install with **Chrome** (menu → **Install app**, or the **Install** button on the login screen). Do not install from Edge Android: it creates a browser-tied shortcut and Edge can uninstall itself when the shortcut is removed; the app warns Edge users and points them to Chrome.
- On iOS, use Share → **Add to Home Screen**. On desktop Chrome/Edge, use the install icon in the address bar or the **Install** button.
- After redeploying a new version, reopen or reload the app while online to pick up the update. The service worker activates the new shell on the next online navigation.

## Troubleshooting and FAQ

| Symptom | What to check |
|---|---|
| `npm test` fails loading `better-sqlite3` with an ABI/native error | Use Node 22 (matches the Docker image and prebuilt binaries). |
| Login works on `/login` but API calls return `403 FORBIDDEN` | The browser `Origin` must match the host you opened. Use one hostname consistently and forward the `Host` header from your proxy/tunnel. |
| Session cookie is not set or drops over HTTPS | Keep `COOKIE_SECURE=auto` and make sure the proxy sends `X-Forwarded-Proto: https`; or set `COOKIE_SECURE=true` only when always served over HTTPS. |
| "Too many tries. Wait a minute." | Per-user lockout after 5 wrong PINs; wait for the shown time or have an admin reset the PIN. |
| "Too many attempts from this device." (`429`) | Per-IP login failure throttle (20 failures/hour); wait and retry. |
| Member can't tap **In** | A shift is already open. Tap **Out**, or an admin closes the old open entry in Entries with the correct finish time. |
| Member can't fix a forgotten clock-out or wrong hours | Retroactive changes are admin-only. Ask an admin to use **Admin → Entries**. |
| How do I record that someone was absent? | An admin opens **Admin → Entries**, picks the employee and week, and uses the **Absences** section: tap **Mark absent** on that day (the button changes to **Absent ✓**; tap again to unmark). It is admin-only and does not change hours, pay totals or entries — members cannot see or use absence controls. |
| Member sees "Ask an admin to close an old shift" | An old entry is still open, so a new shift cannot start. The member can tap **Out** to close it now, or an admin can set the correct finish time by editing the open entry in Entries. |
| Initial PIN is not visible in Users | The user already chose their own PIN (shown as `****`). Use **Reset PIN** to issue a new initial PIN. |
| Admin screens are missing | The account's role is `member`. Create the person as an **Admin** in New User (or use the admin account created from `SEED_USERS`). Admin accounts do not punch In/Out. |
| Pay totals look unexpected | Check the user's **Configure Shift & Pay** terms effective on the work date and month end, `CURRENCY`, timezone boundaries, deleted entries, and Rule A (grace is only a trigger threshold; the whole excess past shift hours counts). Remember it is a reference only. |
| Dates or backup time are off by hours | Set the correct IANA zone in **Admin → Settings**. Existing entries keep their saved `work_date`; only new entries/boundaries/backups use the new zone. |
| No backup file appears | Backups run at 03:00 in the configured timezone; check `LOG_LEVEL=info` logs and that `/data/backups` is on the persistent volume. Retention keeps the latest `BACKUP_KEEP`. |
| Data disappeared after redeploy | Ensure the `timetracker-data` volume is mounted at `/data` and `DATA_DIR` matches it. |
| App looks stale after deploy | Reload/reopen while online so the service worker fetches the new shell; clear site data if an old cache persists. |
| Reminder beeps did not fire | The app must be open in a browser tab; browsers cannot beep when closed or the screen is locked. |
| PIN pad rejects a 3-digit PIN | PINs are exactly 4 digits; the pad submits only on the 4th digit. `0987` is valid. |

## Security and privacy notes

- **PIN model:** a 4-digit PIN has only 10,000 combinations. The app mitigates guessing with a per-user lockout (5 failures → 60 s, doubling up to 15 minutes), a per-IP failure throttle (20/hour), generic error messages, constant-time hash comparison, and PBKDF2-HMAC-SHA256 salted PIN hashes. This is not a substitute for a strong secret: use non-obvious PINs, avoid `1234`, repeated digits, sequences and years, and add edge access control for public deployments.
- **Sessions:** opaque random session tokens hashed in the database; stored in an `HttpOnly`, `SameSite=Lax` cookie, `Secure` per `COOKIE_SECURE`, with a `SESSION_DAYS` (default 30-day) lifetime. State-changing requests require a matching `Origin` header. Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) are sent.
- **PIN handling:** admins see a generated initial PIN only until the user chooses their own; it is cleared on first change and afterwards shown as `****`. PINs are never logged or returned to non-admin users. There is no self-service "forgot PIN" — an admin resets it.
- **Data at rest:** everything is stored in one unencrypted SQLite database under `DATA_DIR` (plus WAL/SHM sidecars and backups). Protect the host, the Docker volume and backups with OS/filesystem permissions and encryption as appropriate. Backups contain PIN hashes, sessions, entries and any not-yet-set initial PINs.
- **What is stored:** user name, optional designation label, role, active flag, PIN hash (plus one-time initial PIN while unset), session token hashes/timestamps, time entries (UTC millisecond timestamps, stored local `work_date`, optional note, source, modified/deleted markers and idempotency keys), effective-dated pay terms, admin-marked absences (user + day), and the timezone setting. No email addresses, phone numbers, analytics or external calls are included.
- **Deletion semantics:** deleting an entry removes it from screens and reports; the row is kept as a soft-deleted record in SQLite. Deleting a user is a hard delete that permanently removes the user and all of their entry rows and absences. Daily backups made before the delete still contain the old data until rotated out.
- **Not a payroll or compliance system:** reference pay figures are informational. Verify exports and calculations before using them for any payment; statutory, tax and record-keeping obligations remain outside this app.

## Data, project structure and checks

**Storage:** SQLite via `better-sqlite3` and Drizzle ORM, in `DATA_DIR/app.db` (WAL mode), with nightly backups in `DATA_DIR/backups/`. One Node process serves `/api/*` and the built SPA.

```text
server/        Fastify app, auth (PIN/session/guards), routes, services (entries, pay, admin users, export, settings, backup), DB layer
shared/        Zod schemas, shared types, timezone/DST-aware time helpers used by client and server
web/           React + Vite SPA, screens, components, PWA manifest/service worker/icons
tests/         Vitest tests (unit and API via Fastify inject against a temp SQLite database)
scripts/       Migration and CLI helpers (user PIN, user deactivate)
drizzle/       SQL migrations
docs/          Static documentation site (index.html, guide.html, styles.css, favicon.svg)
.github/       GitHub Actions workflows (Docker image + GitHub Pages)
```

**Checks** (run from the repo root):

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

- **Tests:** Vitest suites cover time and timezone/DST helpers, PIN hashing/auth/change PIN, clock-in overlap and entry rules, absences, pay/overtime calculations, admin users/pay/settings APIs, export CSV totals, calendar, backup scheduling, config validation and PWA helpers.
- **CI:** `.github/workflows/docker.yml` runs lint, typecheck and tests on pushes to `main`, then builds and pushes the image to GitHub Container Registry (`ghcr.io/<owner>/<repo>:latest`). Use that image via `IMAGE` in `.env` if you prefer not to build on the server.

## Documentation site (GitHub Pages)

The `docs/` folder is a dependency-free static site (plain HTML/CSS, relative links only):

- `docs/index.html` — landing page and visual overview.
- `docs/guide.html` — complete how-to guide for members and admins.
- `docs/styles.css`, `docs/favicon.svg` — shared styling and icon.

`.github/workflows/pages.yml` deploys `docs/` on pushes to `main` that touch `docs/**` (and on manual `workflow_dispatch`). In the repository settings, set **Pages → Build and deployment → Source** to **GitHub Actions** once. The site is then served at `https://<owner>.github.io/<repo>/`. All asset and page links are relative so the project-site subpath works.

## License

MIT — see [`LICENSE`](LICENSE).
