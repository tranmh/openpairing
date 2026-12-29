# FIDE Elo rating-list auto-sync (parity with DWZ)

## Context

The DWZ (German national) rating list is fully automated: a weekly cron downloads `dwz.svw.info/...LV-0-csv_v2.zip`, streams the CSV in batches, atomically swaps the visible list, and recovers from partial imports. FIDE Elo (international) is currently only **half** wired:

- ✅ Schema, enum (`FIDE_STANDARD | FIDE_RAPID | FIDE_BLITZ`), partial unique index `(ratingListId, fideId)`, parser, manual upload UI, and `update-ratings` matching all already work.
- ❌ No cron, no streaming parser, no two-pass sync orchestrator, no manual-trigger admin route, no tests, no real-world fixtures, no concurrency safeguard against running alongside DWZ.

This plan closes the gap so FIDE auto-syncs with the same operational profile as DWZ.

**Why this is OOM-sensitive.** We have prior incidents on the 1 GB production container:
- DWZ ~98k-entry list previously OOM'd (documented in `dwz-sync.ts:21-27`); fixed by the two-pass streaming refactor.
- FIDE Standard is **~400k entries (~80 MB compressed XML)** — 4× DWZ. The current in-memory `parseFideXml` would peak at **~300–500 MB** including the fast-xml-parser DOM. Even if each sync individually fits in 1 GB, **two concurrent syncs (DWZ + FIDE) would not.**
- Concurrent runs are realistic today: DWZ cron is weekly Thu 05:00, but startup catch-up + admin manual triggers + the new FIDE flow can collide at any time.

So this plan must (a) make FIDE itself memory-safe via streaming, **and** (b) prevent DWZ and FIDE from running at the same time.

**Confirmed design choices (from this conversation):**
- Cron auto-syncs **FIDE_STANDARD only** by default; Rapid/Blitz opt-in via `FIDE_SYNC_TYPES` env (still manually importable via existing UI).
- **Swap `http://` → `https://`** on `FIDE_URLS` in this PR.
- **Single `FIDE_SYNC` JobRun kind** with `metadata.fideListType` discriminator (mirrors `DWZ_SYNC`).

**No DB migration needed.** `RatingListType` already has the three FIDE values; `(ratingListId, fideId)` partial unique index already shipped in `20260425151452_*`. State this proactively in the PR per CLAUDE.md.

## Plan

### 0. Mutual-exclusion lock for all rating-list syncs — `src/lib/rating-lists/sync-lock.ts` (new)

