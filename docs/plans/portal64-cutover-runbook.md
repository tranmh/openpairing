# Portal64 cutover & decommission runbook (WP7)

> Operational companion to `portal64-legacy-dwz-migration.md`. Execute
> top-to-bottom once WP1–WP6 are merged and deployed. Every step is
> idempotent or explicitly marked irreversible.

## Preconditions (verify, don't assume)

- [ ] openpairing2 deploy contains the `Legacy*` tables (migration
      `add_portal64_legacy_tables` applied — check `_prisma_migrations`).
- [ ] Daily Wertungsportal DWZ sync green for ≥3 consecutive days
      (Admin → Jobs).
- [ ] The ETL has been rehearsed end-to-end against a **staging** Postgres
      with the real dump (`scripts/import-portal64-dump.ts` report shows
      acceptable residue counts — see §2).

## 1. Freeze the legacy system

1. Stop the SCP import cron on the `portal64api` host (it re-imports dumps;
   a mid-freeze import would fork history).
2. Take the **final** MySQL dump of both databases:
   `mysqldump --single-transaction --routines mvdsb > mvdsb-final.sql`
   `mysqldump --single-transaction --routines portal64_bdw > portal64_bdw-final.sql`
3. Checksum + archive both files to cold storage (two locations). These are
   the permanent system-of-record for pre-2026 raw data. **Irreversible
   dependency:** every later step assumes this dump exists.

## 2. Load production data (WP1/WP2 execution)

