# Nachwuchsschmiede-Index — Club Talent-Pipeline Leaderboard

Ranks clubs by how well they **develop youth**, not by top-board strength. The
club directory today answers "which club is strongest?" (`avgDwz`, `topDwz`);
this feature answers "which club turns kids into strong players?" — the
schach.in-style directory gets a development-focused sibling.

Related plans: `docs/plans/club-rating-directory.md` (Club table + directory),
`docs/plans/ranking-directory.md` (RankingEntry rebuild),
`docs/plans/player-percentiles-over-time.md` (percentile deltas / talent finder).

## Overview / goal

Per club, aggregate four youth-development metrics from the materialized
`RankingEntry` table (one row per human, rebuilt set-based on every ranking
refresh — `src/lib/rankings/refresh-rankings.ts`):

| Metric | Source columns on `RankingEntry` | Meaning |
|---|---|---|
| Youth headcount | `active`, `birthYear`, `clubSlug` | Active club members in the U25 bracket (DSB calendar-year rule: `birthYear >= refYear − 24`, mirroring `birthYearRangeFor("U25")` in `src/lib/rankings/age-brackets.ts`) |
| Median 12-month percentile delta | `dwzPercentileDelta12m` | Median Jahrgang-percentile movement of the club's U25 players over 12 months — the core "does this club develop players?" signal |
| Top-percentile talents | `dwzPercentile` | U25 members whose current-bracket DWZ percentile is ≥ 90 (bracket-relative, so a strong U12 counts within U12) |
| Median age-adjusted score | `dwzAgeAdjusted` | Median of the U25 members' age-adjusted DWZ (rating − same-birth-year cohort median) |

All four are **DWZ-based only**: the `Club` directory is keyed on DSB vkz club
keys (`src/lib/clubs/club-key.ts`), so `clubSlug` on `RankingEntry` is attached
via the DWZ list — FIDE-only players carry no club. A FIDE variant would be dead
columns; skip it (noted under Open questions).

Surfaces:

1. **Leaderboard page** `/public/clubs/talent-pipeline` — sortable, filterable
   (state, name), paginated, with JSON export + print (sibling-surface parity
   with the club directory and the talents page).
2. **Chips on the club detail page** `/public/clubs/[slugOrId]` — four new stat
   cards next to the existing `memberCount`/`avgDwz`/… cards, plus a link into
   the leaderboard.

Minimum-youth threshold: clubs with fewer than **`MIN_PIPELINE_YOUTH_COUNT = 5`**
U25 members are excluded from the *leaderboard* (one hot kid must not crown a
club a "Nachwuchsschmiede"), but their chips still render on the club detail
page. The threshold lives in the query layer, not in the stored data, so it can
be tuned without a refresh.

## Data model changes

`Club` model (`prisma/schema.prisma:1273`) gains five columns — same style as
the existing refresh-computed aggregates (`memberCount`, `avgDwz`, …):

```prisma
model Club {
  // ... existing fields unchanged ...
  // Talent-pipeline aggregates over RankingEntry (U25 = birthYear >= refYear-24),
  // recomputed set-based at the end of every ranking refresh. DWZ-based only —
  // clubSlug is attached via the DWZ list, FIDE-only players carry no club.
  youthCount             Int       @default(0)
  youthDeltaMedian12m    Float?    // median dwzPercentileDelta12m of U25 members, 1 decimal
  youthTop10Count        Int       @default(0) // U25 members with dwzPercentile >= 90
  youthAgeAdjustedMedian Int?      // median dwzAgeAdjusted of U25 members, rounded
  talentComputedAt       DateTime? // last talent-pass write; NULL = never (self-heal signal)
}
```

No new indexes: the `Club` table holds a few thousand rows (German club count ≈
2.7k), so every leaderboard sort is a trivial full sort — the same reasoning
that left the `*PercentileDelta*` columns unindexed. `RatingListEntry` is
untouched (hard rule: no new indexes on the import hot path).

### Migration SQL (hand-authored, additive)

`prisma/migrations/<timestamp>_add_club_talent_pipeline/migration.sql`:

