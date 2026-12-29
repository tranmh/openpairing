# Super-admin panel — manual job triggers, persisted runs, system info, user management

## Context

Today, three operations run cron-only with `console.log` output that disappears with the container:

- DWZ rating-list sync (Thursday 05:00) — `src/lib/rating-lists/dwz-cron.ts`
- DB dump via shell script (daily 03:00) — `scripts/db-backup.sh` in the `db-backup` container
- Tournament backup purge (daily 04:00) — `src/lib/backup-purge-cron.ts`

The DWZ sync has a manual API endpoint but no UI button. The DB dump and backup purge have no manual trigger at all. After the recent Altbach incident — a partial DWZ import that needed direct DB intervention to fix — the user wants a UI to trigger these on demand and read the resulting logs without SSH'ing the box.

This plan adds an admin panel scoped to `role === "ADMIN"` that surfaces:
- Manual triggers for DWZ sync, DB backup, and backup purge
- Persisted run history (every cron + manual run, with full output)
- A live-streaming "tail" view of the in-progress run
- System health (DB ok, last cron tick per job, env-var presence)
- User management (list, role change, password reset, create/delete)

The user said "(super) admin." This codebase has only `ADMIN`/`ARBITER`/`VIEWER`. Rather than add a new enum value, the plan reuses `ADMIN` with one safety bit (`isSystemAdmin`) on the bootstrap account so other admins can't lock the original out.

---

## Architecture

### `JobRun` model (new)

The shared substrate for every job — cron and manual.

```prisma
model JobRun {
  id          String    @id @default(cuid())
  kind        String    // "DWZ_SYNC" | "DB_BACKUP" | "BACKUP_PURGE"
  trigger     String    // "MANUAL" | "CRON"
  status      String    // "RUNNING" | "SUCCESS" | "FAILED"
  startedAt   DateTime  @default(now())
  finishedAt  DateTime?
  output      String    @default("")        // appended by the job
  error       String?                       // top-level error message if any
  metadata    Json?                         // {playerCount, fileSize, deletedCount, …}
  triggeredById String?
  triggeredBy User?     @relation(fields: [triggeredById], references: [id], onDelete: SetNull)
  @@index([kind, startedAt])
  @@index([startedAt])
}
```

The `User` model gets `runs JobRun[]` and an `isSystemAdmin Boolean @default(false)` flag (used in Phase D for bootstrap-admin protection).

### Run orchestrator: `src/lib/jobs/runner.ts` (new)

```ts
runJob({ kind, trigger, triggeredById, work }: {
  kind: JobKind;
  trigger: "MANUAL" | "CRON";
  triggeredById?: string;
  work: (log: (line: string) => void) => Promise<{ metadata?: unknown }>;
}): Promise<JobRun>
```

- Creates the `JobRun` row with `status = "RUNNING"`.
- Passes a `log()` callback into `work`. Each call:
  - Appends to an in-memory ring buffer keyed by `jobRunId`
  - Emits a `data` event to a per-job `EventEmitter` (drives SSE)
  - Flushes to `JobRun.output` every 250ms (debounced) so the page-reload view also shows progress
- On `work` resolve: updates row to `SUCCESS`, stores `metadata`.
- On reject: status `FAILED`, `error = err.message`, full stack appended to output.
- Always closes the EventEmitter so SSE clients receive a terminator.

This function is the only thing that writes `JobRun.output` — keeps the contract simple.

### Live stream: `GET /api/admin/jobs/[id]/stream`

Server-Sent Events. On connect:
1. Send the current buffered output as one event (catch up).
2. If status is already terminal, send `{type:"end"}` and close.
3. Otherwise subscribe to the EventEmitter and forward each `log` event as `data: {line}\n\n`.
4. On status change to terminal, send `{type:"end", status, metadata}` and close.

Single-replica deployment makes the in-memory EventEmitter safe. Documented as such; would need Redis pub/sub if we go multi-replica.

### Auth gate

