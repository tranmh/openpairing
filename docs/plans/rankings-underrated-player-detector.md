# Rankings: Underrated-Player Detector (Performance-vs-Rating Gap)

Detect players whose actual game results on this platform consistently outperform
their published DWZ — one rating-evaluation cycle before the momentum features
(percentile deltas, age-adjusted rating) can see it, because those only move when
a new rating list is imported. This is the **first rankings feature that reads
game-level data** (`Pairing` / `BoardPairing`) instead of rating-list imports.

Ships as:

1. **"Perf gap" leaderboard** — `/public/players/perf-gap`, a talents-style page
   sorted by `dwzPerfGap` (tournament performance over the rolling last 12 months
   minus published DWZ), plus a `perf-gap.json` public API.
2. **Profile chip** — on `/public/players/[slugOrId]`:
   *"+140 vs. DWZ über 32 Partien — die Wertung hinkt hinterher."*

Related plans (audited for overlap): `docs/plans/player-percentiles-over-time.md`
(percentile deltas — list-import driven), the age-adjusted rating work
(`RankingEntry.*AgeAdjusted`), and the ingest-hub initiative (grows the game pool
this feature reads — see Perf section). No plan currently touches per-game
aggregation into `RankingEntry`.

---

## 1. The performance-rating formula & game→person aggregation

This is the core; everything below hangs off it. All facts here were verified
against `prisma/schema.prisma` and `src/lib/rankings/refresh-rankings.ts` at
commit `3fa1e4e`.

### 1.1 Which rows are "games"

Two tables carry individual game results, both with the same shape
(`prisma/schema.prisma`):

- `Pairing` — individual tournaments (`SWISS`, `ROUND_ROBIN`, `WAM`, `KNOCKOUT`):
  `result GameResult @default(NOT_PLAYED)`, `whitePlayerId String` (required),
  `blackPlayerId String?` (nullable = bye), `roundId → Round → tournamentId`.
- `BoardPairing` — team tournaments (`SWISS_TEAM`, `RR_TEAM`, `KNOCKOUT_TEAM`):
  same `result` / `whitePlayerId` / `blackPlayerId?`, reached via
  `teamPairingId → TeamPairing.roundId → Round → tournamentId`.

So **all seven tournament types are covered by a two-branch `UNION ALL`** —
individual types through `Pairing`, team types through `BoardPairing`.
(`TeamPairing.homeScore/awayScore` are match-level aggregates; the per-game truth
for team events is `BoardPairing`.) KO multi-game matches store one
`Pairing`/`BoardPairing` row per game, so no special-casing per type is needed.

### 1.2 Which results count

`GameResult` enum (verified): `WHITE_WIN, BLACK_WIN, DRAW, WHITE_WIN_FORFEIT,
BLACK_WIN_FORFEIT, DOUBLE_FORFEIT, BYE, HALF_POINT_BYE, ZERO_POINT_BYE,
NOT_PLAYED`.

Only games that were actually played over the board count:

| result | counts as |
|---|---|
| `WHITE_WIN` | white W, black L |
| `BLACK_WIN` | white L, black W |
| `DRAW` | D for both |
| `*_FORFEIT`, `DOUBLE_FORFEIT` | **excluded** (no game played — same rule as `calculatePerformance` in `src/lib/tiebreak/performance.ts`, which filters `isForfeit`) |
| `BYE`, `HALF_POINT_BYE`, `ZERO_POINT_BYE`, `NOT_PLAYED` | **excluded** |

Each qualifying row explodes into **two person-perspective rows** (white's and
black's), each carrying `(subjectPlayerId, opponentPlayerId, score ∈ {1, 0.5, 0})`.
Rows with `blackPlayerId IS NULL` never carry a countable result, but the SQL
still guards on it.

Note: an Armageddon `DRAW` (black advances in KO tiebreak stages) is still a
draw for performance purposes — we measure playing strength, not advancement.

### 1.3 Opponent rating

**Correction to the original brief:** `ratingNationalAtStart` lives on
**`Player`**, not on `Pairing`/`BoardPairing`. It is the tournament-start DWZ
snapshot, `NULL` until R1 is generated, then frozen; `0` is the "unset / unrated
at freeze" sentinel (see `resolveStartRating` in
`src/lib/pairing/rating-snapshot.ts` and
`docs/plans/freeze-rating-at-tournament-start.md`).