```sql
-- Club talent-pipeline aggregates (Nachwuchsschmiede-Index). Club is a derived
-- directory recomputed from RankingEntry after every ranking refresh, so the
-- columns start at their empty defaults and fill on the next refresh — no
-- backfill here. ADD COLUMN with a constant default is metadata-only in PG11+
-- (instant on ~3k rows). No indexes: the table is small, sorts are full-sorts.
ALTER TABLE "Club" ADD COLUMN "youthCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Club" ADD COLUMN "youthDeltaMedian12m" DOUBLE PRECISION;
ALTER TABLE "Club" ADD COLUMN "youthTop10Count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Club" ADD COLUMN "youthAgeAdjustedMedian" INTEGER;
ALTER TABLE "Club" ADD COLUMN "talentComputedAt" TIMESTAMP(3);
```

Then `npx prisma generate`. (Worktree note: hand-author the migration file —
no DB url in the worktree shell; see memory `project_worktree_bootstrap.md`.)

## Refresh-job changes

### Where the pass runs

Ordering matters: the sync paths (`src/lib/rating-lists/dwz-sync.ts:47-56`,
mirrored in `fide-sync.ts`) run `refreshClubsForSync` **first**, then
`refreshRankingsForSync` — `RankingEntry.clubSlug` is attached by joining
`Club` during the rankings rebuild (`refresh-rankings.ts:343`). The talent
aggregates consume `RankingEntry`, so they must run **after** the rankings
rebuild. Hook them into the tail of `refreshRankings()`
(`src/lib/rankings/refresh-rankings.ts:381`), after the rebuild transaction and
`ANALYZE`, not into `refreshClubs()` (which streams `RatingListEntry` through
Node and runs too early).

New module: `src/lib/clubs/refresh-club-talent.ts`

```ts
export interface ClubTalentResult {
  /** Clubs that received non-empty aggregates. */
  updatedCount: number;
  /** Clubs reset because no active RankingEntry member remains. */
  resetCount: number;
}
export async function updateClubTalentAggregates(): Promise<ClubTalentResult>;
```

Called at the end of `refreshRankings()`; its counts are appended to
`RefreshRankingsResult` (new fields `clubTalentUpdated`, `clubTalentReset`) and
the `refreshRankingsForSync` log line, so the pass shows up in live admin job
logs and persisted `JobRun` output like every other refresh stage.

### The SQL (entirely inside Postgres, matching the rebuild style)

Two set-based statements — one grouped scan over `RankingEntry` (~826k rows on
prod-scale data, hash aggregate over ≤ ~3k club slugs, a few seconds), one
anti-join reset. Node memory stays flat; nothing streams through JS.

```sql
-- Statement 1: aggregate + upsert onto matching clubs.
WITH ref AS (SELECT extract(year FROM now())::int AS yr),
agg AS (
  SELECT
    r."clubSlug" AS slug,
    (count(*) FILTER (WHERE r."birthYear" >= f.yr - 24))::int AS youth_count,
    round((percentile_cont(0.5) WITHIN GROUP (ORDER BY r."dwzPercentileDelta12m")
       FILTER (WHERE r."birthYear" >= f.yr - 24))::numeric, 1)::float8 AS youth_delta_median,
    (count(*) FILTER (WHERE r."birthYear" >= f.yr - 24
                        AND r."dwzPercentile" >= 90))::int AS youth_top10,
    round(percentile_cont(0.5) WITHIN GROUP (ORDER BY r."dwzAgeAdjusted")
       FILTER (WHERE r."birthYear" >= f.yr - 24))::int AS youth_adj_median
  FROM "RankingEntry" r CROSS JOIN ref f
  WHERE r.active AND r."clubSlug" IS NOT NULL
  GROUP BY r."clubSlug"
)
UPDATE "Club" c SET
  "youthCount"             = a.youth_count,
  "youthDeltaMedian12m"    = a.youth_delta_median,
  "youthTop10Count"        = a.youth_top10,
  "youthAgeAdjustedMedian" = a.youth_adj_median,
  "talentComputedAt"       = now()
FROM agg a
WHERE c.slug = a.slug;

-- Statement 2: reset clubs with no active ranked member left (mirrors the
-- zero-out-not-delete rule of refreshClubs — geo and identity survive).
UPDATE "Club" c SET
  "youthCount" = 0, "youthDeltaMedian12m" = NULL,
  "youthTop10Count" = 0, "youthAgeAdjustedMedian" = NULL,
  "talentComputedAt" = now()
WHERE NOT EXISTS (
  SELECT 1 FROM "RankingEntry" r WHERE r."clubSlug" = c.slug AND r.active
);
```