`requireAdmin()` helper in `src/lib/auth-helpers.ts` — alongside `requireAuth()` and `requireTournamentAccess()`. Returns 403 for non-ADMIN. All `/api/admin/**` routes use it. The dashboard pages under `/admin/**` resolve `await auth()` and `redirect("/")` if `role !== "ADMIN"` — same shape as existing dashboard pages.

### URL layout

```
/admin                        → redirects to /admin/jobs (default tab)
/admin/jobs                   → run history + manual trigger buttons
/admin/system                 → health summary
/admin/users                  → user table

/api/admin/jobs                       (GET — list runs, paginated)
/api/admin/jobs/[id]                  (GET — run detail w/ buffered output)
/api/admin/jobs/[id]/stream           (GET — SSE)
/api/admin/jobs/dwz-sync              (POST — trigger)
/api/admin/jobs/db-backup             (POST — trigger)
/api/admin/jobs/backup-purge          (POST — trigger)
/api/admin/system                     (GET — health JSON)
/api/admin/users                      (GET, POST)
/api/admin/users/[id]                 (GET, PATCH, DELETE)
/api/admin/users/[id]/reset-password  (POST)
```

---

## Phases (each shippable independently)

### Phase A — foundation (must merge first)

1. Migration `add_job_run_and_system_admin`:
   - Create `JobRun` table + indexes.
   - Add `isSystemAdmin Boolean @default(false)` to `User`.
2. `src/lib/jobs/runner.ts` — `runJob()` orchestrator with EventEmitter + debounced flush.
3. `src/lib/auth-helpers.ts` — `requireAdmin()`.
4. `src/lib/bootstrap-admin.ts` — set `isSystemAdmin: true` on the bootstrap account (idempotent, also patches existing bootstrap admin matched by `ADMIN_EMAIL`).
5. Tests:
   - `src/lib/jobs/__tests__/runner.test.ts` — happy path, error path, output appended in order, status transitions, debounced flush boundary.
   - `src/lib/__tests__/auth-helpers.test.ts` — `requireAdmin` accepts ADMIN, 403s ARBITER/VIEWER.

### Phase B — manual triggers + history UI (the explicit request)

1. **Wire the three jobs through `runJob`:**
   - `src/lib/rating-lists/dwz-cron.ts` — wrap the cron callback in `runJob({ kind: "DWZ_SYNC", trigger: "CRON", … })`.
   - `src/lib/backup-purge-cron.ts` — same wrap.
   - The existing `POST /api/rating-lists/dwz-sync` becomes a thin shim that delegates to `POST /api/admin/jobs/dwz-sync` (or both call the same handler) so the URL doesn't 404 for anyone who has bookmarked it.
2. **DB backup module** — `src/lib/jobs/db-backup.ts`:
   - `runDbBackup(log)` — spawns `pg_dump $DATABASE_URL | gzip > /backups/openpairing2_<ts>.sql.gz` via Node `child_process.spawn`, pipes both streams' output line-by-line into `log()`, returns `{ filename, sizeBytes }`.
   - The app container needs `pg_dump`. **Dockerfile change:** add `RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client && rm -rf /var/lib/apt/lists/*` to the `runner` stage.
   - **docker-compose.yml** — mount the `db_backups` volume into the app service the same way it's mounted in `db-backup`: `- db_backups:/backups`.
3. **API routes** under `/api/admin/jobs/*`:
   - `POST .../dwz-sync` → `runJob` → existing `syncDwzRatingList()` adapted to take a `log` callback and call it where the current `console.log` lines fire.
   - `POST .../db-backup` → `runDbBackup`.
   - `POST .../backup-purge` → factor `purgeOldBackups()` out of `backup-purge-cron.ts` so both cron and manual share the same body.
   - `GET .../jobs` and `GET .../jobs/[id]` and `GET .../jobs/[id]/stream`.
4. **Pages and components:**
   - `src/app/(dashboard)/admin/layout.tsx` — server-side `await auth()` + `role !== "ADMIN"` redirect; renders a small admin tab strip (Jobs / System / Users).
   - `src/app/(dashboard)/admin/jobs/page.tsx` — server component lists last 50 runs via Prisma directly (no API call). Three trigger buttons at the top.
   - `src/components/admin/job-run-row.tsx` — expandable row; opens an SSE-driven `<JobRunOutput>` if `status === "RUNNING"`, otherwise renders the persisted `output` blob.
   - Navbar gets a conditional "Admin" link visible only when `session.user.role === "ADMIN"`.
