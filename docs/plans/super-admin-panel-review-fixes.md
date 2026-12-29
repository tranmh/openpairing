# Super-admin panel — review fixes

Follow-up to the four-commit admin-panel work (`49ea962` → `7e7f170` → `e5ff9a4` → `95607f3`). Self-review surfaces four real defects; this plan TDDs them in one focused commit.

## Issues

### 1. `pg_dump | gzip` silently swallows pg_dump errors

`src/lib/jobs/db-backup.ts:45` invokes `bash -c "pg_dump … | gzip -c > FILE"`. With the default bash pipeline semantics, the exit code is **gzip's**, not pg_dump's. If pg_dump fails (bad URL, FATAL: too many connections, network blip mid-stream) but gzip exits 0 because it successfully compressed the partial output it received, the route reports SUCCESS and writes a corrupt `.sql.gz`. The whole point of the manual-backup button is the operator's confidence — silent corruption is unacceptable.

**Fix**: prefix the command with `set -o pipefail`.

**Test**: extend `src/lib/jobs/__tests__/db-backup.test.ts` so the spawn mock asserts the bash invocation contains `pipefail`. (The unit test can't actually exercise pipefail since it mocks `spawn`, but it can pin the contract.)

### 2. SSE 'line' events emit raw lines; persisted output has timestamps → format snap when row transitions to terminal

`src/lib/jobs/runner.ts:75-81`:

```ts
const log = (line: string) => {
  const ts = new Date().toISOString();
  const formatted = `[${ts}] ${line}\n`;
  buffers.set(id, (buffers.get(id) ?? "") + formatted);  // persisted: timestamped
  emitter.emit("line", line);                            // SSE: raw
  scheduleFlush();
};
```

When the user opens an in-progress run, the initial `snapshot` event sends the timestamped buffer; subsequent `line` events arrive without timestamps. The `<pre>` shows mixed format. Once the run hits SUCCESS, the React component refetches `/api/admin/jobs/[id]` (see issue 3) and replaces the mixed-format display with the fully-timestamped DB version, giving a visual snap.

**Fix**: emit the formatted line over SSE so live and persisted formats match.

**Test**: `runner.test.ts` already has a "log() lines are forwarded to the EventEmitter for SSE" case — extend it to assert the emitted line **starts with `[` and a date-like prefix**, not just the raw text. Then loosen the test's exact-match assertion accordingly.

### 3. JobRunRow refetches the persisted output every time SSE flips status

`src/components/admin/job-run-row.tsx:43-87` — useEffect deps include `liveStatus`. When the SSE `end` event fires and the handler calls `setLiveStatus(data.status)`, the effect re-runs, hits the `liveStatus !== "RUNNING"` branch, and fetches `/api/admin/jobs/[id]`. The fetched output **overwrites** what was just streamed.

In the typical case the persisted output is identical to what was streamed (runner writes the full buffer on terminal), so the user notices only a brief network hit + format snap (issue 2). But it's a wasted round-trip and any future change that diverges live vs. persisted output (e.g., trimming) becomes a confusing flicker.

**Fix**: capture initial status into a ref so the effect's branch decision is based on what the row was when it was first opened, not on the live-updated status. Drop `liveStatus` from the dep array.

**Test**: no React-component test infra in this repo (no `@testing-library/react` configured) — verifying this requires either standing up `@testing-library/react` (scope creep) or manual verification. **Skip the test for this issue and note it in the commit message**; rely on the simplicity of the code change for safety.

### 4. `BACKUP_DIR` is not created if missing

`src/lib/jobs/db-backup.ts:39` writes to `${BACKUP_DIR}/${filename}`. In prod, the docker volume mount creates `/backups`. In dev (no docker), `/backups` doesn't exist; bash's `> "${path}"` fails with "No such file or directory". The error message in the JobRun output is cryptic for an operator who just wanted to test the button locally.

**Fix**: `mkdirSync(BACKUP_DIR, { recursive: true })` at the top of `runDbBackup` before spawning bash.

**Test**: `db-backup.test.ts` mock `mkdirSync`; assert it's called with `BACKUP_DIR` and `{ recursive: true }`.

## Out of scope (noted, not fixed here)

- **`pg_dump` version pinning** — Dockerfile installs the meta `postgresql-client` package (Trixie pulls 17). The DB is Postgres 16. Newer client can dump older server (officially supported), so this is fine today. If Postgres ever upgrades, pin via `postgresql-client-NN`.
- **Legacy `/api/rating-lists/dwz-sync` route** still exists and bypasses the JobRun history. Keep it for any callers that have bookmarked the URL; the new `/api/admin/jobs/dwz-sync` is the canonical UI path.
- **No SSE route handler test** — exercising `/api/admin/jobs/[id]/stream` requires HTTP plumbing that the existing test setup doesn't expose. The unit-tested runner + the unit-tested catch-up-vs-live decision in the route are enough confidence for the manual-trigger path.

## Implementation order

1. Add the four failing tests (issues 1, 2, 4 — three test changes; issue 3 has no test).
2. Fix `runner.ts` (emit formatted line) and verify test 2 turns green.
3. Fix `db-backup.ts` (`pipefail` + `mkdirSync`) and verify tests 1 and 4 turn green.
4. Refactor `JobRunRow` (initial-status ref). Manual smoke note in the commit.
5. Run full non-e2e suite + typecheck.

## Verification

- `npx vitest run src/lib/jobs src/components` — all green.
- Manually expand a freshly-triggered DWZ sync row in `/admin/jobs`; lines stream with timestamps; on transition to SUCCESS, no visible reload, no extra HTTP fetch in the network tab.
- Trigger DB backup with `BACKUP_DIR=/tmp/op-backups` set in dev (or unset on a box without `/backups`); succeeds with the directory auto-created.
- Force pg_dump to fail (`DATABASE_URL` pointing at unreachable host, or `--invalid-flag` injected for a one-off test) and verify the JobRun row ends FAILED, not SUCCESS, with the pg_dump error in the output.