Notes, all verified against the existing rebuild SQL:

- The `birthYear >= yr - 24` U25 cut is the exact CASE-ladder rule from
  `REBUILD_SQL` (`refresh-rankings.ts:181`) and `birthYearRangeFor("U25")` —
  the plan's integration test pins the SQL to the TS helper, same pattern the
  rebuild test uses for `narrowestBracket()` / `ageAdjustedRating()`.
- `percentile_cont ... FILTER` skips NULL deltas/scores implicitly (aggregates
  ignore NULLs), so a club whose youths all lack 12 months of snapshot history
  gets `youthDeltaMedian12m = NULL` — honest "no data yet", not 0.
- Median delta rounds to 1 decimal (matches the stored delta precision); median
  age-adjusted rounds to an integer (matches the `Int` score columns).
- No per-metric `MIN_COHORT_SIZE` gate here: the underlying `dwzPercentile*` /
  `dwzAgeAdjusted` values are already NULL-gated on cohort size (< 30) by the
  rebuild, and club-level thinness is handled by the leaderboard threshold.
- The pass runs **outside** the rebuild transaction (after `ANALYZE`), so the
  DELETE+INSERT tx stays as short as today; if the process dies between rebuild
  and talent pass, the next refresh — or the startup catch-up below — repairs it.
- Run it under the same caller contract as the rebuild: all callers hold the
  rating-list sync lock already; `updateClubTalentAggregates` itself never
  needs the lock separately because it is only invoked from `refreshRankings()`.

### Startup self-heal (`src/lib/rankings/ranking-refresh-startup.ts`)

The age-adjusted deploy taught us that a schema-extension deploy leaves new
derived columns NULL until the next sync (`ranking-refresh-startup.ts:10-18`).
Extend `rankingRefreshCatchupIfNeeded()` with a cheap third check: when
`RankingEntry` is populated, clubs exist, **and** `Club.talentComputedAt` is
NULL on every club with `memberCount > 0`, call `updateClubTalentAggregates()`
directly (no full rebuild needed — the source table is already populated).
Precondition on "an active RankingEntry row with a clubSlug exists" so an
empty database doesn't re-run the pass every restart.

## API / query layer

### Query module — `src/lib/clubs/talent-pipeline-query.ts`

Mirrors `src/lib/clubs/directory-query.ts` (shared by page, API, export):

```ts
export const MIN_PIPELINE_YOUTH_COUNT = 5;

export const PIPELINE_SORTS = [
  "youthDelta_desc",     // default — the development signal
  "youthCount_desc",
  "youthTop10_desc",
  "youthAgeAdjusted_desc",
  "name_asc",
] as const;
export type PipelineSort = (typeof PIPELINE_SORTS)[number];

export const PIPELINE_ORDER_BY: Record<PipelineSort, Prisma.ClubOrderByWithRelationInput[]>;
// each: [{ <column>: { sort: "desc", nulls: "last" } }, { name: "asc" }]
// NULL medians sort last so "no data yet" clubs never outrank measured ones.

export function buildPipelineWhere(f: { q: string; state: string }): Prisma.ClubWhereInput;
// { memberCount: { gt: 0 }, youthCount: { gte: MIN_PIPELINE_YOUTH_COUNT },
//   ...name contains / state equals filters }

export function parsePipelineSort(raw: string | null | undefined): PipelineSort;
export const PIPELINE_SUMMARY_SELECT; // slug, name, city, state, memberCount + the 4 metrics
export async function queryTalentPipeline(params): Promise<PipelinePage>; // count + findMany, page/pageSize/total
```

Filters: `state` (dropdown fed by `STATE_SLUGS` values from
`src/lib/rankings/presets.ts` — `Club.state` uses the same offline-gazetteer
spelling) and free-text `q` on the club name. Pagination reuses the directory's
`DEFAULT_PAGE_SIZE = 24` convention. This is an aggregate over a ≤ ~3k-row
materialized table — bounded, so simple page/pageSize pagination is correct and
cheap (no deep-offset cap needed, unlike the 826k-row player rankings).

### Zod schema — `src/lib/validations/club-talent-pipeline-query.ts`

Modeled on `src/lib/validations/talent-query.ts`: `sort` (enum, default
`youthDelta_desc`), `state` (trimmed, 1..64, optional), `q` (trimmed, max 100,
optional), `page` (coerced int ≥ 1, default 1). Unknown values fail closed:
400 on the API, `notFound()` on the page.