5. **i18n** — keys for buttons, status labels, error messages in `messages/de.json` and `messages/en.json`.
6. **Tests:**
   - `src/lib/jobs/__tests__/db-backup.test.ts` — mocks `child_process.spawn`, asserts the env, command, and that lines flow through `log`.
   - `src/app/api/admin/jobs/__tests__/trigger.test.ts` — auth gate (ARBITER blocked, ADMIN allowed), creates a `JobRun` row, returns the id.
   - `src/app/api/admin/jobs/__tests__/stream.test.ts` — SSE catch-up + live append + terminal close.
   - One e2e-ish test against real Postgres: trigger backup-purge with a seeded stale `TournamentBackup`, verify the row is gone and the `JobRun` is `SUCCESS`.

### Phase C — system info

1. `GET /api/admin/system`:
   - DB connectivity via `db.$queryRaw\`SELECT 1\``.
   - `_prisma_migrations` last applied row.
   - For each cron kind: latest `JobRun.startedAt` per kind + status (so the UI can flag "DWZ sync hasn't run in 8 days").
   - Env-var presence (boolean only — no values): `DATABASE_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `DWZ_SYNC_ENABLED`, `ADMIN_EMAIL`.
2. `src/app/(dashboard)/admin/system/page.tsx` — server component, single fetch.

### Phase D — user management (largest; shippable after A–C)

1. **Routes:**
   - `GET /api/admin/users` — list with id/email/name/role/isSystemAdmin/createdAt.
   - `POST /api/admin/users` — create with email/name/role/initialPassword (or auto-generated).
   - `PATCH /api/admin/users/[id]` — change name/role. Reject `role` change if target `isSystemAdmin === true` OR target is the caller themselves (no self-demotion). Reject demoting the last ADMIN.
   - `DELETE /api/admin/users/[id]` — Reject if target `isSystemAdmin` or target is caller. Cascade implications need investigation: `Tournament.userId` relation has no cascade — deletion would foreign-key fail on owners. Plan: refuse delete if owns tournaments; first reassign or transfer.
   - `POST /api/admin/users/[id]/reset-password` — issues a one-time temp password (write hash, return temp value once); admin pastes/sends it to the user.
2. **Page:** `src/app/(dashboard)/admin/users/page.tsx` — table + "Add user" dialog + per-row "Change role" / "Reset password" / "Delete" actions, using existing shadcn Dialog / AlertDialog primitives.
3. **Tests:**
   - Authorization — ARBITER cannot list/edit; ADMIN can.
   - Cannot demote self.
   - Cannot demote/delete `isSystemAdmin`.
   - Cannot demote the last remaining ADMIN.
   - Reset password returns the temp value once; subsequent GET on the user does not include it.

---

## Files modified / created

**Phase A:**
- `prisma/migrations/<ts>_add_job_run_and_system_admin/migration.sql` (new)
- `prisma/schema.prisma` (additions)
- `src/lib/jobs/runner.ts` (new)
- `src/lib/auth-helpers.ts` (add `requireAdmin`)
- `src/lib/bootstrap-admin.ts` (set `isSystemAdmin`)
- `src/lib/jobs/__tests__/runner.test.ts` (new)
- `src/lib/__tests__/auth-helpers.test.ts` (extend or new)

**Phase B:**
- `Dockerfile` (install postgresql-client in runner stage)
- `docker-compose.yml` (mount `db_backups` into app service)
- `src/lib/rating-lists/dwz-sync.ts` (accept optional `log` callback)
- `src/lib/rating-lists/dwz-cron.ts` (wrap in `runJob`)
- `src/lib/backup-purge-cron.ts` (extract `purgeOldBackups`, wrap)
- `src/lib/jobs/db-backup.ts` (new)
- `src/app/api/admin/jobs/route.ts` (GET list)
- `src/app/api/admin/jobs/[id]/route.ts` (GET detail)
- `src/app/api/admin/jobs/[id]/stream/route.ts` (SSE)
- `src/app/api/admin/jobs/dwz-sync/route.ts` (new)
- `src/app/api/admin/jobs/db-backup/route.ts` (new)
- `src/app/api/admin/jobs/backup-purge/route.ts` (new)
- `src/app/(dashboard)/admin/layout.tsx` (new)
- `src/app/(dashboard)/admin/page.tsx` (new — redirects to /admin/jobs)
- `src/app/(dashboard)/admin/jobs/page.tsx` (new)
- `src/components/admin/admin-tabs.tsx` (new)
- `src/components/admin/job-run-row.tsx` (new)
- `src/components/admin/trigger-buttons.tsx` (new)
- `src/components/nav/navbar.tsx` (conditional "Admin" link)
- `messages/{en,de}.json` (i18n keys)
- Tests under `src/lib/jobs/__tests__/`, `src/app/api/admin/jobs/__tests__/`

**Phase C:**
- `src/app/api/admin/system/route.ts` (new)
- `src/app/(dashboard)/admin/system/page.tsx` (new)

**Phase D:**
- `src/app/api/admin/users/route.ts`
- `src/app/api/admin/users/[id]/route.ts`
- `src/app/api/admin/users/[id]/reset-password/route.ts`
- `src/app/(dashboard)/admin/users/page.tsx`
- `src/components/admin/user-table.tsx`
- Tests for each route

---

## Verification

### Phase A
- `npx vitest run src/lib/jobs src/lib/__tests__/auth-helpers` — all green.
- `npx prisma migrate dev` — applies cleanly.
- Restart dev server — bootstrap admin now has `isSystemAdmin: true` (verified via psql).

### Phase B
- Sign in as ADMIN, navigate to `/admin/jobs` — see three buttons + empty history.
- Click "Run DWZ sync." Row shows status RUNNING with live-tail output. After ~30s, status flips to SUCCESS, metadata shows playerCount.
- Reload the page mid-run — output catches up via the persisted blob, then continues live.
- Sign in as ARBITER — `/admin` redirects, navbar has no Admin link, all `/api/admin/**` return 403.
- Click "Run DB backup" — `/backups` volume now contains a fresh `.sql.gz`. `gunzip -t` against it succeeds.
- Click "Run backup purge" with no eligible rows — completes immediately with `metadata.deletedCount = 0`.
- Cron tick of DWZ sync (force by `npx tsx -e 'await syncDwzRatingList()'` or shorter cron expression in dev) creates a `JobRun` with `trigger = "CRON"` — visible in the same history view.

### Phase C
- `/admin/system` shows DB ok, last cron tick timestamps match `JobRun` rows, env-var presence map matches the running container.

### Phase D
- ADMIN can list/create/edit/delete users.
- Demoting self → 400 with reason.
- Demoting `isSystemAdmin` → 400.
- Deleting a user who owns tournaments → 400 with the offending tournament IDs.
- Reset password returns a temporary string once; the new password works for sign-in.

---

## Risks / open questions

- **Multi-replica**: in-memory EventEmitter for SSE is single-instance. Either keep deployment single-replica (current state) or note that multi-replica needs Redis pub/sub before SSE works correctly.
- **`pg_dump` version skew**: app's `postgresql-client` should match the server's PG 16. The Trixie base provides PG 17 client by default, which can dump PG 16 fine, but if Postgres ever upgrades the client must follow. Pin via `postgresql-client-16` for safety.
- **Backup file size**: dev DB is small; prod is ~30 MB compressed. Keeping in `/backups` volume is fine. Listing/deleting old backups from the UI is out of scope — the existing `find -mtime +30 -delete` in `db-backup.sh` plus the volume retention covers it.
- **Output column unbounded growth**: most jobs log <50 lines. A misbehaving job could blow up the `output` column. Acceptable for now; add a 1 MB cap if it ever bites.
- **User management role gate**: the plan requires ADMIN to manage users, but two co-existing ADMINs can fight (each demote the other simultaneously). Last-ADMIN check + self-demote check covers most cases; race conditions need a transaction. Worth flagging in the Phase D PR.