Opponent rating per game, mirroring `resolveStartRating`:

```sql
CASE WHEN opp."ratingNationalAtStart" > 0 THEN opp."ratingNationalAtStart"
     ELSE NULLIF(opp."ratingNational", 0)
END
```

Games against **unrated opponents (resolves to NULL) are excluded entirely** —
they contribute neither to the opponent-rating average nor to W/L/n. This is the
FIDE-style "rated games only" convention. It deliberately deviates from
`calculatePerformance` (tiebreak), which substitutes the tournament's
`unratedHandling` policy rating: a per-tournament arbiter-chosen placeholder
would inject arbitrary numbers into a cross-tournament metric. (Open question 5.)

DWZ only in v1: the gap compares against published DWZ, so the opponent basis is
the national rating. A FIDE variant later would use
`ratingInternationalAtStart` the same way.

### 1.4 Tournament gating & the 12-month window

A game qualifies when its tournament satisfies:

- `timeControlType = 'STANDARD'` (`TimeControlType` enum: `STANDARD | RAPID |
  BLITZ`) — DWZ is a standard-play rating; rapid/blitz games would pollute the
  gap. (Open question 4 covers whether to relax this.)
- Game date within the rolling window:
  `game_date >= now() - interval '12 months'` where
  `game_date = COALESCE(t."dateTo", t."dateFrom", r."updatedAt")`
  (`Tournament.dateFrom/dateTo` are nullable; `Round.updatedAt` — the result-entry
  time — is the fallback anchor). Open question 3.
- No `status` / `visibility` gate in v1: `SETUP` tournaments have no completed
  pairings anyway, and results from `IN_PROGRESS` events are exactly the "early
  signal" this feature is for. `DRAFT` visibility hides a tournament page, not
  the aggregate statistic (no game or tournament is identifiable from a gap
  number). Flagged in open question 4.
- **Not** gated on `ratedNational` — unrated-for-DWZ events are still evidence
  of playing strength; that is much of the feature's value.

### 1.5 Person identity (cross-tournament)

`Player` rows carry `pkz String?` and `fideId String?`. `RankingEntry.personKey`
is **fideId-first** (verified in `REBUILD_SQL`, `src/lib/rankings/refresh-rankings.ts`):

```sql
COALESCE('fide:' || fide_id, 'pkz:' || pkz)
```

A tournament `Player` row may have only one of the two keys while the person's
`RankingEntry` has both (e.g. games entered with pkz only, while the rating list
knows the fideId). To merge without double counting, aggregate games into **two
disjoint buckets** and join both at insert time:

- **fide bucket**: rows where `btrim(fideId) <> ''` → key `btrim(fideId)`.
  (A row with both keys lands here, matching the fideId-first rule.)
- **pkz bucket**: rows where fideId is empty but `btrim(pkz) <> ''` → key
  `btrim(pkz)`.
- Rows with neither key are skipped — they cannot be linked to a person
  (open question 2).

Every `Player` row contributes to exactly one bucket, so at insert time the two
bucket aggregates for one `RankingEntry` (joined `ON pf.fide_id = x.fide_id` and
`ON pp.pkz = x.pkz`) are disjoint and can be summed:

```
n     = COALESCE(pf.n, 0)  + COALESCE(pp.n, 0)
sumR  = COALESCE(pf.sum_opp, 0) + COALESCE(pp.sum_opp, 0)
w − l = COALESCE(pf.wl, 0) + COALESCE(pp.wl, 0)
```

This mirrors the candidate-key ladder `findRankingPerson` already uses in
`src/lib/rankings/profile-chips.ts` (try `fide:` then `pkz:`), just set-based.

### 1.6 The formula

With `n` = qualifying games, `W`/`L` = wins/losses among them
(`W − L = Σscore·2 − n`, but we sum `w_minus_l` directly):

```
Tperf      = round( sumOppRating / n  +  400 · (W − L) / n )
dwzPerfGap = Tperf − publishedDwz          (publishedDwz = RankingEntry.dwz)
```