### API route — `src/app/api/public/clubs/talent-pipeline.json/route.ts`

Follow `.claude/skills/add-api-route` when implementing. Same contract as the
existing `/api/public/clubs/export.json`: public unauthenticated GET, Zod-parse
the query, per-IP rate limit via `consumeRateLimit` (same 60/min budget as
`clubs-directory`), errors via `await getTranslations("apiError")`, response =
the current leaderboard view unpaginated (it is ≤ ~3k rows of 9 scalar fields).
Powers the `PublicJsonExportButton` on the page.

## UI

### Leaderboard page — `src/app/public/clubs/talent-pipeline/page.tsx`

Server component, `export const dynamic = "force-dynamic"`, modeled 1:1 on the
talents page (`src/app/public/players/talents/page.tsx`): resolve+validate
search params (invalid → `notFound()` from `generateMetadata` so the status is
a real 404), `buildPageTitle` metadata, `PublicJsonExportButton` +
`PublicPrintButton` row, filter bar, `aria-live` result count, table, empty
state, prev/next pagination via `pageHref()` that omits default params.

Components (in `src/components/clubs/`, following the QA harness in
`src/components/CLAUDE.md` — matrix, axe, snapshots, i18n parity):

- `talent-pipeline-filter-bar.tsx` (client) — sort select, state select, name
  input; URL-driven like `src/components/rankings/talent-filter-bar.tsx`.
- `talent-pipeline-table.tsx` — server-renderable plain table like
  `src/components/rankings/talent-table.tsx`: rank, club name (link to
  `/public/clubs/<slug>`), city/state, members, youth count, median Δ12m
  (signed, 1 decimal, green/red like the talents delta column), top-10% count,
  median age-adjusted (signed int). Column-header `title` hints explain each
  metric (sweep rule: every metric column gets a hint, not just the new ones).

Empty states (each honest about *why*, mirroring `talents.emptyState`):

- No club meets the filter → `clubs.pipelineNoResults`.
- Data not yet computed (all `talentComputedAt` NULL, e.g. minutes after
  deploy before the first refresh) → same empty state text explains data
  arrives with the next rating-list refresh (`clubs.pipelineEmptyState`).
