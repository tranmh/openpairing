# Meilenstein-Tempo — Youngest-to-X Milestone Records

## Context / Goal

Age-at-level is the classic GM-track predictor: *when* a player first reached 1600 says more about their trajectory than any momentum delta, and unlike the percentile deltas (`docs/plans/player-percentiles-over-time.md`) it is a robust career-long signal — it can never regress or churn week to week. This feature detects the FIRST time a subject's imported rating crosses each of the thresholds **1200 / 1400 / 1600 / 1800 / 2000 / 2200** and records the age at crossing. Two surfaces:

1. **Record boards** — "Jüngste, die je 1800 DWZ erreicht haben", filterable by threshold / sex / state, at `/public/players/milestones`.
2. **Profile chip** — "1600 erreicht mit 11,4 — schneller als 97 % aller, die je 1600 erreichten."

Everything is derived from the existing forward-only rating change-log (`RatingHistorySnapshot`, shipped 2026-07-01) plus a new append-only `MilestoneCrossing` table written by the same import-time capture family (`src/lib/rating-lists/capture-rating-history.ts` / `capture-percentile-snapshots.ts`) and reconstructed once by a backfill in the style of `src/lib/rankings/backfill-percentile-snapshots.ts`.

**Honest data-reality caveats (stated up front, surfaced in the UI):**

- **Left-censoring.** History capture began 2026-07-01. Anyone already above a threshold at their first-ever snapshot never produced an observable crossing — we only know they reached it "by age X at the latest". Such rows are stored with `censored = true` (a *minimum-known-age* record, displayed with a "≤" prefix), and are **excluded from the record boards' default view and from the pace-percentile denominator** (a censored age is an upper bound of the true crossing age; including it would systematically flatter everyone else). This is acceptable because the record boards target CURRENT kids crossing NOW — the uncensored pool starts near-empty and fills organically as juniors cross thresholds going forward, which the empty state and a "Rekorde erfasst seit Juli 2026" note explain honestly.
- **Age precision.** Both sources carry birth YEAR only (FIDE parser truncates to 4 digits — `src/lib/rating-lists/fide-parser.ts:422`; the DWZ percentile capture extracts `^[0-9]{4}` from `birthDate` — `capture-percentile-snapshots.ts:71`; `RankingEntry.birthYear` is `Int?`). We adopt a **July-1 convention**: `ageAtCrossing = (observedAt − 1 July of birthYear) / 365.25`, one decimal. True precision is ±0.5 y plus the import cadence (DWZ weekly, FIDE monthly). The UI shows one decimal with a help hint documenting the convention; record ordering tiebreaks on `observedAt` so equal displayed ages still order deterministically.

## Crossing-detection algorithm

Definitions (constants + pure helpers in a new `src/lib/rankings/milestones.ts`):

- `MILESTONE_THRESHOLDS = [1200, 1400, 1600, 1800, 2000, 2200]` (same list for DWZ and all three FIDE types; per-type lists are an open question below).
- Subject identity = `RatingHistorySnapshot.subjectKey` (`pkz` for DWZ, `fideId` for FIDE_*, via the hardcoded `SUBJECT_COLUMN` allowlist exported from `capture-rating-history.ts`; `NATIONAL` → no-op).
- **Reached** means `rating >= threshold` (exactly-on-threshold counts).

Rules:

