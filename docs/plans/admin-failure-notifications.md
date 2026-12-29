# Plan: Admin Notification System for Critical Failures

## Context

The app currently silently swallows critical failures: API 5xx errors are only `console.error`'d, the nightly `pg_dump` backup container can fail without anyone noticing, the DWZ/FIDE rating-list imports die quietly, and there's no signal when a cron job throws. The user wants robust, opt-out admin email alerts for these classes of failures, with a default recipient of `admin@example.org` that is environment-configurable.

The codebase already has every building block we need:

- `src/lib/email.ts` — `sendEmail({ to, subject, html })` over nodemailer + SMTP env vars.
- `src/lib/email-templates.ts` — `next-intl` based HTML email templates.
- `croner` — used by `src/lib/backup-purge-cron.ts` and `src/lib/rating-lists/dwz-cron.ts`.
- `src/instrumentation.ts` — startup hook where new crons get wired.
- `messages/{de,en}.json` — i18n source files.

We will reuse all of them. No new packages required.

## Decisions (locked with the user)

1. **Admin email config**: env var only — `ADMIN_NOTIFICATION_EMAIL` (default `admin@example.org`). Matches the existing `ADMIN_EMAIL`/`SMTP_*` pattern.
2. **4xx scope**: alert on `403`, `409`, `413`. Skip `400`/`401`/`404` (too noisy / normal traffic).
3. **Storm protection**: DB-backed dedup table with fingerprint + counter + sliding window.
4. **Backup detection**: all three layers — bash script reports on failure, app-side heartbeat watchdog catches "container didn't run", and bash uses `msmtp` as last-resort fallback if the app is down.

## Architecture

```
                  ┌─────────────────────────────┐
                  │   notifyAdmin(category,…)   │  ← single entry point
                  └──────────────┬──────────────┘
                                 │
                ┌────────────────┴────────────────┐
                │  Dedup (ErrorNotification table) │
                │  fingerprint + lastNotifiedAt    │
                └────────────────┬────────────────┘
                                 │
                ┌────────────────┴────────────────┐
                │   sendEmail() (existing)         │
                │   to: ADMIN_NOTIFICATION_EMAIL   │
                └─────────────────────────────────┘

Sources that call notifyAdmin:
  ├─ errorResponse() helper      → 5xx + selected 4xx in API routes
  ├─ onRequestError (instrumentation) → uncaught route exceptions
  ├─ DWZ/FIDE/TRF import catch blocks
  ├─ backup-purge-cron, dwz-cron catch blocks
  ├─ POST /api/internal/backup-status (called by db-backup.sh)
  ├─ backup-watchdog-cron (no heartbeat in last 26 h)
  └─ process.on('unhandledRejection'/'uncaughtException')
```

## Files to create

### Core notification module — `src/lib/notify/`

**`src/lib/notify/categories.ts`** — type-only enum
```ts
export type NotifyCategory =
  | 'BACKUP_FAILED'        // pg_dump explicit failure
  | 'BACKUP_MISSING'       // watchdog: no heartbeat in 26 h
  | 'HTTP_5XX'             // server error
  | 'HTTP_4XX'             // 403/409/413 only
  | 'IMPORT_FAILED'        // TRF / FIDE / national / DWZ import
  | 'CRON_FAILED'          // any croner job catch block
  | 'STARTUP_FAILED'       // env validation, bootstrap
  | 'UNCAUGHT_EXCEPTION';  // process-level
```

**`src/lib/notify/notify-admin.ts`** — single entry point.
- Signature: `notifyAdmin({ category, subject, error?, context?, fingerprint? })`.
- If `process.env.ADMIN_NOTIFICATION_ENABLED === 'false'` → no-op (so tests/dev are quiet). *(Since 2026-12-13: `await isAdminNotifyEnabled()` from `src/lib/app-settings.ts`: the runtime setting `notify.adminEnabled` (Admin → System, SUPER_ADMIN) wins, this variable is the fallback; a failing settings read falls back to it.)*
- Computes fingerprint (see below), calls `shouldSend(fingerprint)`, builds HTML via `templates.ts`, calls `sendEmail()`.
- **Wraps the entire body in try/catch and only `console.error`s on failure — never recurses into notifyAdmin.**
- Recipient: `process.env.ADMIN_NOTIFICATION_EMAIL || 'admin@example.org'`.