0. **Host prep** (the prod box is small — 4 GB RAM, tight disk):
   - Reclaim disk first: prune old `db_backups` volume files and
     `docker system df` reclaimable images. Post-import the DB grows by
     ~4-6 GB and nightly dumps grow ~3-4× — lower `BACKUP_RETENTION_DAYS`
     accordingly (30 → 7) or the disk fills within a month.
   - Take an explicit pre-import backup: `pg_dump | gzip`, gunzip-test it.
   - If the host can't fit a MariaDB restore (it can't, as of 2026-08),
     restore on a workstation instead and run the ETL there against prod
     through an SSH tunnel (`ssh -N -L 5433:127.0.0.1:5432 …` — the tunnel
     endpoint is localhost, which satisfies the script's guard). Before
     EVERY invocation, verify the target really is prod (e.g.
     `select count(*) from "MilestoneCrossing"` matches prod's count).
1. Restore the final dump into a throwaway MariaDB. Required server flags:
   `--lower-case-table-names=1` (the dump's `tournamentMaster` vs. the
   script's lowercase queries), `--max-allowed-packet=1G`,
   `--wait-timeout=86400`; add `--innodb-flush-log-at-trx-commit=0
   --innodb-doublewrite=0 --skip-log-bin` for a 2-4× faster restore.
   After restoring: `SHOW INDEX FROM results;` — if `idGame` is not a
   leading index column, `CREATE INDEX ix_results_idgame ON
   results(idGame);` (the games stage does ~1000 range queries against it).
2. `npm i -D mysql2` on the host (dev-only dependency, not committed).
3. Set `LEGACY_MYSQL_URL_MVDSB` / `LEGACY_MYSQL_URL_BDW`, run
   `npx tsx scripts/import-portal64-dump.ts` against the **production**
   `DATABASE_URL` in a maintenance window. Run stage-by-stage with
   `--only=` so an interruption costs one stage, not the run (there is no
   persisted cursor — an interrupted stage restarts from row 0):
   `persons` → `tournaments` → `evaluations` → `memberships` → `flatten`,
   and `games` LAST (biggest stage, only feeds the archive game lists —
   deferrable to a second window). Capture each report with
   `> report-<stage>.txt 2>&1`, NOT `| tee` — the script's `process.exit`
   can truncate piped stdout. The script takes the cross-process sync
   lease (`SyncLease` row), so the 03:00 sync queues behind it.
4. Review the printed report: imported / skipped / Datenschutz-excluded /
   no-PKZ residue / same-day collisions. Gate: the source-derived numbers
   (read / mapped / skipped / residues) must match the staging rehearsal
   **exactly** (same dumps ⇒ same numbers; only `inserted` may differ, and
   only if a run was interrupted and resumed). If not, STOP — investigate
   before the backfills.
5. `VACUUM ANALYZE` the grown tables (`Legacy*`, `RatingHistorySnapshot`)
   — autovacuum lags far behind a 0 → millions load and the backfills
   pick their plans from stale stats. In a dockerized Postgres use
   `VACUUM (ANALYZE, PARALLEL 0)` — parallel vacuum workers exhaust the
   container's default 64 MB /dev/shm.
6. Run the derivation backfills (exact commands are printed by the ETL
   report): percentile snapshots **with `{"recompute": true}`** (months
   computed before the import are stale and must be rebuilt, not
   skipped), then milestone crossings (self-correcting upsert — the
   pre-import 2026 placeholder rows are corrected in place because the
   flatten bridges legacy PKZ onto the same modern subject keys). Both
   need a real `work_mem`: the milestone aggregate spills through the
   4 MB default into 16 disk partitions (>1.5 h observed; 91 s with
   256 MB). Trigger via a session with
   `?options=-c%20work_mem%3D256MB` in the connection string, or from
   inside the host — never through Cloudflare (its ~100 s origin timeout
   kills the response; the job itself keeps running server-side and is
   visible under Admin → Jobs). Do NOT restart/redeploy the app while
   one runs — the startup reaper marks RUNNING JobRuns as FAILED and the
   in-request work dies with the process. Serialize against the app's
   crons: go through the admin routes (they hold the sync lease), or
   wrap direct lib calls in `withRatingListSyncLock` — a bare lib call
   races the startup catch-ups and the 03:00 sync.
7. Spot-check in the UI: a known veteran player's public profile shows a
   career curve back to ~2012; the DWZ archive lists a known 2013
   tournament with correct evaluations.

## 3. Repoint consumers (clean break — no aliases)

- [ ] MCP clients (Claude configs etc.): swap `portal64gomcp` stdio/HTTP
      config for openpairing2's `/api/mcp` endpoint.
- [ ] Any personal scripts hitting `portal64api` `/api/v1/*`: repoint to
      the equivalents (players/clubs search + rankings under
      `/api/public/...`, archive under `/api/public/dwz-archive/...`).
- [ ] kader-planung / somatogramm consumers: rankings CSV/JSON exports and
      percentile-map pages (no CSV-format compatibility — clean break).

## 4. Decommission (irreversible; do in this order)

1. `portal64gomcp`: stop service, disable unit/container.
2. `portal64api`: stop service + Redis; disable units.
3. `portal64godwz`: stop service if running anywhere.
4. MySQL: stop, snapshot the data directory once more (belt-and-braces),
   then remove from the host.
5. Archive all three GitHub repos read-only (Settings → Archive). Add a
   final README pointer to openpairing2 + this runbook.
6. Remove DNS/reverse-proxy entries for the old services.

## 5. Post-cutover watch (first two weeks)

- Daily: DWZ sync job green; no error spike in openpairing2 logs mentioning
  `legacy` or `dwz-archive`.
- The ETL is re-runnable against the archived dump at any time (idempotent,
  `ON CONFLICT DO NOTHING`) if a gap is discovered.

## Rollback

There is no rollback of the decommission itself (that's why the final dump
is archived twice). Data-level rollback of the load:

1. `TRUNCATE` the five `Legacy*` tables.
2. `DELETE FROM "RatingHistorySnapshot" WHERE "type" = 'DWZ' AND
   "validityPeriod" IS NULL;` — legacy snapshots are exactly the
   NULL-`validityPeriod` DWZ rows (flatten-history.ts never sets one; every
   modern import does). Do NOT cut by date: legacy evaluations run past the
   first modern import, so a date predicate both misses legacy rows and
   endangers modern ones.
3. Delete the derived rows, then re-run both backfills — without this the
   percentile month-gate and the milestone upsert guard would see the stale
   rows as already-correct:
   `DELETE FROM "PercentileSnapshot" WHERE "type" = 'DWZ';`
   `DELETE FROM "MilestoneCrossing" WHERE "type" = 'DWZ';`
   then percentiles (plain run is fine after the delete), then milestones.
