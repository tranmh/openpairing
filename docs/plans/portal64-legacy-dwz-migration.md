# Portal64 → OpenPairing2: full migration of legacy DWZ data + services

> **Status: IMPLEMENTED 2026-07-28** (same-day as approval) — all seven work
> packages are coded, tested, and merged to this branch. What remains is
> *operational*: running the WP1 ETL against the real dump (blocked on dump
> delivery) and executing the WP7 runbook. Deferred nice-to-haves are listed
> at the end of this document.
>
> **Status: APPROVED — decisions confirmed with the user 2026-07-28.**
> Migrate everything meaningful and non-duplicate from the legacy Portal64
> stack — the 14-year DWZ MySQL dump and the three Go repos
> ([`portal64api`](https://github.com/tranmh/portal64api),
> [`portal64gomcp`](https://github.com/tranmh/portal64gomcp),
> [`portal64godwz`](https://github.com/tranmh/portal64godwz)) — into
> openpairing2, then decommission the Go services and MySQL.
> Blocked only on delivery of the MySQL dump (WP1).

## Decisions confirmed with the user

1. **DWZ engine**: port **both** official evaluation algorithms
   (Botwinnik double-iteration + Aljechin single-iteration, lookup-table
   driven) as pure TypeScript beside the existing preview calculator,
   regression-tested against the dump's `evaluation` rows.
2. **Data depth**: migrate **everything** — tournaments, evaluations,
   individual games/results, and club-membership periods.
3. **Legacy-only players** (not on the current DWZ list): get **full public
   profiles** with search + rating history, respecting the dump's
   `datenschutz`/`verstorben` flags (excluded/anonymized at ETL time).
4. **Compat**: **clean break.** No `/api/v1/*` aliases, no JSON-RPC shim,
   no kader-planung CSV port. All consumers are repointed to openpairing2's
   endpoints.
5. **SWI/BSB281 importers** (added 2026-07-28): rewrite both in TypeScript
   inside openpairing2 (WP6) — they are file-format capabilities, not
   service compat, so the clean-break decision doesn't cover them.

## Context

### The legacy stack

- **MySQL dump (two databases, ~14 years):**
  - `mvdsb` — member master data: `person` (**PKZ**, FIDE-ID, birth date,
    title, sex, nation, `datenschutz`/`verstorben` flags), `organisation`
    (clubs, **VKZ**), `mitgliedschaft` (membership periods `von`/`bis`,
    Spielernummer), addresses/functions.
  - `portal64_bdw` — the DWZ evaluation history: `tournamentmaster` (tcode
    like `B718-A08-BEL`, rounds, finishedOn/computedOn), `participant`,
    **`evaluation`** (per player per tournament: `dwzOld/dwzOldIndex →
    dwzNew/dwzNewIndex`, games, points, We, E-coefficient, achievement,
    level), `game`/`results`/`appointment` (game results with colors and
    round dates).
- **`portal64api`** (Go/Gin/GORM): REST API over those DBs
  (players/clubs/tournaments/rating-history) + SCP dump importer + Redis +
  embedded report tools kader-planung and somatogramm.
- **`portal64gomcp`** (Go): MCP server bridging AI clients to `portal64api`.
- **`portal64godwz`** (Go/Gin/GORM + vanilla-JS SPA): rewrite of the original
  PHP tournament system — openpairing2's direct predecessor, with its own
  schema (irrelevant to the dump ETL). Sole non-duplicate asset: the
  **official DWZ evaluation engine** (`internal/utils/rating.go`,
  `internal/services/evaluation_service.go`).

### What is duplicate (NOT migrated — decommissioned in WP6)

- Current-list sync: superseded by the daily Wertungsportal REST sync
  (`docs/plans/daily-dwz-sync.md`); the SCP importer's source is dead.
- `portal64api` player/club search + rankings/percentiles: superseded by
  `RatingList*`, `RankingEntry`, `Club`, `Verband`/`ClubOrg`, the public
  players/clubs APIs and pages. Somatogramm ≈ `PercentileSnapshot` +
  percentile-map (verify age × gender split, see WP4).
- All of `portal64godwz` except the evaluation engine and the SWI/BSB281
  importers (WP3, WP6): tournaments, pairings, auth/roles, collaborators,
  invites, backups, job runner, reports, SPA, JSON-RPC — all re-implemented
  (better) in openpairing2.
- Redis caching, kader-planung CSV reports (clean-break decision).

## Work packages

### WP1 — ETL: MySQL dump → Postgres (blocker: dump delivery)

Restore the dump into a throwaway local MySQL (docker), extract per target
table, bulk-load via the COPY pattern of `src/lib/rating-lists/bulk-insert.ts`
(never Prisma `createMany` — OOMs the 1 GB container at ~210k rows).

**New additive Prisma models** (read-only archive, no existing table altered):

- `LegacyPerson` — pkz (unique key), name, vorname, birthYear, sex, title,
  nation, fideId. **Datenschutz gate applied here**: persons flagged
  `datenschutz`/`verstorben` are excluded or anonymized before insert;
  the ETL reports counts. Needed because legacy-only players get public
  profiles and `RankingEntry` (rebuilt from the current list every sync)
  cannot hold them.
- `LegacyDwzTournament` — legacy id, tcode, name, organisation VKZ, rounds,
  finishedOn, computedOn.
- `LegacyDwzEvaluation` — pkz, tournament FK, dwzOld/dwzOldIndex,
  dwzNew/dwzNewIndex, games, points, we, eCoefficient, achievement.
  Index `(pkz, computedOn)`.
- `LegacyDwzGame` — tournament FK, round, board, white pkz, black pkz,
  result, colors (joined from `game` × `results` × `appointment` ×
  `resultsDisplay` at ETL time into one flat row per game).
- `LegacyMembership` — pkz, club VKZ, von, bis, spielernummer.

Identity: `pkz` joins everything modern (`RatingHistorySnapshot.subjectKey`,
`RatingListEntry.pkz`). Records without PKZ fall back to
`VKZ-Spielernummer` (= `nationalId` format); the ETL counts and reports the
unmatchable residue instead of guessing.

Mechanics: idempotent resumable script `scripts/import-portal64-dump.ts`
(localhost-guarded like `scripts/simulate-dwz-sync.ts`, `ON CONFLICT DO
NOTHING` keyed on legacy ids), run under `withRatingListSyncLock`.
Fixture ritual: trimmed real dump slice →
`__tests__/fixtures/real/portal64/` with `expectations.json` + `README.md`;
crafted anomalies (missing pkz, same-day double evaluation,
Datenschutz-flagged person, orphan game rows) under `crafted/`.

### WP2 — Flatten into `RatingHistorySnapshot` + re-run backfills

Per evaluation: `(type: DWZ, subjectKey: <bridged key>, rating: dwzNew,
dwzIndex: dwzNewIndex, observedAt: computedOn ?? finishedOn)`.
**subjectKey is NOT the raw PKZ** (found in the 2026-08-02 real-dump
rehearsal): the modern Wertungsportal sync keys players by its own member id
(`NU…`), a fully disjoint id space. `src/lib/legacy-import/bridge.ts` joins
an OPEN legacy membership's `clubVkz-spielernummer` to
`RatingListEntry.nationalId` (99.8% of active players bridge); unbridged
historic-only subjects keep their PKZ. Same-day collisions under
`@@unique([type, subjectKey, observedAt])` resolve deterministically
(keep the higher `dwzNewIndex`). Then re-run
`backfill-percentile-snapshots.ts` (with `recompute`) and
`backfill-milestone-crossings.ts` — charts, percentile history, and
milestone records extend back ~14 years with zero UI changes.

### WP3 — Official DWZ evaluation engine (port from portal64godwz)

- `src/lib/dwz/official/` — pure-function port of the Botwinnik and Aljechin
  calculators + `RatingLookupTable` (probability table committed as a
  fixture, not DB-loaded). Same conventions as the existing preview engine
  (`formulas.ts` style, exhaustive tests).
- **Regression corpus**: the dump's `evaluation` rows are Botwinnik outputs —
  WP1 gives us thousands of real vectors. A parametrized test replays
  sampled legacy tournaments (games from `LegacyDwzGame`, start ratings from
  `dwzOld`) and asserts `dwzNew` matches.
- Surface: an ARBITER-triggered "official evaluation" action on finished
  tournaments (algorithm selectable, Botwinnik default), producing an
  evaluation report; exact UI scope decided when the engine lands.
  The existing per-round *preview* stays unchanged and clearly labelled.

### WP4 — Public surfaces for legacy data

- **Player search + profiles**: extend `search-merge.ts` with a
  `LegacyPerson` source (same normalized-name + pkz merge rules); public
  player pages resolve pkz → current `RankingEntry` first, `LegacyPerson`
  fallback. Profile gains: career DWZ back to ~2012 (WP2), per-tournament
  evaluation list, game-level drill-down, club-membership history.
- **DWZ tournament archive**: read-only public pages + JSON routes over
  `LegacyDwzTournament`/`LegacyDwzEvaluation`/`LegacyDwzGame`
  (`/api/public/dwz-archive/...`), following `src/app/api/CLAUDE.md`
  (Zod, i18n errors, rate limiting like `public/dwz/search`).
- **Somatogramm parity check**: verify percentile-map covers the age ×
  gender split; extend if gender is missing (small, self-contained).

### WP5 — MCP server inside openpairing2 (retire portal64gomcp)

MCP endpoint in the Next.js app (`/api/mcp`, `mcp-handler` package,
Streamable HTTP) — tools are thin wrappers over existing lib functions:
`search_players`, `get_player_rating_history` (incl. legacy), `search_clubs`
/ `get_club_profile`, `search_tournaments` / `get_tournament_details`
(archive + openpairing2's own public tournaments). Read-only, anonymous,
public data only, rate-limited. `portal64gomcp`'s tool list is the
acceptance checklist; health/cache admin tools are dropped.

### WP6 — SWI/BSB281 importers (TypeScript rewrite from portal64godwz)

Two independent parsers, ported 1:1 from
`portal64godwz/internal/services/import_service.go` and wired into
openpairing2's existing import surfaces. **Format caveat, stated up front:**
the Go "SWI" importer parses a simple *XML dialect*
(`<tournament name= date= location= chief_arbiter= time_control=>` with
`<player id= name= rating= title= country= club=/>` and
`<pairing round= white= black= result=/>` children) — it is **not**
Swiss-Manager's proprietary binary `.SWI` format. Real Swiss-Manager
tournaments continue to arrive via TRF (`src/lib/trf/`); this importer
exists for continuity with files produced for/by the legacy system.

- **SWI-XML → tournament import** (`src/lib/parsers/swi/`): parse →
  validate (Zod) → create tournament + players + per-round pairings with
  results, reusing the same internal creation path as the TRF import
  (`src/lib/trf/transform.ts` target shape) so round/result semantics stay
  single-sourced. Result token mapping (`1-0`, `0-1`, `½-½`/`0.5-0.5`,
  forfeits) reuses `src/lib/trf/result-mapping.ts` conventions. Import
  preview (counts + first N rows) before commit, matching the legacy
  preview behavior and the existing rating-list upload UX.
- **BSB281 → player/rating-list import** (`src/lib/parsers/bsb281.ts`):
  fixed-width lines — membership number `[0:8]`, padded name `[8:39]`,
  DWZ `[39:43]`, country `[43:46]`; lines shorter than 46 chars or with an
  empty name are counted as skipped, never fatal. Lands as a new upload
  format beside the NATIONAL CSV path (`national-parser.ts`), emitting
  `ParsedRatingEntry` rows (`nationalId` = membership number), so it flows
  through the existing batch-insert, search-merge, and update-ratings
  machinery unchanged. Follow `.claude/skills/add-rating-list-parser`.
- **Fixtures (repo ritual):** real files from actual legacy producers go to
  `__tests__/fixtures/real/portal64godwz/` with `expectations.json` +
  `README.md` (source + date) — the legacy repo's own test files qualify as
  the producer of record if no external producer of these dialects exists;
  hand-built anomalies (short lines, missing ratings, unknown player refs
  in pairings, duplicate SWI player ids) under `crafted/`. One parametrized
  smoke test per format.
- **i18n:** new import-format labels/errors authored in `de` + `en`,
  propagated to all 31 locales (key-parity test enforces).
- Both parsers are pure functions with no dependency on WP1 — this package
  can proceed immediately.

### WP7 — Cutover & decommission

1. Final MySQL dump archived to cold storage (system of record for pre-2026
   raw data).
2. Repoint MCP clients and any scripts to openpairing2 (clean break — no
   aliases).
3. Shut down `portal64api`, `portal64gomcp`, `portal64godwz`, MySQL, Redis,
   the SCP cron. Archive the Go repos read-only.

**Sequencing**: WP1 → WP2 → WP4 → WP7 is the data path; WP3 and WP5 are
independent of each other and can proceed in parallel once WP1 lands (WP3's
regression corpus and WP5's archive tools both want the legacy tables).
WP6 has no dependency on the dump at all and can start immediately.

## Migration impact (repo ritual)

- **Survives:** everything — all new tables are additive; no existing table
  altered.
- **Changes:** `RatingHistorySnapshot` gains ~14 years of rows (insert-only;
  legacy `observedAt` values predate all captured ones, so the capture
  pipeline's `ON CONFLICT` semantics are unaffected).
- **Locks:** `CREATE TABLE` only; COPY loads hit fresh tables.
  `withRatingListSyncLock` serializes against the daily 03:00 sync via the
  cross-process `SyncLease` row (the in-memory FIFO alone cannot see a
  separate ETL process).
- **Rollback:** see the runbook's "Rollback" section — truncate `Legacy*`,
  delete the NULL-`validityPeriod` DWZ snapshots (NOT a date cut: legacy
  evaluations overlap the modern imports in time), delete the derived DWZ
  `PercentileSnapshot`/`MilestoneCrossing` rows, re-run the two backfills.

## Implementation record (2026-07-28)

- **WP1+WP2**: `Legacy*` models + migration `20260728100000_add_portal64_legacy_tables`
  (hand-authored, byte-identical to `prisma migrate diff` output); ETL
  `scripts/import-portal64-dump.ts` + pure mappers in `src/lib/legacy-import/`
  (136 tests). Data load itself pending dump delivery — operator flow in
  `portal64-cutover-runbook.md` §2.
- **WP3**: engine in `src/lib/dwz/official/` (102 tests incl. a Go-compiled
  parity suite pinning 30+ reference outputs).
- **WP4**: `/api/public/dwz-archive/*` + `/public/dwz-archive` pages; legacy
  players top up public search (Archiv badge); live player page redirects
  unresolved `dsb-` keys to the archive profile.
- **WP5**: `/api/mcp` (mcp-handler, Streamable HTTP), 7 tools + 2 resources,
  30/min/IP rate limit — `docs/mcp-endpoint.md`.
- **WP6**: `parseSwiXml`/`parseBsb281` in `src/lib/parsers/` with
  real+crafted fixtures; SWI import route/dialog beside TRF; BSB281 as a
  format branch of the NATIONAL rating-list upload.
- **WP7**: runbook committed (`portal64-cutover-runbook.md`).

### Deferred (explicitly not shipped)

1. **Arbiter-triggered official evaluation UI** (WP3 surface) — **not
   shipped as an official evaluation.** Shipped instead (2026-12-13,
   `feat/official-dwz-report-and-app-settings`): a SUPER_ADMIN-only,
   read-only report "DWZ engine test (experimental)" (`official-dwz`,
   `?algorithm=botwinnik|aljechin`) that runs the ported engine on a
   tournament's games (`src/lib/dwz/official/evaluate-tournament.ts`,
   `load.ts`; the rounds of the DWZ export — every stage, no knockout
   tiebreak sub-round — and the games by the preview loader's rule: no
   forfeits, byes or unplayed games) and shows the DWZ preview's result
   beside each row. Why not official: nothing in this plan, the engine's
   comments or its Go-parity fixtures says how the Go engine is meant to
   evaluate RATED players, and what it does is far from a DWZ change —
   Botwinnik iterates them to a performance rating (5/5 against five 1800s:
   1800 → 3099), Aljechin damps the change (3/5 against 1800s: +3; preview
   +13); the parity fixtures cover Botwinnik only for an unrated newcomer and
   Aljechin only for one rated player, and the J coefficient is computed but
   never used. Still deferred: verifying the port (the regression corpus of
   item 2's dump, or the DSB's reference implementation), the real DSB table
   (item 2), opening any such report to arbiters
   (`open-issues-after-refactoring.md` A19), persisting results (nothing is
   written to `ratingNew`).
2. **Real DSB `cmapValues` lookup table** — engine ships the legacy repo's
   generated logistic approximation; swap seam is
   `src/lib/dwz/official/lookup-table.ts`, data expected from the dump.
3. **Nav entry for the DWZ archive** — reachable via search badges and the
   player-lookup link only.
4. **`docs/qa/` checklist + axe/screenshot QA** for the new public pages.
5. **`real/portal64` ETL fixtures** — need an actual dump slice (crafted
   edge rows exist).
6. **Games pagination inside one archive tournament** — bounded by entity,
   behind `?games=1`, consistent with the ≤500 in-tournament convention.

## Open questions (logistics, not design)

1. **Dump delivery** — how the MySQL dump reaches the dev environment
   (file share / object storage / attached to the repo env), and its size
   (row counts for `evaluation`, `results`, `person` size the ETL runtime).
2. **Pre-2013 identity quality** — how many evaluations lack a usable PKZ
   (ETL will report; decides whether the `VKZ-Spielernummer` fallback
   matters).
3. **Official-evaluation UI scope** (WP3) — decided when the engine lands.