**`src/lib/notify/dedup.ts`** — DB-backed dedup.
- `computeFingerprint(category, key)`: SHA-1 hex of `${category}:${key}`.
- `shouldSend(fingerprint)`: in a single Prisma upsert, look up `ErrorNotification`. If `lastNotifiedAt` is within `ADMIN_NOTIFICATION_DEDUP_MINUTES` (default 60), increment `count`/`lastSeenAt` and return `false`. Otherwise update `lastNotifiedAt = now()`, set `pendingCount` for the next summary, return `true`.

**`src/lib/notify/templates.ts`** — `adminAlertEmail({ category, subject, details })`. Uses `getTranslations('notifications')`. Reuses the `wrap()` style from `src/lib/email-templates.ts:30`. Includes: timestamp, category badge, subject, error message, JSON-formatted context, environment (NODE_ENV, host, git SHA from `process.env.SOURCE_COMMIT` if present).

**`src/lib/notify/backup-watchdog-cron.ts`** — `startBackupWatchdogCron()` registers a croner job at `0 5 * * *` Europe/Berlin (1 hour after pg_dump's 03:00 UTC = 04:00/05:00 Europe/Berlin). Reads the most recent `BackupHeartbeat` row; if older than 26 h or missing entirely, fires `notifyAdmin({ category: 'BACKUP_MISSING', … })`. Same hot-reload guard pattern as `backup-purge-cron.ts:15` (`if (job) return`).

**`src/lib/notify/daily-summary-cron.ts`** — at `0 6 * * *` Europe/Berlin, query `ErrorNotification` rows where `count > 1 AND lastSeenAt > now() - 24h`, emit a single digest email listing suppressed events. Reset `pendingCount`. Optional but cheap to add and prevents anyone losing signal to dedup.

### API endpoint — `src/app/api/internal/backup-status/route.ts`

`POST` handler. Validates `Authorization: Bearer ${BACKUP_STATUS_SECRET}` against `process.env.BACKUP_STATUS_SECRET`. Body: `{ status: 'success' | 'failure', filename?, sizeBytes?, error? }`. On success: upsert `BackupHeartbeat` row with `lastSuccessAt = now()`. On failure: call `notifyAdmin({ category: 'BACKUP_FAILED', … })`. Lives under `/api/internal/` to make its non-public nature obvious.

### Shared error response helper — `src/lib/api-error.ts`

```ts
export function errorResponse(
  status: number,
  message: string,
  ctx?: { route: string; method: string; userId?: string; details?: unknown },
): NextResponse
```
- For `status >= 500` OR `status ∈ {403, 409, 413}` → fire `notifyAdmin({ category: status >= 500 ? 'HTTP_5XX' : 'HTTP_4XX', … })` (don't await — fire-and-forget so it can't slow the response).
- Returns `NextResponse.json({ error: message }, { status })`.
- Routes adopt this helper incrementally — see "Rollout" below.

### Tests — `src/lib/notify/__tests__/`

- `notify-admin.test.ts` — verify: (a) no-op when `ADMIN_NOTIFICATION_ENABLED=false`; (b) calls `sendEmail` with correct recipient; (c) catches send errors silently; (d) honors fingerprint suppression.
- `dedup.test.ts` — fresh fingerprint sends, second within window suppresses + increments count, second after window resends.
- `backup-watchdog-cron.test.ts` — fresh heartbeat → no alert, stale → alert, missing → alert. Mock `db.backupHeartbeat.findFirst` per the pattern in `src/lib/rating-lists/__tests__/dwz-cron.test.ts`.
- `templates.test.ts` — golden-string check on rendered HTML for each category, with `next-intl` mocked via the existing `src/test/setup-intl.ts`.
- `backup-status-route.test.ts` — auth check (missing/wrong/correct secret), success path upserts heartbeat, failure path calls notifyAdmin.
- `api-error.test.ts` — verifies notifyAdmin is called only for the eligible status codes.

## Files to modify

### Schema — `prisma/schema.prisma`

Add two models:

```prisma
model ErrorNotification {
  id              String   @id @default(cuid())
  fingerprint     String   @unique
  category        String
  subject         String
  lastError       String?  @db.Text
  firstSeenAt     DateTime @default(now())
  lastSeenAt      DateTime @default(now())
  lastNotifiedAt  DateTime @default(now())
  count           Int      @default(1)   // total occurrences ever
  pendingCount    Int      @default(0)   // suppressed since last digest
  @@index([category, lastSeenAt])
}

model BackupHeartbeat {
  id             String   @id @default("singleton")  // single-row table
  lastSuccessAt  DateTime
  lastFilename   String?
  lastSizeBytes  Int?
  updatedAt      DateTime @updatedAt
}
```

Migration name suggestion: `npx prisma migrate dev --name admin_notifications`.

### Hook into existing failure points

- `src/instrumentation.ts:19` — register `startBackupWatchdogCron()` and `startDailySummaryCron()`. Add Next 16's `export async function onRequestError(error, request, context)` to forward route-level uncaught errors to `notifyAdmin({ category: 'HTTP_5XX', … })`. Add `process.on('unhandledRejection', …)` and `process.on('uncaughtException', …)` listeners that fire-and-forget `notifyAdmin`.
- `src/lib/backup-purge-cron.ts:39` — replace bare `console.error` with `console.error(...) + notifyAdmin({ category: 'CRON_FAILED', subject: 'Backup purge cron failed', error })`.
- `src/lib/rating-lists/dwz-cron.ts:22, 66` — same treatment for both catch blocks (cron tick + startup sync). Use `category: 'IMPORT_FAILED'` for the actual sync function (substantive failure) and `category: 'CRON_FAILED'` for the scheduler wrapper.
- `src/app/api/tournaments/trf-import/route.ts:143` — replace `console.error("TRF import error:", error)` with explicit `errorResponse(500, …, { details: error })` call. Same for `src/app/api/rating-lists/route.ts` POST handler and `src/app/api/rating-lists/dwz-sync/route.ts`. These are the highest-value import paths.

### Bash backup script — `scripts/db-backup.sh`

Rewrite the script body (preserving its current shape) to:

1. Wrap `pg_dump | gzip` in a `set -e` block with an `ERR` trap.
2. On success: `curl -fsS -m 30 -X POST -H "Authorization: Bearer $BACKUP_STATUS_SECRET" -H "Content-Type: application/json" -d "{...}" "$APP_URL/api/internal/backup-status"`. If curl fails (app down), fall through to step 4.
3. On failure (`ERR` trap or non-zero exit): same POST but with `status:"failure"` and `error:"$(tail -c 4096 /tmp/backup.err)"`.
4. **msmtp fallback**: if either curl call fails, send mail directly using `msmtp` configured from `SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/EMAIL_FROM/ADMIN_NOTIFICATION_EMAIL`. This guarantees an alert even when the app container is down.

### Docker compose — `docker-compose.yml`

`db-backup` service:
- Switch base image from `postgres:16-alpine` (which only has `pg_dump`) to `postgres:16-alpine` + `apk add --no-cache curl msmtp ca-certificates` in the entrypoint. Keep image small; don't build a custom image for this.
- Pass through the new env vars: `APP_URL` (default `http://app:3000`), `BACKUP_STATUS_SECRET`, `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/`EMAIL_FROM`/`ADMIN_NOTIFICATION_EMAIL`. Read `BACKUP_STATUS_SECRET` from `.env`.

### Env vars — `.env.example`

Add a new section under "Email":

```
# ─── Admin notifications ─────────────────────────────────
# Email address that receives critical failure alerts (default if unset: admin@example.org)
ADMIN_NOTIFICATION_EMAIL=admin@example.org
# Set to "false" to disable all admin alerts (e.g. in dev). Default "true".
ADMIN_NOTIFICATION_ENABLED=true
# Suppress duplicate alerts with the same fingerprint within this many minutes (default 60)
ADMIN_NOTIFICATION_DEDUP_MINUTES=60
# Shared secret for the db-backup container to call /api/internal/backup-status
BACKUP_STATUS_SECRET=
# URL the db-backup container uses to reach the app (default http://app:3000 in compose)
APP_URL=http://localhost:3000
```

### Translations — `messages/de.json`, `messages/en.json`

Add a `notifications` namespace with one entry per `NotifyCategory` (subject + body templates). Pattern follows the existing `email` namespace already in both files. Two locales must stay in lock-step; CI lint already enforces this.

## Rollout strategy for API routes

The repo has ~70 API routes. Migrating all of them in one PR is risky and noisy. Phased rollout:

1. **Phase 1 (this plan)**: ship `errorResponse` helper, the global `onRequestError` hook in `instrumentation.ts`, and the process-level `unhandledRejection`/`uncaughtException` listeners. Together these catch every uncaught 5xx automatically without touching individual routes.
2. **Phase 1.5**: migrate the 4 highest-value routes that already do significant work and have the most failure modes:
   - `src/app/api/tournaments/trf-import/route.ts`
   - `src/app/api/rating-lists/route.ts` (POST)
   - `src/app/api/rating-lists/dwz-sync/route.ts`
   - `src/app/api/tournaments/import/route.ts` (backup restore)
   These four cover the user's "import of data from various sources" requirement directly.
3. **Phase 2 (follow-up issue, not this plan)**: bulk-migrate remaining routes to `errorResponse`. Mechanical, can be a single sweep.

## Things deliberately out of scope

- Admin UI page for viewing the `ErrorNotification` table — easy to add later, not required for the user's stated requirements.
- Sentry / external error tracking — the user asked for email alerts specifically.
- Rate limit alerting on auth (`401`s) — explicitly excluded by the user's choice.
- Disk-space pre-warnings — pg_dump failure already alerts when disk is full.
- Migrating all 70 API routes (see "Rollout").

## Critical files to read before implementation

- `src/lib/email.ts:28` — `sendEmail()` signature to mirror.
- `src/lib/email-templates.ts:30` — `wrap()` style helper to reuse.
- `src/lib/backup-purge-cron.ts:14` — croner job + `if (job) return` hot-reload guard pattern.
- `src/lib/rating-lists/dwz-cron.ts` — cron + startup-sync pattern for the watchdog.
- `src/test/setup-intl.ts` — `next-intl` test mock.
- `src/lib/rating-lists/__tests__/dwz-cron.test.ts` — vi.mock pattern for db + dynamic imports.
- `prisma/schema.prisma:184` — User/UserRole models for context.
- `scripts/db-backup.sh:31` — the `pg_dump | gzip` line we're wrapping.

## Verification

End-to-end manual smoke test (after `npx prisma migrate dev` + `docker compose --profile prod up -d`):

1. **5xx alert**: temporarily make `/api/health` throw → hit it → confirm an email arrives at `admin@example.org` within 1 minute.
2. **Dedup**: hit the failing endpoint 5×; confirm only one email is sent in the window, and `ErrorNotification.count` increments to 5.
3. **403/409/413 alert**: as a VIEWER, attempt a tournament mutation → confirm the 403 path emails.
4. **Backup failure (script)**: manually invoke `db-backup.sh` with `PGHOST=bogus` → confirm "BACKUP_FAILED" email.
5. **Backup missing (watchdog)**: delete the `BackupHeartbeat` row → run watchdog cron via `Cron.trigger()` → confirm "BACKUP_MISSING" email.
6. **App-down fallback**: stop the `app` container, manually invoke `db-backup.sh` with bad credentials → confirm msmtp delivers the alert (no app needed).
7. **Disabled mode**: set `ADMIN_NOTIFICATION_ENABLED=false` → all paths above produce zero emails.

Automated coverage:

- `npm test src/lib/notify` → all unit tests in the new module.
- Existing test suite (`npm test`) → no regressions; existing email templates still pass.
- `npm run lint` and `npm run build` → clean.