1. **First crossing only.** For a given `(type, subjectKey, threshold)` at most one row ever exists — enforced by a unique constraint. Dropping back below and re-crossing later inserts nothing (the row already exists).
2. **Multi-threshold in one step.** A single import moving a subject 1150 → 1650 inserts rows for 1200, 1400 AND 1600, all with the same `observedAt`. Implemented as a join against a `VALUES` threshold list, not a scalar compare.
3. **Prefix invariant.** Because rule 2 always inserts every threshold ≤ the new rating, the set of recorded thresholds per subject is always a contiguous prefix of the list. The capture therefore only needs the per-subject `max(threshold)` already recorded (one cheap aggregate over the small crossing table) and inserts `threshold > coalesce(maxRecorded, 0)` — no 6-way anti-join per candidate. `ON CONFLICT (type, subjectKey, threshold) DO NOTHING` remains as belt-and-braces (idempotency + races with the backfill).
4. **Censoring flag.** A crossing at time `t` is `censored = true` iff the subject has NO snapshot strictly before `t` with `rating < threshold`. Since the crossing time is the *first* snapshot ≥ threshold, this reduces to: censored ⇔ the crossing snapshot is the subject's first-ever snapshot of that type. Consequences:
   - Subject enters the change-log at 1650 → crossings 1200/1400/1600 all censored.
   - Same subject later rises to 1820 → crossing 1800 is uncensored (the 1650 snapshot proves they were below 1800 before) with an exact-to-cadence age.
5. **Missing birthYear.** The crossing FACT is still recorded (`birthYear`/`ageAtCrossing` NULL) — the fact must not be lost just because the directory lacks a birth year today. Record boards and pace percentiles filter `ageAtCrossing IS NOT NULL`; a heal statement in the backfill job fills NULL ages when a birth year later appears in `RankingEntry` (same self-heal spirit as the age-adjusted PR1 heal).

## Data model

New model in `prisma/schema.prisma`, next to `PercentileSnapshot` (~line 1425):

```prisma
// Append-only record of the FIRST time a subject's imported rating reached a
// milestone threshold (1200…2200). Written by capture-milestone-crossings.ts
// after every import; reconstructed from RatingHistorySnapshot by the backfill.
// subjectKey follows RatingHistorySnapshot: `pkz` for DWZ, `fideId` for FIDE_*.
// censored = true means the subject was already at/above the threshold at their
// first-ever snapshot, so ageAtCrossing is only an upper bound ("≤ X").
// ageAtCrossing uses the July-1-of-birthYear convention (±0.5 y — sources carry
// birth year only); NULL when the birth year is unknown (healed later if found).
model MilestoneCrossing {
  id            String         @id @default(cuid())
  type          RatingListType
  subjectKey    String
  threshold     Int
  observedAt    DateTime
  birthYear     Int?
  ageAtCrossing Float?
  censored      Boolean        @default(false)
  createdAt     DateTime       @default(now())

  // First-crossing-only guarantee; also serves the capture's per-subject
  // max(threshold) aggregate and the profile chip's per-subject lookup
  // (leading (type, subjectKey) prefix).
  @@unique([type, subjectKey, threshold])
  // Record-board scan: per (type, threshold [, censored]) walk youngest-first.
  // NULL ages sort last under ASC by default — exactly what the boards want.
  @@index([type, threshold, censored, ageAtCrossing])
}
```

Plus **two new indexes on `RankingEntry`** (NOT on `RatingListEntry` — the import hot path stays untouched, honoring the existing rule; `RankingEntry` is the materialized directory that the schema comment explicitly designates as the home for ranking indexes):

```prisma
  @@index([pkz])
  @@index([fideId])
```

Justification: the record boards join `MilestoneCrossing.subjectKey` → `RankingEntry.pkz` / `.fideId` at query time for name/club/sex/state (verified: no such indexes exist today — `RankingEntry` currently indexes only rating/percentile/delta/birthYear/clubSlug/federation/state). Without them every board request would hash-join the full ~826k-row directory; with them the youngest-first index scan nested-loops ~100 probes. Cost: the set-based ranking rebuild inserts into 2 more indexes (rebuild currently ~1 min at production scale; expected +a few seconds — same class as the 4 delta indexes added by the percentile plan). We deliberately do NOT denormalize name/sex/state onto crossing rows: names and states change, the backfill could only see *current* values anyway (same documented approximation as `backfill-percentile-snapshots.ts`), and a stale copy would disagree with the directory row it links to.