Materialized only when `n >= MIN_PERF_GAMES = 10` **and** `RankingEntry.dwz IS
NOT NULL`; otherwise `dwzPerfGap = NULL`. `perfGameCount = n` is materialized
whenever `n > 0` (the profile chip can then explain "only 6 rated games in the
last 12 months" instead of silently vanishing).

Consistency check: `400·(W−L)/n ≡ 400·(2·scorePercent − 1)`, the exact formula
`calculatePerformance` uses (including the ±400 bound at 100 %/0 % scores, which
falls out of the identity — no explicit cap needed). A pure TS twin
`performanceRating()` in a new `src/lib/rankings/perf-gap.ts` implements the same
arithmetic; the rebuild integration test pins the SQL to it, exactly the pattern
the age-adjusted score uses (`age-adjusted.ts` ↔ `cohort_median` CTE).

```ts
// src/lib/rankings/perf-gap.ts  (pure, db-free — importable by Client Components)
export const MIN_PERF_GAMES = 10;
export const PERF_WINDOW_MONTHS = 12;

export interface PerfInput {
  sumOpponentRating: number; // over rated, played games only
  wins: number;
  draws: number;
  losses: number;
}

/** Tperf = avg(opp) + 400·(W−L)/n, rounded. Null when n < MIN_PERF_GAMES. */
export function performanceRating(input: PerfInput): number | null;

/** Tperf − publishedDwz; null when either side is null. */
export function perfGap(input: PerfInput, publishedDwz: number | null): number | null;
```

---

## 2. Data model changes

Two new nullable columns + one leaderboard index on `RankingEntry`
(`prisma/schema.prisma`), following the exact pattern of the age-adjusted /
delta columns:

```prisma
model RankingEntry {
  // …existing fields…

  // Underrated-player detector (docs/plans/rankings-underrated-player-detector.md):
  // tournament performance over the platform's games in the last 12 months
  // (STANDARD time control, rated + played games only, MIN_PERF_GAMES = 10)
  // minus the published DWZ. Positive = results outrun the rating.
  // perfGameCount is set whenever the person has >= 1 qualifying game, so the
  // profile chip can explain a missing gap; dwzPerfGap only when the count
  // reaches MIN_PERF_GAMES and the person has a published DWZ.
  dwzPerfGap    Int?
  perfGameCount Int?

  @@index([active, dwzPerfGap(sort: Desc)])
}
```

Migration (hand-authored, additive — worktree convention;
`prisma/migrations/<timestamp>_add_perf_gap_columns/migration.sql`):

```sql
ALTER TABLE "RankingEntry" ADD COLUMN "dwzPerfGap" INTEGER;
ALTER TABLE "RankingEntry" ADD COLUMN "perfGameCount" INTEGER;
CREATE INDEX "RankingEntry_active_dwzPerfGap_idx"
  ON "RankingEntry"("active", "dwzPerfGap" DESC);
```

No new columns or indexes on `Pairing`, `BoardPairing`, `Player`, or
`RatingListEntry` — the rebuild reads existing FK indexes, and the
import/result-entry hot paths gain nothing (same rule that keeps ranking indexes
off `RatingListEntry`).

## 3. Refresh-job changes (`src/lib/rankings/refresh-rankings.ts`)

Extend `REBUILD_SQL` — stays one set-based `INSERT … SELECT`, nothing streams
through Node. New CTEs (sketch; final SQL is pinned by the integration test):

```sql
-- Games played on the platform in the rolling window, one row per PERSPECTIVE.
perf_games AS (
  SELECT g.subject_id, g.opponent_id, g.score
  FROM (
    -- individual tournaments
    SELECT p."whitePlayerId" AS subject_id, p."blackPlayerId" AS opponent_id,
           CASE p.result WHEN 'WHITE_WIN' THEN 1.0 WHEN 'DRAW' THEN 0.5 ELSE 0.0 END AS score,
           r."tournamentId", r."updatedAt" AS round_updated
    FROM "Pairing" p JOIN "Round" r ON r.id = p."roundId"
    WHERE p.result IN ('WHITE_WIN','BLACK_WIN','DRAW') AND p."blackPlayerId" IS NOT NULL
    UNION ALL
    SELECT p."blackPlayerId", p."whitePlayerId",
           CASE p.result WHEN 'BLACK_WIN' THEN 1.0 WHEN 'DRAW' THEN 0.5 ELSE 0.0 END,
           r."tournamentId", r."updatedAt"
    FROM "Pairing" p JOIN "Round" r ON r.id = p."roundId"
    WHERE p.result IN ('WHITE_WIN','BLACK_WIN','DRAW') AND p."blackPlayerId" IS NOT NULL
    UNION ALL
    -- team tournaments: identical two perspectives over BoardPairing,
    -- joined via TeamPairing to reach the round/tournament
    …
  ) g
  JOIN "Tournament" t ON t.id = g."tournamentId"
  WHERE t."timeControlType" = 'STANDARD'
    AND COALESCE(t."dateTo", t."dateFrom", g.round_updated)
        >= now() - interval '12 months'
),
-- Attach identity + opponent rating; drop unrated opponents and unlinked subjects.
perf_rated AS (
  SELECT
    NULLIF(btrim(sp."fideId"), '') AS fide_id,
    NULLIF(btrim(sp.pkz), '')      AS pkz,
    g.score,
    CASE WHEN op."ratingNationalAtStart" > 0 THEN op."ratingNationalAtStart"
         ELSE NULLIF(op."ratingNational", 0) END AS opp_rating
  FROM perf_games g
  JOIN "Player" sp ON sp.id = g.subject_id
  JOIN "Player" op ON op.id = g.opponent_id
),
perf_by_fide AS (           -- rows WITH a fideId (fideId-first, like personKey)
  SELECT fide_id, count(*)::int AS n, sum(opp_rating) AS sum_opp,
         sum(CASE WHEN score = 1 THEN 1 WHEN score = 0 THEN -1 ELSE 0 END)::int AS wl
  FROM perf_rated
  WHERE fide_id IS NOT NULL AND opp_rating IS NOT NULL
  GROUP BY fide_id
),
perf_by_pkz AS (            -- pkz-only rows (disjoint from perf_by_fide)
  SELECT pkz, count(*)::int AS n, sum(opp_rating) AS sum_opp,
         sum(CASE WHEN score = 1 THEN 1 WHEN score = 0 THEN -1 ELSE 0 END)::int AS wl
  FROM perf_rated
  WHERE fide_id IS NULL AND pkz IS NOT NULL AND opp_rating IS NOT NULL
  GROUP BY pkz
),
perf AS (                   -- merge both buckets per RankingEntry person
  SELECT x.person_key,
         COALESCE(pf.n, 0) + COALESCE(pp.n, 0)                 AS n,
         COALESCE(pf.sum_opp, 0) + COALESCE(pp.sum_opp, 0)     AS sum_opp,
         COALESCE(pf.wl, 0) + COALESCE(pp.wl, 0)               AS wl
  FROM combined x
  LEFT JOIN perf_by_fide pf ON pf.fide_id = x.fide_id
  LEFT JOIN perf_by_pkz  pp ON pp.pkz     = x.pkz
  WHERE COALESCE(pf.n, 0) + COALESCE(pp.n, 0) > 0
)
```

In the final `SELECT` (new expressions in the column list, `perf` joined
`LEFT JOIN perf pr ON pr.person_key = x.person_key`):

```sql
CASE WHEN pr.n >= ${MIN_PERF_GAMES} AND x.dwz IS NOT NULL
     THEN round(pr.sum_opp::numeric / pr.n + 400.0 * pr.wl / pr.n)::int - x.dwz
END                                            AS "dwzPerfGap",
pr.n                                           AS "perfGameCount"
```

`MIN_PERF_GAMES` is interpolated from `./perf-gap.ts` the same way
`MIN_COHORT_SIZE` already is from `./percentile.ts`.

Also:

- **`COUNTS_SQL`** gains `perfGapCount` (`count(*) FILTER (WHERE "dwzPerfGap" IS
  NOT NULL)`) and `RefreshRankingsResult` + the `refreshRankingsForSync` log line
  gain the field — operators can see coverage grow.
- **Startup self-heal** (`src/lib/rankings/ranking-refresh-startup.ts`): extend
  the existing schema-extension detector (built for the age-adjusted columns)
  with a perf-gap branch — directory non-empty, `perfGameCount` entirely NULL,
  **and** at least one qualifying game exists (cheap `EXISTS` over
  `Pairing`/`BoardPairing` with a played result) → rebuild once. The
  data-exists precondition keeps a games-less install from rebuilding every
  restart, same as the birth-year guard there.
- **Cadence caveat** (document in code): the rebuild runs post rating-list sync
  (weekly DWZ / monthly FIDE) plus admin-triggered
  (`POST /api/admin/rankings/refresh`) — so the gap trails result entry by up to
  a sync cycle. Acceptable for v1; a post-tournament-completion refresh hook is
  a possible follow-up (open question 8).

### Complementary free signal: single-evaluation DWZ jump (optional, cuttable)

`RatingHistorySnapshot` (`type='DWZ'`, `subjectKey = pkz`, changed-only rows)
already contains everything needed for "last evaluation jumped ≥ 50 points". If
kept in scope, add a third nullable column `dwzLastEvalDelta Int?` computed in
the same rebuild with the `array_agg(… ORDER BY "observedAt" DESC)` idiom the
`pct_windows` CTE already uses (newest rating minus second-newest, per pkz
subject), and render a small "▲ +62 letzte Auswertung" hint next to large gaps
in the leaderboard and chip. **No extra table scans beyond one grouped pass**;
but it is independent of the core metric — drop it first if the PR grows.

## 4. Query layer, validation, API — no `presets.ts` change

**Correction to the original brief:** `src/lib/rankings/presets.ts` presets are
*filter* presets for the rating-sorted directory
(`RankingPresetFilters = { type, federation, state, sex, ageBracket }`) — they
carry no sort dimension, so a gap-sorted leaderboard cannot be expressed there.
The codebase precedent for "differently-sorted leaderboard" is the talent finder
/ talent index: **dedicated page + query lib + Zod schema + JSON API + nav
link**. Follow that instead:

- `src/lib/rankings/perf-gap-query.ts` — mirrors `talent-query.ts`:
  `buildPerfGapWhere` (`active: true`, `dwzPerfGap: { not: null }`, optional
  `ageBracket` via `birthYearRangeFor`, `state`, `sex`),
  `buildPerfGapOrderBy` (`[{ dwzPerfGap: "desc" }, { name: "asc" },
  { personKey: "asc" }]` — stable pagination), `queryPerfGap` with
  `RANKINGS_PAGE_SIZE = 50` / `RANKINGS_MAX_PAGE = 200` and the `capped` flag
  (no-silent-truncation rule). Sort rides the new
  `(active, dwzPerfGap DESC)` index. Unlike the talent finder, **all age
  brackets are allowed** (a sandbagging senior is as real as a rising junior);
  default is no age filter.
- `src/lib/validations/perf-gap-query.ts` — Zod schema like
  `talent-query.ts` (unknown values fail closed: 400 on API, `notFound()` on the
  page): `ageBracket: z.enum(AGE_BRACKETS).optional()`, `state`, `sex`, `page`.
  No `type` param in v1 (DWZ only).
- `src/app/api/public/players/perf-gap.json/route.ts` — clone of
  `talents.json/route.ts`: per-IP rate limit (60/min) via `consumeRateLimit`,
  Zod-parse → 400 `{ error, details }`, response rows
  `{ rank, name, title, fideId, club, clubSlug, state, birthYear, sex, dwz,
  perfGap, perfGameCount }` + `{ total, page, pageSize, totalPages, capped }`.
  Error copy via `await getTranslations("apiError")`.

## 5. UI

### 5.1 Leaderboard page

`src/app/public/players/perf-gap/page.tsx` — structural clone of
`src/app/public/players/talents/page.tsx` (`force-dynamic`, `resolveValues` →
`notFound()` from `generateMetadata` for real 404s, `buildPageTitle`, JSON-export
+ print buttons, result count `aria-live`, capped notice, prev/next pagination,
method footnote). Components:

- `src/components/rankings/perf-gap-table.tsx` — sibling of `talent-table.tsx`:
  columns Rank · Name (profile link via `derivePlayerProfileKey`) · Club (link
  via `clubSlug`) · Birth year · DWZ · **Perf ±gap** (green/red like the delta
  column, `title` tooltip explaining the formula) · Games (`perfGameCount`).
- `src/components/rankings/perf-gap-filter-bar.tsx` — sibling of
  `talent-filter-bar.tsx`: age bracket (incl. "all"), Bundesland, sex.

Min-games gating & empty states:

- Rows appear only with `dwzPerfGap NOT NULL`, i.e. ≥ 10 rated standard games in
  12 months **and** a published DWZ — the where clause, not UI filtering.
- `emptyState` copy must be honest about why the list can be empty: the metric
  only sees games *played on this platform*; it fills up as tournaments are run
  here (and as the ingest hub imports external ones). Mirrors the talents
  empty-state convention.
- Footnote (`methodNote`): formula, 12-month window, standard time control only,
  min 10 rated games, forfeits/byes excluded, unrated opponents excluded.

Nav: add `{ labelKey: "perfGap", href: "/public/players/perf-gap" }` to both
`dashboardLinks` and `publicLinks` in `src/components/nav/nav-links.ts`
(visible to all roles, like `ageAdjusted`), update
`src/components/nav/__tests__/navbar-integration.test.ts`. Cross-link from the
talents page (it already cross-links talent-index) and vice versa.

### 5.2 Profile chip

`src/lib/rankings/profile-chips.ts`: new `loadPerfGapChip(keys)` following
`loadTalentIndexBadge` exactly — `findRankingPerson` (fide-first key ladder),
`null` for inactive persons, then:

```ts
export interface PerfGapChipData {
  gap: number;           // dwzPerfGap, signed
  games: number;         // perfGameCount
  href: string;          // /public/players/perf-gap
}
// null when dwzPerfGap is null (chip is not shown below MIN_PERF_GAMES —
// no “not enough games” noise on every profile; the leaderboard footnote
// explains the threshold).
```

Render in `src/app/public/players/[slugOrId]/page.tsx` next to
`talentIndexBadge` / `ageRankChip` (loaded at lines ~129–136). Copy (de):
*"+140 ggü. DWZ über 32 Partien (12 Monate) — die Wertung hinkt hinterher"*;
the "lagging" tail only when `gap >= +50`; negative gaps render neutrally
("−80 ggü. DWZ …") — underperformance is information, not a badge of shame, and
the chip stays symmetric like the age-adjusted badge.

## 6. i18n keys

Author in `messages/de.json` + `messages/en.json`, then propagate to all 31
locales (key-parity enforced by `src/i18n/__tests__/translations.test.ts`).

- `nav.perfGap` — "Perf-Differenz" / "Perf gap" (whichever nav namespace holds
  `ageAdjusted` / `percentileMap` today — follow it).
- New `perfGap` namespace, mirroring `talents.*`: `title`, `subtitle`,
  `colDwz`, `colGap`, `colGames`, `gapHint` (formula tooltip), `gamesHint`,
  `noResults`, `emptyState` (platform-games-only honesty), `methodNote`,
  filter labels as needed (reuse `rankings.*` shared labels — `colRank`,
  `colName`, `colClub`, `colBirthYear`, `resultCount`, `cappedNotice`, `prev`,
  `next`, `pageOf`, `sourceNote` — instead of duplicating).
- Profile chip keys in the profile namespace next to the talent-index badge
  copy: `perfGapChip` (ICU message with `{gap}`, `{games}`), `perfGapLagging`
  tail, `perfGapHint`.
- API reuses existing `apiError.*` keys — nothing new.

Sweep adjacent surfaces (repo rule): while adding the tooltip/help text, check
the talents + talent-index tables for the same hint pattern and keep phrasing
parallel in de/en.

## 7. Test plan (TDD — red first)

Unit (write before implementation):

- `src/lib/rankings/__tests__/perf-gap.test.ts` — the pure module:
  - all wins → `avg + 400` exactly (identity with the ±400 cap in
    `calculatePerformance`); all losses → `avg − 400`.
  - draws only → `Tperf = avg`, gap = `avg − dwz`.
  - mixed W/D/L rounding (e.g. 7/3/2 over avg 1543) — pin exact integers.
  - `n = MIN_PERF_GAMES − 1` → null; `n = MIN_PERF_GAMES` → value (boundary).
  - zero games → null; `perfGap` with `publishedDwz = null` → null.
  - negative gap (performance below rating) preserved, not clamped.
- `src/lib/rankings/__tests__/perf-gap-query.test.ts` +
  `perf-gap-query-pagination.test.ts` — where/orderBy builders (active +
  not-null guard, bracket ranges via `referenceYear`, state/sex), page clamp,
  `capped` flag, stable tiebreak ordering (mirror `talent-query*.test.ts`).
- `src/lib/rankings/__tests__/profile-chips.test.ts` — extend for
  `loadPerfGapChip`: fide-first key ladder, inactive → null, `dwzPerfGap` null →
  null, happy path shape.
- `src/lib/validations/__tests__` (or alongside): schema fail-closed cases.

Integration (ephemeral-postgres pattern, extend
`src/lib/rankings/__tests__/refresh-rankings.integration.test.ts`):

- Seed one individual + one team tournament with known
  `ratingNationalAtStart` values and a result matrix that covers: forfeit rows,
  `NOT_PLAYED`, byes (all three), a null `blackPlayerId`, an unrated opponent
  (`AtStart = 0` and live `ratingNational = 0`), a RAPID tournament (excluded),
  and a tournament dated 13 months back (excluded).
- Pin the rebuilt `dwzPerfGap` / `perfGameCount` to
  `performanceRating()` / `perfGap()` outputs — SQL ↔ TS twin lock.
- Identity merge: one person with a fideId-keyed `Player` row in tournament A
  and a pkz-only row in tournament B, `RankingEntry` carrying both keys → single
  merged `n`, no double count.
- Person below `MIN_PERF_GAMES` → `perfGameCount` set, `dwzPerfGap` NULL;
  person without published DWZ → gap NULL.
- Startup self-heal branch: populated directory + NULL perf columns + one
  qualifying game → rebuild fires once; games-less DB → no rebuild loop
  (extend `ranking-refresh-startup.test.ts`).

E2E (`e2e/tests/api/perf-gap/perf-gap.spec.ts`, `api` project — mirror
`e2e/tests/api/talents/talents.spec.ts`): 200 shape, 400 on bad params,
pagination fields, rate-limit headers presence. UI page smoke can ride the
existing public-pages pattern if one exists; otherwise skip (page is a server
component rendering the same query the API test covers).

i18n parity is covered automatically by the existing translations test. Note
dev-DB scale (memory: ~1.4M `RatingListEntry`, rebuild ≈ 1 min): integration
tests run against ephemeral seeded Postgres, not the dev DB.

## 8. Migration impact (mandatory ritual)

1. **What survives** — every existing `RankingEntry` row and column, untouched;
   all other tables untouched. The two new columns are `NULL` on existing rows
   until the next rebuild (which rewrites the whole table anyway — it is a
   derived artifact).
2. **What changes** — additive only: two nullable `INTEGER` columns + one
   composite index on `RankingEntry`. No backfill in the migration itself; the
   rebuild populates values. No defaults, no type coercions.
3. **Lock type + duration** — `ADD COLUMN` (nullable, no default): metadata-only,
   `ACCESS EXCLUSIVE` for milliseconds. `CREATE INDEX` (non-concurrent, inside
   the migration transaction): `SHARE` lock on `RankingEntry` — blocks writes,
   not reads — for the build over ~826k rows, expect low single-digit seconds on
   prod hardware. `RankingEntry` is only written during rebuilds (which hold the
   rating-list sync lock), so contention risk is nil; public ranking reads
   continue throughout.
4. **Rollback path** — forward-safe either way; to revert:
   `DROP INDEX "RankingEntry_active_dwzPerfGap_idx";
   ALTER TABLE "RankingEntry" DROP COLUMN "dwzPerfGap", DROP COLUMN "perfGameCount";`
   then `prisma migrate resolve --rolled-back <migration>`. Code tolerates NULL
   columns by design (everything gates on `NOT NULL`), so a code-only rollback
   with columns left in place is also safe.

## 9. Performance notes

- **Memory-bounded by construction**: the aggregation is new CTEs inside the
  existing single `INSERT … SELECT`; nothing streams through Node (the same
  argument as the 1.3M-row FIDE rebuild). The 10-minute transaction timeout and
  `synchronous_commit = off` already in `refreshRankings()` cover it.
- **Current scale**: platform tournaments are bounded (≤500 players by design);
  `Pairing`/`BoardPairing` are orders of magnitude smaller than
  `RatingListEntry` today. Two full scans of each game table (two perspectives
  via `UNION ALL`) plus hash joins to `Player`/`Round`/`Tournament` are noise
  next to the existing 826k-row insert.
- **Ingest-hub growth**: external ingestion will grow the game pool
  substantially. When game rows reach the millions, revisit: (a) a
  `(result)`-filtered or round-date support index, or (b) incremental
  aggregation into a small per-person-per-month rollup instead of a full rescan.
  Do **not** pre-add indexes now — `Pairing` is on the result-entry hot path and
  the rule is no speculative indexes on hot tables.
- Leaderboard reads ride `(active, dwzPerfGap DESC)`; profile chip is a
  `findUnique` on `personKey` — both O(1)-ish.

## 10. Rollout / backfill

1. Merge + deploy (prod: `openpairing01`, docker compose rebuild after pull).
2. `npx prisma migrate deploy` applies the additive migration; columns are NULL.
3. **No manual backfill step needed**: the extended startup self-heal detects
   "perf columns NULL + qualifying games exist" and rebuilds once on boot
   (≈70 s on prod-sized data, same as today's rebuild). Belt-and-braces manual
   trigger: `POST /api/admin/rankings/refresh` (SUPER_ADMIN surface already
   exists).
4. Thereafter values refresh with every rating-list sync (weekly DWZ cadence).
5. Feature is self-gating at launch: with little platform game history most
   persons have `perfGameCount < 10` and the leaderboard shows its honest empty
   state; coverage grows as tournaments run here and the ingest hub lands.
   No feature flag needed.

## 11. Open questions

1. **Game→person result mapping — verified, one residual risk.** The result
   enum, white/black perspective mapping, and the `Pairing`/`BoardPairing` split
   were verified against the schema (§1.1–1.2). Residual: KO tiebreak
   sub-rounds (`Round.koTiebreakStage`) contain blitz/Armageddon games inside a
   STANDARD tournament — should they be excluded (`koTiebreakStage IS NULL`
   filter)? Proposal: yes, exclude; cheap to add to the round join. Decide at
   implementation.
2. **Cross-tournament identity coverage.** Players entered without `pkz` *and*
   without `fideId` (walk-ins, casual events) are invisible to the metric, and
   their *opponents'* games still count (correct — the opponent is rated). Also
   unfixable in v1: a person whose tournament rows carry a fideId while their
   `RankingEntry` is pkz-keyed (rating list has no fideId for them) — the fide
   bucket finds no matching entry. Expected to be rare (DSB lists carry fideIds);
   accept and log nothing, or count misses in `COUNTS_SQL`?
3. **Window anchor.** `COALESCE(dateTo, dateFrom, Round.updatedAt)` mixes
   scheduled dates with result-entry timestamps; a tournament without dates whose
   results were entered late drifts. Alternative: always `Round.updatedAt`.
   Proposal stands as spec'd; revisit if ingested tournaments arrive with
   unreliable dates.
4. **Gating choices**: (a) STANDARD-only — should RAPID/BLITZ games feed a
   separate future elo-rapid/blitz gap instead of being dropped? (b) DRAFT
   -visibility and ingested tournaments count toward the aggregate — privacy
   sign-off needed? (Aggregate is not attributable to a hidden tournament.)
5. **Unrated opponents excluded** rather than substituted with the tournament's
   `unratedDefaultRating` (which the in-tournament tiebreak does). Confirm the
   deviation is acceptable; the alternative injects arbiter-chosen constants
   into a global metric.
6. **FIDE variant** (`eloPerfGap` from `ratingInternationalAtStart` vs
   `fideStd`) — deliberately out of scope for v1; columns and CTEs are designed
   so it can be added as a parallel set later.
7. **Duplicate coverage**: if the same real-world tournament exists both locally
   and via ingest (dedup key `externalSource+externalRef` only dedups ingested
   rows against each other), its games would count twice. Punt to the ingest-hub
   plan's dedup story; note in the rebuild comment.
8. **Refresh cadence**: is "gap updates on the weekly DWZ sync" fresh enough, or
   should tournament completion also enqueue `refreshRankingsForSync`? (Cost:
   ~70 s rebuild per completed tournament on prod — probably want debouncing.)
9. **`dwzLastEvalDelta` (≥50-point single-evaluation jump)** — in or out of the
   first PR (§3, marked cuttable)?