**Purpose:** prevent any two rating-list sync runs (DWZ ↔ FIDE, or two FIDE types, or any of those vs. a manual trigger) from being in-flight at the same time. Single-process Node mutexes are not enough because Next.js dev mode and prod often have multiple workers; a Postgres advisory lock is the right primitive — no new tables, auto-released on connection close (so a crashed sync doesn't strand the lock), works across processes.

```ts
// Single shared lock key for the whole "rating list sync" group.
// Any sync (DWZ_SYNC or FIDE_SYNC, any list type) acquires this same key,
// so at most one is ever in-flight regardless of trigger.
const RATING_LIST_SYNC_LOCK_KEY = 0x4f50_5253; // arbitrary 32-bit constant

export async function withRatingListSyncLock<T>(
  label: string,
  log: (line: string) => void,
  fn: () => Promise<T>,
): Promise<{ ran: true; result: T } | { ran: false; reason: "locked" }> {
  // pg_try_advisory_lock returns immediately; non-blocking by design.
  // We do NOT want to queue — if another sync is running, skip this tick;
  // the next cron firing (or manual retry) will pick up.
  const [{ pg_try_advisory_lock: acquired }] = await db.$queryRaw<
    [{ pg_try_advisory_lock: boolean }]
  >`SELECT pg_try_advisory_lock(${RATING_LIST_SYNC_LOCK_KEY})`;

  if (!acquired) {
    log(`[${label}] Another rating-list sync is in progress; skipping this run.`);
    return { ran: false, reason: "locked" };
  }
  try {
    const result = await fn();
    return { ran: true, result };
  } finally {
    await db.$queryRaw`SELECT pg_advisory_unlock(${RATING_LIST_SYNC_LOCK_KEY})`;
  }
}
```

**Wiring:**
- `syncDwzRatingList()` — wrap the body in `withRatingListSyncLock("DWZ Sync", log, ...)`. If `ran: false`, return `{ playerCount: 0, validityPeriod: null, skipped: true }` — same skipped-shape consumers already understand.
- `syncFideRatingList()` (new) — same wrapper.
- The lock spans the **fetch + parse + insert** so even download time blocks the other sync. Acceptable: DWZ download is ~30 s, FIDE Standard ~60 s; cron schedules are far apart, real collisions are rare.

**Belt-and-suspenders — staggered cron schedules:**
- DWZ: keep `0 5 * * 4` (Thu 05:00 Europe/Berlin).
- FIDE Standard: `0 5 2 * *` (day 2 of month, 05:00 Europe/Berlin). FIDE publishes on the 1st; day 2 gives a buffer.
- Day-2 of any given month rarely lands on Thursday; even if it does, the advisory lock guarantees one waits/skips. Document both layers in the cron files so future maintainers don't drop one of them.

**Tests** — `src/lib/rating-lists/__tests__/sync-lock.test.ts`:
- Two concurrent `withRatingListSyncLock` calls against a real test DB (or a mocked `$queryRaw` that returns `false` on the second attempt): first runs, second returns `{ ran: false, reason: "locked" }`.
- Lock released after the inner fn throws (assert second call succeeds after the first rejects).
- Lock released after success.

### 1. Streaming parser refactor — `src/lib/rating-lists/fide-parser.ts`

Mirror `dwz-parser.ts`'s shape:

- **New** `sniffFideValidityPeriod(buffer: Buffer): Promise<string | null>` — open the ZIP, stream-decode just the XML root attributes (e.g. `<playerslist period="2026-05">`), abort as soon as the period is captured. Cheap pass that lets the sync skip when the period is already imported.
- **New** `parseFideZipStream(buffer: Buffer, onBatch: FideOnBatch, opts?: { batchSize?: number }): Promise<{ playerCount: number; validityPeriod: string | null }>` — pipe the inflated XML through a SAX parser (`saxes` — already MIT-licensed, ~10 KB, no transitive deps; "don't reinvent the wheel" per memory). On every closed `<player>` element: build a `ParsedRatingEntry`, push to buffer, flush via `onBatch` at `batchSize` (default 1000). Match field set already produced by current parser (`name, title, rating, fideId, birthDate, federation, sex, kFactor`).
- **Keep** `parseFideXml(xml: string): FideParseResult` (synchronous, full-DOM) for unit tests against small fixtures — same signature, same return shape.
- **Keep** `fetchAndParseFideList()` and `parseFideZip()` for backward compat with `/api/rating-lists/route.ts` (existing manual-upload path); internally re-implement on top of the streaming parser so we don't keep two divergent code paths.
- Use `XMLParser` only as the one-shot helper for `parseFideXml`; the streaming path uses `saxes`.

### 2. Sync orchestrator — `src/lib/rating-lists/fide-sync.ts` (new)

Exact structural copy of `dwz-sync.ts`:

```ts
export async function syncFideRatingList(
  type: FideListType,                     // FIDE_STANDARD | FIDE_RAPID | FIDE_BLITZ
  log: (line: string) => void = console.log,
  force: boolean = false,
): Promise<{ playerCount: number; validityPeriod: string | null; skipped: boolean }>
```

Steps mirror DWZ:
1. Fetch ZIP from `process.env[`FIDE_SYNC_URL_${type}`] || FIDE_URLS[type]` with 60s timeout.
2. `sniffFideValidityPeriod(buffer)` → cheap period probe.
3. Find existing `RatingList` matching `{ type, validityPeriod }`:
   - `playerCount > 0 && !force` → skip.
   - `playerCount > 0 && force` → re-import into the same row.
   - `playerCount === 0` → resume into the partial row.
   - missing → create new row with `playerCount: 0`.
4. `parseFideZipStream` with `onBatch` calling `insertEntriesInBatches(ratingList.id, batch)` (idempotent via existing `skipDuplicates: true` + partial unique index on `(ratingListId, fideId)`).
5. Guard: `playerCount === 0` after streaming → throw (refuse silent corruption — same guard as `dwz-sync.ts:110-114`).
6. Update `playerCount` on the row.
7. `db.ratingList.deleteMany({ where: { type, id: { not: ratingList.id } } })` — **per-type** delete so syncing FIDE_RAPID doesn't wipe FIDE_STANDARD.

Reuses existing `insertEntriesInBatches()` from `batch-insert.ts` and `upsertRatingList`-style branching from `import-list.ts` patterns (don't extract a shared helper unless duplication exceeds three lines — per CLAUDE.md, prefer concrete copies over premature abstraction).

### 3. Cron + startup sync — `src/lib/rating-lists/fide-cron.ts` (new) + `src/instrumentation.ts`

Mirror `dwz-cron.ts`:

- `0 5 2 * *` (day 2 of every month, 05:00 Europe/Berlin) — FIDE typically publishes on the 1st; day 2 gives a buffer.
- `FIDE_SYNC_ENABLED=true` env gate.
- `FIDE_SYNC_TYPES` env (comma-separated subset of `STANDARD,RAPID,BLITZ`; default `STANDARD`).
- For each enabled type, call `runJob({ kind: "FIDE_SYNC", trigger: "CRON", work: ..., metadata: { fideListType: type } })`.
- Stale threshold for startup catch-up: **35 days** (FIDE is monthly, not weekly).
- Hot-reload protection: single module-level `Cron` instance, same as DWZ.
- On failure: `notifyAdmin({ category: "IMPORT_FAILED", fingerprintKey: `fide-sync-cron-${type}`, ... })`.

`instrumentation.ts:12-15` — add a parallel block:

```ts
if (process.env.FIDE_SYNC_ENABLED === "true") {
  const { startFideSyncCron } = await import("@/lib/rating-lists/fide-cron");
  startFideSyncCron();
}
```

### 4. Admin manual-trigger route — `src/app/api/rating-lists/fide-sync/route.ts` (new)

Mirror `src/app/api/rating-lists/dwz-sync/route.ts`:

- `POST` only, `requireAdmin()` (same auth helper DWZ uses).
- Body: `{ type: "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ", force?: boolean }` validated via Zod.
- Calls `syncFideRatingList(type, log, force)`, returns `{ playerCount, validityPeriod, skipped }`.
- Errors via `next-intl` `getTranslations("common")` (per CLAUDE.md i18n rule).

### 5. Constants update — `src/lib/rating-lists/constants.ts`

- Swap all three `FIDE_URLS` to `https://`.
- Add `FIDE_LIST_TYPES = ["FIDE_STANDARD", "FIDE_RAPID", "FIDE_BLITZ"] as const` for `FIDE_SYNC_TYPES` parsing.

### 6. UI — `src/components/rating-list/fide-import.tsx` + `rating-list-table.tsx`

- Add a "Last synced" column / badge per row (already shows `validityPeriod` and `importedAt`; just label them clearly with new i18n keys).
- Add "Resync now" button per FIDE row, admin-only, calling `POST /api/rating-lists/fide-sync` with the row's type. Show a spinner; on success call existing `onImported()` to refresh the list.
- No new component file — extend the existing two.

### 7. i18n — `messages/{de,en}.json` under `ratingList`

New keys mirroring DWZ analogs: `fideSyncRunning`, `fideSyncFailed`, `fideSyncSkipped`, `fideLastSynced`, `fideResyncNow`, `fideResyncConfirm`, plus a `JobRun` history label `jobKind.FIDE_SYNC`. DE + EN parity enforced by the existing key-parity vitest (per CLAUDE.md).

### 8. Tests (TDD — red first, per memory `feedback_tdd.md`)

Co-located under `src/lib/rating-lists/__tests__/`:

- **`fide-parser.test.ts` (new)** — `parseFideXml` edge cases against crafted XML strings:
  - missing `<fideid>` (must skip or null-out per current behavior — match DWZ semantics).
  - unrated entries (`rating === 0` or absent → skipped).
  - all FIDE titles incl. `CM, WCM, AGM, NM` plus blank.
  - `<k>` k-factor variants (`"10"`, `"20"`, `"40"`, missing).
  - `<birthday>` malformed / missing / `0000` (year-only extraction).
  - validity period as XML attribute (`period="..."`) **and** as child element (`<period>`).
  - female/male `<sex>` and missing.
- **`fide-parser-stream.test.ts` (new)** — `parseFideZipStream`:
  - emits batches of correct size; final flush smaller than batchSize.
  - peak buffered entries ≤ `batchSize` (assert via instrumented `onBatch`).
  - malformed XML mid-stream → rejects without partial DB write (orchestrator guarantees rollback via `playerCount=0` sentinel).
  - validity-period attribute extracted before any `<player>` is emitted (so `sniffFideValidityPeriod` can short-circuit).
- **`fide-sync.test.ts` (new)** — orchestrator with mocked `db` + mocked parser:
  - skip when period already imported (`playerCount > 0`).
  - resume into existing row when `playerCount === 0` (no delete fires).
  - create-new when no matching row.
  - 0-entry parse → throws, no `playerCount` update.
  - per-type isolation: importing FIDE_RAPID does **not** delete FIDE_STANDARD rows.
  - `force: true` re-imports even when period matches.
- **`fide-cron.test.ts` (new)**:
  - cron registration is a no-op when `FIDE_SYNC_ENABLED !== "true"`.
  - hot-reload protection: calling `startFideSyncCron()` twice creates one job.
  - `FIDE_SYNC_TYPES` parsing: default `STANDARD`, `"STANDARD,RAPID"` enables two, invalid value throws.
  - startup catch-up triggers when latest `FIDE_STANDARD` row is `> 35 days` old.

### 9. Real-world fixtures — `src/lib/rating-lists/__tests__/fixtures/real/fide/`

Per CLAUDE.md (`__tests__/fixtures/real/<producer>/`):

- `standard_rating_list_xml.zip` — truncated to ~100 entries from a real FIDE export (keeps the binary small enough to commit).
- `blitz_rating_list_xml.zip` — full small list (Blitz is the smallest).
- `expectations.json` — `{ playerCount, validityPeriod, sampledFideIds: [...] }` for smoke assertions.
- `README.md` — source URL (`https://ratings.fide.com/download/standard_rating_list_xml.zip`), download date, truncation method (`xmlstarlet sel ... | head -100`).

One parametrized smoke test per producer (FIDE) joins the unit tests above. A future broken FIDE list in the wild will fail this fixture, not silently regress.

## Files

**New:**
- `src/lib/rating-lists/sync-lock.ts` — shared advisory-lock helper (DWZ + FIDE)
- `src/lib/rating-lists/fide-sync.ts`
- `src/lib/rating-lists/fide-cron.ts`
- `src/app/api/rating-lists/fide-sync/route.ts`
- `src/lib/rating-lists/__tests__/sync-lock.test.ts`
- `src/lib/rating-lists/__tests__/fide-parser.test.ts`
- `src/lib/rating-lists/__tests__/fide-parser-stream.test.ts`
- `src/lib/rating-lists/__tests__/fide-sync.test.ts`
- `src/lib/rating-lists/__tests__/fide-cron.test.ts`
- `src/lib/rating-lists/__tests__/fixtures/real/fide/{standard_rating_list_xml.zip,blitz_rating_list_xml.zip,expectations.json,README.md}`

**Modified:**
- `src/lib/rating-lists/fide-parser.ts` — add streaming + sniff, refactor existing `parseFideZip` to use stream internally
- `src/lib/rating-lists/dwz-sync.ts` — wrap body in `withRatingListSyncLock`; preserve `{ skipped: true }` shape when locked out
- `src/lib/rating-lists/__tests__/dwz-sync.test.ts` — add a "skips when locked" test (ensures the wrapper doesn't break the existing behavior)
- `src/lib/rating-lists/constants.ts` — https swap, `FIDE_LIST_TYPES`
- `src/instrumentation.ts` — register cron behind env flag
- `src/components/rating-list/fide-import.tsx` — wire "Resync now" button
- `src/components/rating-list/rating-list-table.tsx` — last-synced label, resync button per FIDE row
- `messages/de.json`, `messages/en.json` — new i18n keys
- `package.json` — add `saxes` dependency (no dev deps; ~10 KB MIT)

**Reused (no change):**
- `src/lib/rating-lists/batch-insert.ts` — already idempotent via `skipDuplicates: true`
- `src/lib/rating-lists/import-list.ts` — atomic-swap semantics already correct
- `src/lib/jobs/runner.ts` — `runJob({ kind, trigger, work })` already supports arbitrary kinds
- `src/lib/notify/notify-admin.ts` — already has `IMPORT_FAILED` category
- `src/app/api/tournaments/[id]/players/update-ratings/route.ts` — already routes by `ratingList.type` to match on `fideId`
- Partial unique index `(ratingListId, fideId)` from migration `20260425151452_*`

## Verification

1. **Unit + integration**: `npx vitest run src/lib/rating-lists src/app/api/rating-lists` → all green, including new fixtures.
2. **Type + lint**: `npm run lint && npx tsc --noEmit`.
3. **i18n parity**: existing key-parity vitest catches missing DE/EN keys.
4. **Manual sync (local)**:
   - `docker compose up -d` (postgres).
   - `FIDE_SYNC_ENABLED=true FIDE_SYNC_TYPES=STANDARD npm run dev`.
   - Confirm log line `[FIDE Sync] Cron scheduled: 0 5 2 * * Europe/Berlin`.
   - `curl -X POST http://localhost:3000/api/rating-lists/fide-sync -H "Cookie: ..." -d '{"type":"FIDE_STANDARD"}'` (admin session).
   - Watch logs for streaming progress every 10k entries; final `[FIDE Sync] Import complete: <N> players.`.
   - DB check: `docker exec openpairing2_db psql -U openpairing2 -d openpairing2 -c 'SELECT type, "validityPeriod", "playerCount" FROM "RatingList" ORDER BY "importedAt" DESC LIMIT 3;'` → one FIDE_STANDARD row with non-zero `playerCount`.
5. **Resume path**: kill the dev server mid-sync, restart, re-trigger; assert final `playerCount` matches `(SELECT COUNT(*) FROM "RatingListEntry" WHERE "ratingListId" = ...)` and no duplicate rows.
6. **Per-type isolation**: trigger FIDE_STANDARD then FIDE_RAPID; confirm both rows visible (`playerCount > 0`), Standard's row not deleted.
7. **Lock collision** (the headline ask):
   - Trigger DWZ sync via `POST /api/rating-lists/dwz-sync`, **immediately** (within the download window) trigger FIDE via `POST /api/rating-lists/fide-sync`.
   - Expect the second response to indicate skipped/locked (`{ skipped: true }` or 409).
   - Inspect logs: only one `[... Sync] Streaming entries` line set is interleaved at a time.
   - DB sanity: `SELECT pg_locks WHERE locktype = 'advisory'` shows exactly one holder while the first sync runs, zero after both finish.
8. **UI smoke**: open `/rating-lists`, verify FIDE tab shows last-synced time and resync button (admin only); click resync, observe spinner → toast → refreshed table.
9. **Memory** (sanity, the OOM regression test): run `node --max-old-space-size=768` against the streaming parser with a real full FIDE Standard ZIP — must complete with peak RSS well under 768 MB (proves the streaming path is OOM-safe with margin for the prod 1 GB container). Skip if only the truncated 100-entry fixture is committed; this check requires the full file once, can be done locally before merging.

## Out of scope (followups)

- Cleaning up old DWZ lists once the FIDE pattern proves itself — not needed (DWZ already does per-type cleanup).
- Public FIDE search UI parity with DWZ search — current `/api/rating-lists/search` already supports `type=FIDE_*` so no work needed; revisit only if arbiters report missing fields.
- Schedule a one-off agent in ~5 weeks to verify the first cron tick actually fired and a `FIDE_SYNC` JobRun landed in prod (worth offering after this ships).

## Operating the sync while FIDE blocks the prod IP (2026-07→)

**Why.** ratings.fide.com started blocking the production server's IP in
July 2026. Commit `6babb9d3` hardened the direct-from-prod download path
(retries, a descriptive User-Agent, `HTTPS_PROXY` support) but the block
persists regardless — FIDE has not lifted it. Until they do (or a proxy/IP
allowlist is arranged), prod cannot download FIDE zips itself. The
workaround: download on a local, un-blocked machine and push the bytes into
prod through a small token-authed internal endpoint that hands off to the
same sync pipeline (sync lock, disk-streamed parsing, history/percentile/
milestone captures, rankings refresh) that the cron path uses.

**Endpoint contract** (`src/app/api/internal/fide-import/route.ts`):

- `POST ${BASE_URL}/api/internal/fide-import?type=FIDE_STANDARD|FIDE_RAPID|FIDE_BLITZ[&force=1]`
  — header `Authorization: Bearer $FIDE_IMPORT_SECRET`, `Content-Type:
  application/zip`, body = raw zip bytes (`curl --data-binary @file`, not
  multipart). Success: `202 { "id": "<jobRunId>", "type": ..., "bytes": N,
  "force": bool }`. Errors: `400`/`401`/`413` `{ "error": "..." }`.
- `GET ${BASE_URL}/api/internal/fide-import?id=<jobRunId>` — same Bearer →
  `{ "id", "kind", "status": "RUNNING"|"SUCCESS"|"FAILED", "startedAt",
  "finishedAt", "metadata", "error", "output", "outputTruncated" }`.

**Script usage** (`scripts/elo_fetch.sh`):

```bash
# Preflight: secret set, curl/unzip present.
scripts/elo_fetch.sh --check-config

# Prove the local machine can still reach FIDE and the zips are well-formed,
# without touching prod (no FIDE_IMPORT_SECRET needed).
scripts/elo_fetch.sh --dry-run --keep-files

# Full run against prod, all three lists, in order (standard, rapid, blitz).
FIDE_IMPORT_SECRET=... scripts/elo_fetch.sh

# Push through an SSH tunnel instead of hitting openpairing.org directly —
# recommended for real uploads (see security note below).
FIDE_IMPORT_SECRET=... scripts/elo_fetch.sh --tunnel

# If ratings.fide.com blocks the local IP too, route ONLY the FIDE downloads
# through a proxy (here: local Tor). Uploads still go direct / via the tunnel.
FIDE_IMPORT_SECRET=... scripts/elo_fetch.sh --tunnel --proxy socks5h://127.0.0.1:9050

# Monthly wrapper — no parameters needed: reads FIDE_IMPORT_SECRET from .env,
# checks Tor is installed, running and can reach FIDE, then runs the line above.
scripts/elo_fetch_monthly.sh

# Dev smoke: one small list against a local dev server.
FIDE_IMPORT_SECRET=dev-secret scripts/elo_fetch.sh --types blitz --url http://localhost:3000
```

**One-time prod setup:**

```bash
openssl rand -base64 32                     # generate FIDE_IMPORT_SECRET
# append the result to FIDE_IMPORT_SECRET= in /root/work/swiss-manager/.env
docker compose --profile prod up -d app     # recreate app so it picks up the new env
# verify fail-closed:
curl -i -X POST "https://openpairing.org/api/internal/fide-import?type=FIDE_BLITZ" \
  -H "Authorization: Bearer wrong-token" --data-binary @/dev/null
# expect 401
```

**Security note.** Cloudflare in front of openpairing.org runs Flexible TLS,
so the Cloudflare→origin hop is cleartext HTTP — the Bearer secret and the
zip body would transit that hop unencrypted for a direct (non-tunnel)
upload. Prefer `--tunnel` (SSH `-L` straight to `root@openpairing01:80`,
bypassing Cloudflare entirely) whenever pushing real data. The long-term
fix is switching Cloudflare to Full (strict) TLS against the origin; that is
out of scope here and tracked separately.

**Incident 2026-08-04 — uploads silently truncated at 10 MB.** First real run
against prod: STANDARD (13.5 MB) and RAPID (11.2 MB) failed with `Corrupted
zip: can't find end of central directory`; BLITZ (7.6 MB) succeeded. Root
cause: whenever `src/proxy.ts` (Next 16's middleware successor) runs for a
request, Next buffers the request body in memory capped at
`experimental.proxyClientMaxBodySize` (default **10 MB**) and *silently
truncates* the remainder — the route handler sees a clean end-of-stream, so
the PK-magic/cap/empty guards all passed and the corrupt zip only failed
minutes later inside the sync job. Fixes:

1. `/api/internal/` is excluded from the proxy matcher (root cause — also
   restores true streaming: no more whole-body in-memory buffering for
   uploads).
2. The route rejects any body whose streamed byte count differs from the
   declared `Content-Length` with `400 Truncated upload`.
3. `elo_fetch.sh` compares the `bytes` echoed in the 202 response against the
   local file size and aborts that list type on mismatch instead of polling a
   doomed job.

If truncation ever reappears (e.g. a CDN/proxy in front strips or rewrites
`Content-Length`), the script now fails fast with the received/expected byte
counts — check body-size limits on every hop (Cloudflare 100 MB, Caddy
`request_body`, Next `proxyClientMaxBodySize`).