### Migration SQL sketch (one additive migration, `add_milestone_crossings`)

```sql
CREATE TABLE "MilestoneCrossing" (
  "id" TEXT NOT NULL, "type" "RatingListType" NOT NULL, "subjectKey" TEXT NOT NULL,
  "threshold" INTEGER NOT NULL, "observedAt" TIMESTAMP(3) NOT NULL,
  "birthYear" INTEGER, "ageAtCrossing" DOUBLE PRECISION,
  "censored" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MilestoneCrossing_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MilestoneCrossing_type_subjectKey_threshold_key"
  ON "MilestoneCrossing"("type", "subjectKey", "threshold");
CREATE INDEX "MilestoneCrossing_type_threshold_censored_ageAtCrossing_idx"
  ON "MilestoneCrossing"("type", "threshold", "censored", "ageAtCrossing");
CREATE INDEX "RankingEntry_pkz_idx" ON "RankingEntry"("pkz");
CREATE INDEX "RankingEntry_fideId_idx" ON "RankingEntry"("fideId");
```

## Capture-job hook

New `src/lib/rating-lists/capture-milestone-crossings.ts` — third sibling of `capture-rating-history.ts` / `capture-percentile-snapshots.ts`, same contract: raw `pg` client, ONE server-side `INSERT … SELECT` (no rows stream into Node — the production box is RAM-constrained), reuse of `SUBJECT_COLUMN` + `parseValidityPeriodToDate`, best-effort (a failure logs but never aborts the import's delete-old-lists swap), `NATIONAL` → `{ inserted: 0 }`.

Call sites, immediately after `capturePercentileSnapshots(...)`:

- `src/lib/rating-lists/dwz-zip-import.ts` (~line 167)
- `src/lib/rating-lists/fide-sync.ts` (~line 228)

Ordering note: `captureRatingHistory` has already inserted this import's snapshots with the same `observedAt`, but the censoring test only looks at the *existing crossing table* (first-snapshot rule folded into `prior` below), so the capture is insensitive to that ordering. No monthly-grid gate is needed (unlike percentiles): steady-state inserts are tiny — only genuinely new crossings — and the statement is one bounded pass.

SQL shape (DWZ variant; FIDE skips the `DISTINCT ON` exactly as the existing captures do):

```sql
WITH candidates AS (          -- identical shape to capture-rating-history.ts
  SELECT DISTINCT ON (e."pkz") e."pkz" AS "subjectKey", e."rating"
  FROM "RatingListEntry" e
  WHERE e."ratingListId" = $1 AND e."pkz" IS NOT NULL
  ORDER BY e."pkz", (e."membershipActive" IS TRUE) DESC, e."rating" DESC
),
thresholds(t) AS (VALUES (1200),(1400),(1600),(1800),(2000),(2200)),
recorded AS (                 -- prefix invariant: only max(threshold) needed
  SELECT "subjectKey", max("threshold") AS mt
  FROM "MilestoneCrossing" WHERE "type" = $2::"RatingListType" GROUP BY 1
),
first_seen AS (               -- censoring: is this the subject's first snapshot?
  SELECT "subjectKey", min("observedAt") AS fs
  FROM "RatingHistorySnapshot" WHERE "type" = $2::"RatingListType" GROUP BY 1
),
by_map AS (                   -- birth year from the directory (static per person)
  SELECT DISTINCT ON ("pkz") "pkz" AS k, "birthYear"
  FROM "RankingEntry" WHERE "pkz" IS NOT NULL AND "birthYear" IS NOT NULL
  ORDER BY "pkz"
)
INSERT INTO "MilestoneCrossing"
  ("id","type","subjectKey","threshold","observedAt","birthYear","ageAtCrossing","censored")
SELECT
  'c' || substr(md5(random()::text || clock_timestamp()::text), 1, 24),
  $2::"RatingListType", c."subjectKey", th.t, $3,
  b."birthYear",
  CASE WHEN b."birthYear" IS NOT NULL THEN
    round((extract(epoch FROM ($3::timestamptz
      - make_timestamptz(b."birthYear", 7, 1, 0, 0, 0, 'UTC'))) / 31557600.0)::numeric, 1)::float8
  END,
  (f.fs IS NULL OR f.fs >= $3::timestamptz)     -- no snapshot strictly before now
FROM candidates c
JOIN thresholds th        ON c."rating" >= th.t
LEFT JOIN recorded r      ON r."subjectKey" = c."subjectKey"
LEFT JOIN first_seen f    ON f."subjectKey" = c."subjectKey"
LEFT JOIN by_map b        ON b.k = c."subjectKey"
WHERE th.t > coalesce(r.mt, 0)
ON CONFLICT ("type","subjectKey","threshold") DO NOTHING
```

(`$1` ratingListId, `$2` type, `$3` observedAt from `parseValidityPeriodToDate`. `f.fs >= $3` also covers replayed/late imports whose observedAt precedes existing history — treated as censored rather than pretending precision.) The `recorded` / `first_seen` aggregates are single hash-agg passes like the `latest` CTE the existing captures already do; the threshold join expands only rows that pass `> coalesce(r.mt, 0)` in the same node — steady-state output is near-zero rows.

## Backfill job

New `src/lib/rankings/backfill-milestone-crossings.ts`, mirroring `backfill-percentile-snapshots.ts` (raw `pg`, callers must hold the rating-list sync lock). Unlike percentiles, no month grid is needed — first crossings are a pure aggregate of the change-log, so it is **one statement per rating type** (Node loops only the 4-element type list):

```sql
WITH thresholds(t) AS (VALUES (1200),(1400),(1600),(1800),(2000),(2200)),
firsts AS (
  SELECT "subjectKey", min("observedAt") AS first_seen
  FROM "RatingHistorySnapshot" WHERE "type" = $1::"RatingListType" GROUP BY 1
),
crossings AS (
  SELECT s."subjectKey", th.t AS threshold, min(s."observedAt") AS crossed_at
  FROM "RatingHistorySnapshot" s JOIN thresholds th ON s."rating" >= th.t
  WHERE s."type" = $1::"RatingListType"
  GROUP BY 1, 2
)
INSERT INTO "MilestoneCrossing" (…)
SELECT …, x.threshold, x.crossed_at, b."birthYear", <same age CASE>,
       (x.crossed_at = f.first_seen)          -- censored ⇔ crossed at first sighting
FROM crossings x
JOIN firsts f ON f."subjectKey" = x."subjectKey"
LEFT JOIN by_map b ON b.k = x."subjectKey"    -- current RankingEntry, as in the percentile backfill
ON CONFLICT ("type","subjectKey","threshold") DO NOTHING
```

- **Idempotent / re-run safe**: `ON CONFLICT DO NOTHING`; a re-run after the ongoing capture has been writing computes identical `(threshold, crossed_at)` values from the same change-log, so conflicts are exact duplicates, never contradictions.
- **Heal pass** (second statement, also idempotent): `UPDATE "MilestoneCrossing" m SET "birthYear" = b."birthYear", "ageAtCrossing" = <CASE> FROM by_map b WHERE m."birthYear" IS NULL AND b.k = m."subjectKey" AND m."type" = $1` — fills ages for rows captured while the directory lacked a birth year.
- **Memory**: everything server-side; the snapshot × thresholds expansion is bounded by 6× the per-type change-log (changed-only rows, currently months old — far below the 1.4M `RatingListEntry` scale) inside a single hash aggregate; work_mem spills to disk if needed. Nothing streams back to Node.
- **Wiring** (exact `PERCENTILE_BACKFILL` pattern):
  - `POST /api/admin/milestones/backfill` (sibling of `src/app/api/admin/percentiles/backfill/route.ts`): `requireAdmin()`, `JobRun` kind `MILESTONE_BACKFILL` (`JobRun.kind` is a plain `String` — extend the comment at `prisma/schema.prisma:546`), `withRatingListSyncLock` so it never interleaves with an import's own capture.
  - Startup catch-up `src/lib/rankings/milestone-startup.ts` (sibling of `percentile-startup.ts`): fires only when `MilestoneCrossing` is empty while `RatingHistorySnapshot` is not; registered in `src/instrumentation.ts` AFTER the ranking catch-up (birth years come from `RankingEntry`).

## API / query + pace percentile

- `src/lib/validations/milestone-query.ts` — Zod schema, fail-closed like `talent-query.ts`: `type` enum (`DWZ` default) · `threshold` `z.coerce.number()` pinned to the 6 values (default 1800) · `sex` `z.enum(["M","F"]).optional()` · `state` string ≤64 · `includeCensored` boolean default false · `page` capped at `RANKINGS_MAX_PAGE`.
- `src/lib/rankings/milestone-query.ts` — `queryMilestoneRecords(params)`. Because there is no Prisma relation between `MilestoneCrossing` and `RankingEntry`, this is a raw `db.$queryRaw` join (`subjectKey = RankingEntry.pkz` for DWZ / `= fideId` for FIDE_*, hardcoded column allowlist as everywhere else), filtered `ageAtCrossing IS NOT NULL` (+ `censored = false` unless `includeCensored`), optional `re.sex` / `re.state` predicates, `ORDER BY "ageAtCrossing" ASC, "observedAt" ASC, "subjectKey" ASC`, `RANKINGS_PAGE_SIZE`/`RANKINGS_MAX_PAGE` pagination with the `capped` flag (same result shape as `TalentPage`). The plan rides `MilestoneCrossing(type, threshold, censored, ageAtCrossing)` + `RankingEntry(pkz|fideId)` nested loop.
- **Pace percentile** (profile chip): for an uncensored crossing with age `a` at threshold `T`: `pace = 100 × (# uncensored crossings of (type, T) with ageAtCrossing > a) / (# uncensored crossings of (type, T) with ageAtCrossing NOT NULL)`, rounded to the integer for "schneller als 97 %". Both counts are index-range scans on the board index. Shown only when the denominator ≥ `MIN_COHORT_SIZE` (30, reused from `src/lib/rankings/percentile.ts`) — mirrors the existing tiny-cohort guard. Censored rows are excluded from numerator AND denominator (upper-bound ages would bias the distribution old and flatter everyone).
- `src/lib/rankings/profile-chips.ts` — new `loadMilestoneChip(keys)`: resolve the person (existing `findRankingPerson`), pick the primary type (existing `TYPE_PRIORITY`), load the subject's highest crossed threshold (unique-index prefix scan), prefer the highest UNCENSORED crossing for the pace framing; if only censored crossings exist, return the "≤ age" variant without a percentile. `href` deep-links to `/public/players/milestones?threshold=…`.
- JSON export: `src/app/api/public/players/milestones.json/route.ts`, sibling of `talents.json` (Zod-parse → 400 on garbage, same shape conventions).

## UI

- **Record boards page** `src/app/public/players/milestones/page.tsx` — clone of the talents page structure (`force-dynamic`, `resolveValues` → `notFound()` on invalid params, metadata 404 trick, `PublicJsonExportButton` + `PublicPrintButton`, `aria-live` result count, pagination links, `cappedNotice`).
  - `src/components/rankings/milestone-filter-bar.tsx` — threshold select (6 values), type, sex, state, "Mindestalter-Einträge anzeigen" (includeCensored) toggle; mirrors `talent-filter-bar.tsx`.
  - `src/components/rankings/milestone-table.tsx` — rank, name (profile link), club, state, birth year, **age at crossing** (one decimal, comma-formatted per locale), crossing date; censored rows (only when toggled on) show "≤ 14,2" with a tooltip explaining minimum-known-age. Column header help hint documents the July-1 birth-year convention.
  - Honest empty state: "Rekorde werden seit Juli 2026 erfasst — diese Liste füllt sich, sobald Spieler:innen die Schwelle erstmals überschreiten." plus the standing "Rekorde erfasst seit {date}" source note next to `rankings.sourceNote`.
- **Profile chip** in `src/app/public/players/[slugOrId]/page.tsx`, next to the existing percentile/age-adjusted/age-rank chips: "1600 erreicht mit 11,4 — schneller als 97 %" (uncensored + cohort ≥ 30), else "1600 erreicht mit ≤ 11,4" (censored), else no chip. Links to the matching record board.
- **Nav**: add `{ labelKey: "milestones", href: "/public/players/milestones" }` to `dashboardLinks` and `publicLinks` in `src/components/nav/nav-links.ts`; cross-link from the rankings/talents pages the same way `talentsLink`/`talentIndexLink` already interlink.
- **UX sweep** (repo rule): when adding the censored tooltip + age-convention hint, audit the sibling chips/columns on the same surfaces (percentile badge, age-adjusted chip, talent table) for the same tooltip/help-text treatment and file follow-ups if gaps show.
- **Seven-tournament-types rule**: not applicable — this feature touches no tournament setup/pairing/round surface; it is purely rating-list-derived (justified exclusion).

## i18n

New `milestones` namespace, authored in `messages/de.json` + `messages/en.json`, propagated to all 31 locale files (parity enforced by `src/i18n/__tests__/translations.test.ts`). Keys (approx.): `title`, `subtitle`, `filterThreshold`, `includeCensored`, `colAge`, `colDate`, `colThresholdValue`, `censoredTag`, `censoredHint`, `ageConventionHint`, `emptyState`, `trackedSinceNote`, `paceChip` (`{threshold}`, `{age}`, `{pct}` params), `paceChipCensored`, plus `nav.milestones` and an `apiError` reuse for the route. German is the source of truth; `age` formats with locale decimal separators via `next-intl` number formatting.

## Test plan (TDD — write red first)

Unit (Vitest, `src/lib/rankings/__tests__/` + `src/lib/rating-lists/__tests__/`):

- `milestones.test.ts` (pure): threshold list frozen; `ageAtCrossing` July-1 math (mid-year crossing, year boundary, rounding to 1 decimal); pace-percentile math incl. `>=`-vs-`>` boundary, empty pool, pool < 30 → null.
- `capture-milestone-crossings.test.ts` (SQL-shape unit tests, like `capture-rating-history.test.ts`): NATIONAL no-op, DWZ `DISTINCT ON` variant vs FIDE variant, parameter passing, best-effort logging.
- `capture-milestone-crossings.integration.test.ts` (ephemeral-postgres pattern, like `capture-rating-history.integration.test.ts`):
  - exactly-on-threshold (1200 → row), 1199 → none;
  - multi-threshold skip 1150 → 1650 in one import → rows for 1200/1400/1600, same `observedAt`, uncensored (prior 1150 snapshot);
  - drop below + re-cross (1250 → 1180 → 1230) → still exactly one 1200 row with the FIRST date;
  - first-ever snapshot at 1650 → 1200/1400/1600 all `censored = true`; later 1820 → 1800 row `censored = false`;
  - missing birthYear → row with NULL age; heal fills it after the directory gains the birth year;
  - prefix invariant: pre-existing max threshold 1400 + new rating 1650 → only 1600 inserted;
  - multi-club DWZ player collapses to the active membership's row;
  - re-running the same import inserts 0 (conflict path).
- `backfill-milestone-crossings.integration.test.ts`: reconstructs first crossings + censoring from a synthetic multi-snapshot history; idempotent re-run → 0 new; coexistence — backfill after ongoing capture wrote rows → no contradictions; heal pass fills NULL ages; per-type isolation.
- `milestone-query.test.ts` (+ pagination test mirroring `talent-query-pagination.test.ts`): filters, censored exclusion by default, ordering + tiebreaks, cap flag; `milestone-query` validation fail-closed cases.
- `profile-chips` additions: chip selection (uncensored preferred, censored fallback, no crossings → null), MIN_COHORT_SIZE gate.

E2E (`e2e/`, `api` project): `milestones.json` 400 on bad params, 200 shape; `ui` project smoke: page renders, filter roundtrip, empty state. i18n parity test covers the new keys automatically.

## Migration impact (prisma/CLAUDE.md ritual)

1. **What survives** — everything; the migration is purely additive (1 new table, 2 new indexes on `RankingEntry`). No existing row or column is touched; `RatingListEntry` (import hot path) gains nothing.
2. **What changes** — new empty `MilestoneCrossing` table; `RankingEntry` gets `pkz`/`fideId` indexes (each subsequent set-based ranking rebuild pays +2 index inserts, expected +seconds on the ~1 min rebuild).
3. **Lock type + duration** — `CREATE TABLE`: `ACCESS EXCLUSIVE` on the new (empty) table only, instant. `CREATE INDEX` on `RankingEntry`: `SHARE` lock — blocks writes to `RankingEntry` for the build (~seconds on ~826k rows); reads and the rest of the app unaffected. Deploy while no ranking rebuild/import is running (the sync lock window), as with the percentile migration.
4. **Rollback** — forward-fix only in spirit; exact revert is safe and lossless-for-old-data: `DROP TABLE "MilestoneCrossing"; DROP INDEX "RankingEntry_pkz_idx", "RankingEntry_fideId_idx";` + `prisma migrate resolve --rolled-back <name>`. Captured crossings would be lost but are fully reconstructable from `RatingHistorySnapshot` via the backfill.

## Rollout / backfill steps

1. Land migration + capture hook + backfill + startup catch-up + API/UI in one PR train (capture before UI is fine — the table is invisible until queried).
2. Deploy to openpairing01 (pull + rebuild per the standard topology). `prisma migrate deploy` applies the additive migration.
3. On first boot, `milestone-startup.ts` sees `MilestoneCrossing` empty + `RatingHistorySnapshot` non-empty → runs the backfill under the sync lock as a `MILESTONE_BACKFILL` JobRun. (Manual alternative/re-run: `POST /api/admin/milestones/backfill`.)
4. Verify: JobRun SUCCESS; spot-check counts (`SELECT threshold, censored, count(*) FROM "MilestoneCrossing" GROUP BY 1,2`); expect the vast majority censored initially (history starts 2026-07) and uncensored rows only for subjects who moved across a threshold since then.
5. Next weekly DWZ / monthly FIDE import exercises the ongoing capture; confirm the import log line and that steady-state insert counts are small.

## Open questions

- **Threshold set per type**: same 1200–2200 list for FIDE as for DWZ? FIDE floors historically cut off below ~1400; a censored-heavy 1200 FIDE board may be permanently empty. (Cheap to keep the shared list and let the empty state speak; revisit with data.)
- **Add 1000 / 2400+?** 1000 would be noisy (provisional early DWZs swing hard); 2400 pools will be tiny for years. Deliberately out of v1 — the threshold list is one constant + one `VALUES` row away.
- **State semantics**: boards filter by the player's CURRENT state (join at query time). "Youngest Bavarian" therefore means "currently Bavarian" — same approximation the percentile backfill already documents. Acceptable? (Denormalizing state-at-crossing was rejected: the backfill couldn't know it anyway.)
- **Censored rows on boards**: default-off toggle vs. a separate "minimum-age" board. Plan says toggle; revisit if the "≤" rows confuse users.
- **Age display precision**: one decimal implies more precision than birth-year data carries (±0.5 y). The hint discloses it; switching the display to whole years (keeping the decimal for ordering) is a copy-only change if feedback demands it.