- Threshold note under the table: `clubs.pipelineThresholdNote` ("only clubs
  with at least 5 U25 members are ranked") — no silent truncation.
- Source note: reuse `rankings.sourceNote` convention (DWZ list vintage).

### Club detail chips — `src/app/public/clubs/[slugOrId]/page.tsx`

Extend `findClub()`'s select with the four metric columns and append four
`Stat` cards to the existing stat row (`page.tsx:92-98`): youth count, median
Δ12m ("+3.4" / "—"), top-10% talents, median age-adjusted. NULL → "—" like
`avgDwz`. Below the stat row, add a link to
`/public/clubs/talent-pipeline` (`clubs.pipelineLink`) next to the existing
`rankings.clubRankingLink`. Chips render regardless of the leaderboard
threshold — the threshold only gates *ranking*.

### Cross-links (sibling-surface sweep)

- `/public/clubs` directory page (`src/app/public/clubs/page.tsx`): add the
  `clubs.pipelineLink` next to the existing `rankings.entryLink`.
- `/public/players/talents` page: add a `clubs.pipelineLink` ("which clubs
  produce these talents?") next to the existing `talentIndexLink`.
- `src/app/sitemap.ts`: add `/public/clubs/talent-pipeline` (static path,
  `"/public/clubs"` is already listed at line 22); extend
  `src/app/__tests__/sitemap.test.ts`.

### Seven-tournament-types note

N/A, justified: this feature reads only the rating-list-derived directories
(`RatingListEntry` → `RankingEntry` → `Club`). It never touches tournament
setup, pairings, or rounds, so the `SWISS`/…/`KNOCKOUT_TEAM` sweep does not
apply to any of its surfaces.

## i18n keys

Author in `messages/de.json` + `messages/en.json`, then propagate to all 31
locales (key-parity enforced by `src/i18n/__tests__/translations.test.ts`).

Under `clubs.*` (existing namespace of the directory/detail pages):

| Key | de (draft) |
|---|---|
| `pipelineTitle` | "Nachwuchsschmiede-Index" |
| `pipelineSubtitle` | "Vereine, sortiert nach Jugendentwicklung — nicht nach Spitzenstärke." |
| `pipelineLink` | "Nachwuchsschmiede-Index ansehen" |
| `pipelineEmptyState` | "Noch keine Daten — die Kennzahlen entstehen mit der nächsten Aktualisierung der Wertungslisten." |
| `pipelineNoResults` | "Keine Vereine für diese Filter." |
| `pipelineThresholdNote` | "Gelistet werden Vereine mit mindestens {min} aktiven U25-Mitgliedern." |
| `colYouthCount` / `statYouthCount` | "U25-Mitglieder" |
| `colYouthDelta` / `statYouthDelta` | "Median ΔPerzentil (12 M)" |
| `colYouthTop10` / `statYouthTop10` | "Top-10 %-Talente" |
| `colYouthAgeAdjusted` / `statYouthAgeAdjusted` | "Median altersbereinigt" |
| `hintYouthCount`, `hintYouthDelta`, `hintYouthTop10`, `hintYouthAgeAdjusted` | column/stat tooltips explaining each metric |
| `sort_youthDelta_desc`, `sort_youthCount_desc`, `sort_youthTop10_desc`, `sort_youthAgeAdjusted_desc`, `sort_name_asc_pipeline`* | sort labels (*reuse `sort_name_asc` if the label fits) |

Plus `pageTitle.clubTalentPipeline` for `buildPageTitle`. API errors reuse the
existing `apiError.*` keys — no new ones needed.

## Test plan (TDD — write failing tests first)

### Unit (vitest, alongside source)

`src/lib/clubs/__tests__/talent-pipeline-query.test.ts` (pure builders):

- `parsePipelineSort`: each valid sort round-trips; unknown/`null`/empty →
  default `youthDelta_desc`.
- `buildPipelineWhere`: always contains `memberCount.gt: 0` and
  `youthCount.gte: MIN_PIPELINE_YOUTH_COUNT`; `q`/`state` add and omit
  correctly; empty strings add nothing.
- `PIPELINE_ORDER_BY`: every sort has a `name` tiebreak; every nullable metric
  sorts `nulls: "last"` (regression guard — a NULL-median club must never rank
  above a measured one).
- Schema (`src/lib/validations/__tests__/club-talent-pipeline-query.test.ts`):
  defaults, page coercion, rejection of unknown sort, over-long `q`/`state`.

`src/lib/clubs/__tests__/refresh-club-talent.test.ts` (SQL-shape tests, db
mocked like `refresh-clubs.test.ts`): both statements issued; result counts
mapped; U25 cut expression matches `birthYearRangeFor("U25", refYear)`.

### Integration (real Postgres, `describe.runIf(DATABASE_URL)`)

Extend `src/lib/rankings/__tests__/refresh-rankings.integration.test.ts` —
**do not add refresh runs**: the suite deliberately runs exactly two global
refreshes (~1 min each on the full-scale dev DB; see memory
`project_dev_db_full_scale.md`). Seed the extra fixtures up front and assert
after the existing runs:

- Club with 6 U25 members (mixed deltas incl. NULLs, one `dwzPercentile ≥ 90`,
  known `dwzAgeAdjusted` values): all four aggregates match hand-computed
  medians/counts; median-of-even-count uses `percentile_cont` interpolation.
- Club with **no youth** (adults only): `youthCount = 0`, both medians NULL,
  `youthTop10Count = 0`, `talentComputedAt` set.
- Club whose youths have **no 12m snapshot history**: `youthCount > 0` but
  `youthDeltaMedian12m` NULL.
- Passive-only (inactive) youths do not count.
- Vanished club (second refresh run): aggregates reset to 0/NULL, geo survives.
- Idempotence: re-running the pass yields identical aggregates.

`ranking-refresh-startup.test.ts`: extend with the new self-heal branch —
populated `RankingEntry` + all-NULL `talentComputedAt` triggers the pass once;
empty DB does not loop.

### Components (QA harness per `src/components/CLAUDE.md`)

`talent-pipeline-table` and `talent-pipeline-filter-bar`: render matrix, axe
pass, snapshot, i18n key existence. Signed-delta formatting (+/−, 1 decimal,
"—" for NULL) unit-tested.

### e2e (Playwright)

- `e2e/tests/api/clubs/talent-pipeline.spec.ts` (api project): 200 + response
  shape, sort/filter params respected, unknown sort → 400, rate-limit header
  sanity — mirroring `club-directory.spec.ts`.
- `e2e/tests/ui/clubs/club-pages.spec.ts` (extend): leaderboard page renders
  with title + table-or-empty-state; club detail page shows the four new stat
  cards; pipeline link navigates.

i18n parity across 31 locales is enforced automatically by the existing
translations test.

## Migration impact (mandatory ritual, `prisma/CLAUDE.md`)

1. **What survives** — every existing `Club` row and column untouched,
   including imported geo (`zps`/`postalCode`/`city`/`state`/lat/long), slugs
   (public URLs), and all current aggregates. All other tables untouched.
2. **What changes** — five new columns on `Club`: two `INTEGER NOT NULL
   DEFAULT 0`, two nullable, one nullable timestamp. No backfill in the
   migration: `Club` is a derived directory; values arrive with the next
   ranking refresh (or the startup self-heal).
3. **Lock type + duration** — `ALTER TABLE … ADD COLUMN` takes ACCESS
   EXCLUSIVE, but with constant/NULL defaults it is metadata-only in PG16: no
   table rewrite, milliseconds on the ~3k-row prod table. No index builds.
4. **Rollback path** — additive and unread-by-old-code, so plain revert works:
   `ALTER TABLE "Club" DROP COLUMN "youthCount", DROP COLUMN
   "youthDeltaMedian12m", DROP COLUMN "youthTop10Count", DROP COLUMN
   "youthAgeAdjustedMedian", DROP COLUMN "talentComputedAt";` +
   `npx prisma migrate resolve --rolled-back <migration>`. Deploying the old
   app image against the migrated schema is also safe (columns simply unread).

## Rollout / backfill

1. Merge; deploy to openpairing01 (pull + rebuild per
   `project_prod_deploy_topology.md`); `prisma migrate deploy` runs the
   instant additive migration.
2. On app start, `rankingRefreshCatchupIfNeeded()` detects all-NULL
   `talentComputedAt` with populated `RankingEntry` and runs
   `updateClubTalentAggregates()` once (seconds) — **no manual backfill step
   and no full rebuild needed**, because the pass reads the already-populated
   `RankingEntry`. Until it runs, the page shows the honest
   `pipelineEmptyState`.
3. Every subsequent DWZ/FIDE sync refreshes the aggregates automatically at
   the end of `refreshRankingsForSync` (visible in the admin job log line).
4. Verify on prod: job log shows `clubTalent updated=… reset=…`;
   `/public/clubs/talent-pipeline` ranks; a known youth-strong club's detail
   page shows non-NULL chips.

Perf constraints honored (memory `feedback_import_perf_small_server.md`): the
pass is two server-side SQL statements, zero rows streamed through Node, no
new indexes on `RatingListEntry` (or anywhere), and it adds single-digit
seconds to a refresh that already runs ~70s on prod-scale data.

## Open questions

1. **Composite index?** The feature is named "Index" but this plan ships four
   sortable metrics with median-Δ12m as the default sort, no blended score. A
   weighted composite (e.g. z-scored blend) is easy to add later as one more
   computed column, but weights are a product decision — defer.
2. **Top-10% scope** — implemented as U25-only (`birthYear >= yr−24 AND
   dwzPercentile >= 90`), which fits "youth development" since percentiles are
   bracket-relative. If the product intent was *all* members ≥ 90th percentile
   (club strength flavor), flip the filter — one line in the SQL + rename.
3. **U25 vs. selectable bracket** — the leaderboard could offer a bracket
   selector (U12/U16/U25) like the talent finder, but that requires per-bracket
   aggregates (columns × brackets) or on-the-fly aggregation over
   `RankingEntry`. On-the-fly GROUP BY per request over 826k rows is feasible
   (~hundreds of ms) but conflicts with the materialize-everything pattern —
   parked; revisit on demand.
4. **SEO preset landings** (per-state pipeline pages à la
   `rankings/presets.ts`) — skipped for v1; the `state` query param covers it,
   and crawlable preset paths can be added later without URL churn.
5. **`talents.json`-style delta window on club level** (1m/3m/6m) — the player
   talent finder needed short windows for early usefulness; club medians over
   1m would be extremely noisy. 12m only for v1.
