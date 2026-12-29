import { db } from "@/lib/db";
import { AWAITING_APPROVAL_SQL } from "@/lib/league/match-decided";
import { withCoalescedSerialLock } from "@/lib/serial-lock";
import { MIN_COHORT_SIZE } from "./percentile";
import { MIN_PERF_GAMES, PERF_WINDOW_MONTHS } from "./perf-gap";
import { updateClubTalentAggregates } from "@/lib/clubs/refresh-club-talent";

/**
 * Rebuilds the materialized `RankingEntry` table (one row per human) from
 * `RatingListEntry` — entirely **inside Postgres**. Unlike the club refresh,
 * nothing streams through Node: with the full FIDE world list (~1.3M players)
 * a per-row JS pass would dominate the small server, while a set-based
 * DELETE + INSERT…SELECT keeps Node memory flat and finishes in one statement.
 *
 * Identity follows `identityKeyFor` (search-merge.ts): fideId-first, so
 * `personKey` is `fide:<fideId>` when any of the person's rows carries one,
 * else `pkz:<pkz>`. Per person:
 *   - DWZ: rows collapse per pkz preferring the ACTIVE club row (same rule as
 *     refresh-clubs); a passive-only person keeps `active = false`.
 *   - FIDE Std/Rapid/Blitz: best row per fideId per list; the FIDE inactivity
 *     flag arrives as `membershipActive = false` (see fide-sync).
 *   - `active` = the authoritative source's flag, DWZ first then FIDE lists.
 *   - Region (clubSlug/city/state) joins the DWZ club to the `Club` directory
 *     via the vkz club key. Name-keyed clubs are not matched here (vkz covers
 *     effectively all DSB rows); unmatched persons keep null region.
 *
 * BUILD-THEN-SWAP: the new rows are inserted into a fresh, INDEX-LESS
 * "RankingEntry_next" table, its indexes are then built in bulk from the live
 * table's catalog definitions, and finally the old table is dropped and the
 * new one renamed into place — all inside ONE transaction. Concurrent readers
 * keep the old rows until the drop+rename at the very end (an ACCESS EXCLUSIVE
 * window of milliseconds), and any failure rolls the whole thing back with the
 * live table untouched. This replaced the previous DELETE+INSERT-in-place:
 * with 23 indexes on the table, per-row index maintenance made the INSERT
 * ~6× slower than heap-fill + bulk index builds (measured 2026-07-27 on
 * production-scale data: 151s in-place vs 22s insert + 25s index builds), and
 * the swap also sidesteps the 827k dead tuples the DELETE left for autovacuum.
 * ANALYZE afterwards so the planner sees the new row count.
 *
 * Callers running alongside an import must hold the rating-list sync lock
 * (all current callers — the post-sync hooks and startup catch-up — do).
 */

export interface RefreshRankingsResult {
  personCount: number;
  /** Persons with a DWZ rating. */
  dwzCount: number;
  /** Persons with no DSB row at all (FIDE-only). */
  fideOnlyCount: number;
  activeCount: number;
  /** Persons whose club resolved to a Club-directory row (region attached). */
  regionMatchedCount: number;
  /** Persons with at least one current-bracket percentile. */
  percentileCount: number;
  /** Persons with at least one 12-month percentile delta (talent finder pool). */
  deltaCount: number;
  /** Persons (any age) with at least one age-adjusted score. */
  talentIndexCount: number;
  /** Persons with a materialized performance-vs-DWZ gap (underrated detector). */
  perfGapCount: number;
  /** Clubs whose talent-pipeline aggregates were (re)computed from a member scan. */
  clubTalentUpdated: number;
  /** Clubs whose talent-pipeline aggregates were reset (no active ranked member left). */
  clubTalentReset: number;
}

// The rebuild is STAGED into ANALYZE'd temp tables rather than run as one
// monster statement. As a single inlined-CTE query the planner estimated
// `rows=200` for CTEs that actually emit 835k rows, so it sized every hash
// join for 200 rows (resizing to 800k+ mid-run) and picked join orders on
// garbage stats — ~40 min CPU-bound on prod. Materialising `combined` and
// `ratings` first, then ANALYZE, gives the downstream joins real
// cardinalities. See docs/plans/ranking-refresh-perf.md.
//
// Skip in-progress / partially-imported lists (playerCount=0 sentinel) — same
// guard as refresh-clubs.

// Stage 1 — one row per human: fideId-first personKey, active-club DWZ
// preference, DWZ+FIDE full-join, tagged with the narrowest age bracket.
// ON COMMIT DROP: the temp table clears when refreshRankings' tx commits.
export const COMBINED_SQL = `
CREATE TEMP TABLE _combined ON COMMIT DROP AS
WITH src AS (
  SELECT e.*, l.type::text AS list_type
  FROM "RatingListEntry" e
  JOIN "RatingList" l ON l.id = e."ratingListId"
  WHERE l."playerCount" > 0
),
dwz_by_pkz AS (
  SELECT DISTINCT ON (btrim(pkz))
    btrim(pkz)                     AS pkz,
    NULLIF(btrim("fideId"), '')    AS fide_id,
    name,
    title,
    NULLIF(rating, 0)              AS dwz,
    "dwzIndex"                     AS dwz_index,
    "birthDate"                    AS birth,
    sex,
    federation,
    club,
    "nationalId"                   AS national_id,
    ("membershipActive" IS NOT FALSE) AS active
  FROM src
  WHERE list_type = 'DWZ' AND pkz IS NOT NULL AND btrim(pkz) <> ''
  ORDER BY btrim(pkz), ("membershipActive" IS TRUE) DESC, rating DESC
),
dwz_pick AS (
  SELECT DISTINCT ON (person_key) *
  FROM (
    SELECT COALESCE('fide:' || fide_id, 'pkz:' || pkz) AS person_key, *
    FROM dwz_by_pkz
  ) t
  ORDER BY person_key, active DESC, dwz DESC NULLS LAST
),
fide_std AS (
  SELECT DISTINCT ON (btrim("fideId"))
    'fide:' || btrim("fideId")     AS person_key,
    btrim("fideId")                AS fide_id,
    name, title,
    NULLIF(rating, 0)              AS rating,
    "birthDate"                    AS birth,
    sex, federation,
    ("membershipActive" IS NOT FALSE) AS active
  FROM src
  WHERE list_type = 'FIDE_STANDARD' AND "fideId" IS NOT NULL AND btrim("fideId") <> ''
  ORDER BY btrim("fideId"), rating DESC
),
fide_rapid AS (
  SELECT DISTINCT ON (btrim("fideId"))
    'fide:' || btrim("fideId")     AS person_key,
    btrim("fideId")                AS fide_id,
    name, title,
    NULLIF(rating, 0)              AS rating,
    "birthDate"                    AS birth,
    sex, federation,
    ("membershipActive" IS NOT FALSE) AS active
  FROM src
  WHERE list_type = 'FIDE_RAPID' AND "fideId" IS NOT NULL AND btrim("fideId") <> ''
  ORDER BY btrim("fideId"), rating DESC
),
fide_blitz AS (
  SELECT DISTINCT ON (btrim("fideId"))
    'fide:' || btrim("fideId")     AS person_key,
    btrim("fideId")                AS fide_id,
    name, title,
    NULLIF(rating, 0)              AS rating,
    "birthDate"                    AS birth,
    sex, federation,
    ("membershipActive" IS NOT FALSE) AS active
  FROM src
  WHERE list_type = 'FIDE_BLITZ' AND "fideId" IS NOT NULL AND btrim("fideId") <> ''
  ORDER BY btrim("fideId"), rating DESC
),
combined_raw AS (
  SELECT
    person_key,
    d.pkz,
    COALESCE(d.fide_id, s.fide_id, r.fide_id, b.fide_id)                 AS fide_id,
    -- Identity fields prefer the DWZ row (proper German spelling, club data);
    -- title falls through so a FIDE title survives a title-less DSB row.
    COALESCE(d.name, s.name, r.name, b.name)                             AS name,
    COALESCE(d.title, s.title, r.title, b.title)                         AS title,
    d.dwz,
    d.dwz_index,
    s.rating                                                             AS fide_std,
    r.rating                                                             AS fide_rapid,
    b.rating                                                             AS fide_blitz,
    (substring(COALESCE(d.birth, s.birth, r.birth, b.birth) from '^[0-9]{4}'))::int AS birth_year,
    COALESCE(d.sex, s.sex, r.sex, b.sex)                                 AS sex,
    COALESCE(d.federation, s.federation, r.federation, b.federation)     AS federation,
    d.club,
    -- vkz club key ("<vkz>-<mglNr>" nationalId, gated on pkz) — mirrors
    -- clubKeyFor() in src/lib/clubs/club-key.ts.
    CASE
      WHEN d.pkz IS NOT NULL
       AND position('-' IN btrim(d.national_id)) > 1
       AND btrim(split_part(btrim(d.national_id), '-', 1)) NOT IN ('', '0')
      THEN 'vkz:' || btrim(split_part(btrim(d.national_id), '-', 1))
    END                                                                  AS club_key,
    COALESCE(d.active, s.active, r.active, b.active, true)               AS active
  FROM dwz_pick d
  FULL JOIN fide_std   s USING (person_key)
  FULL JOIN fide_rapid r USING (person_key)
  FULL JOIN fide_blitz b USING (person_key)
),
ref AS (SELECT extract(year FROM now())::int AS yr)

  SELECT x.*,
    CASE
      WHEN x.birth_year IS NULL          THEN 'ALL'
      WHEN x.birth_year >= r.yr - 7      THEN 'U8'
      WHEN x.birth_year >= r.yr - 9      THEN 'U10'
      WHEN x.birth_year >= r.yr - 11     THEN 'U12'
      WHEN x.birth_year >= r.yr - 13     THEN 'U14'
      WHEN x.birth_year >= r.yr - 15     THEN 'U16'
      WHEN x.birth_year >= r.yr - 17     THEN 'U18'
      WHEN x.birth_year >= r.yr - 19     THEN 'U20'
      WHEN x.birth_year >= r.yr - 24     THEN 'U25'
      WHEN x.birth_year <= r.yr - 65     THEN 'S65'
      WHEN x.birth_year <= r.yr - 50     THEN 'S50'
      ELSE 'ALL'
    END AS bracket
  FROM combined_raw x CROSS JOIN ref r
`;

// Stage 2 — explode each person into one row per rated (type), the pool the
// percentile histogram and the cohort medians are computed over.
export const RATINGS_SQL = `
CREATE TEMP TABLE _ratings ON COMMIT DROP AS

  SELECT c.birth_year, t.rt, t.rating
  FROM _combined c
  CROSS JOIN LATERAL (VALUES
    ('DWZ',           c.dwz),
    ('FIDE_STANDARD', c.fide_std),
    ('FIDE_RAPID',    c.fide_rapid),
    ('FIDE_BLITZ',    c.fide_blitz)
  ) AS t(rt, rating)
  WHERE c.active AND t.rating IS NOT NULL
`;

// Stage 3 — current-bracket percentiles + 1/3/6/12-month deltas + all-ages
// age-adjusted score + underrated-player perf-gap, joined off the two analyzed
// temp tables, into the (index-less) replacement table. Median logic
// (percentile_cont) is unchanged from the pre-staging query — the rebuild
// integration test pins SQL <-> TS. Parametrized over the target table so the
// swap rebuild fills "RankingEntry_next" while profiling harnesses can point
// it anywhere; `target` is a hardcoded identifier at every call site, never
// user input.
export const buildRankingInsertSql = (target: string) => `
WITH ref AS (SELECT extract(year FROM now())::int AS yr),
hist AS (
  SELECT rt, birth_year, rating, count(*) AS cnt
  FROM _ratings
  GROUP BY rt, birth_year, rating
),
brackets AS (
  SELECT b.bracket, b.min_by, b.max_by
  FROM ref r
  CROSS JOIN LATERAL (VALUES
    ('U8',  r.yr - 7,  NULL::int),
    ('U10', r.yr - 9,  NULL::int),
    ('U12', r.yr - 11, NULL::int),
    ('U14', r.yr - 13, NULL::int),
    ('U16', r.yr - 15, NULL::int),
    ('U18', r.yr - 17, NULL::int),
    ('U20', r.yr - 19, NULL::int),
    ('U25', r.yr - 24, NULL::int),
    ('S50', NULL::int, r.yr - 50),
    ('S65', NULL::int, r.yr - 65),
    ('ALL', NULL::int, NULL::int)
  ) AS b(bracket, min_by, max_by)
),
cum AS (
  SELECT
    b.bracket,
    h.rt,
    h.rating,
    sum(sum(h.cnt)) OVER (PARTITION BY b.bracket, h.rt ORDER BY h.rating) AS le,
    sum(sum(h.cnt)) OVER (PARTITION BY b.bracket, h.rt)                   AS n
  FROM hist h
  JOIN brackets b
    ON (b.min_by IS NULL OR h.birth_year >= b.min_by)
   AND (b.max_by IS NULL OR h.birth_year <= b.max_by)
  GROUP BY b.bracket, h.rt, h.rating
),
pct_windows AS (
  SELECT
    "type"::text AS rt,
    "subjectKey",
    (array_agg("percentile" ORDER BY "observedAt" DESC))[1] AS latest,
    (array_agg("percentile" ORDER BY "observedAt" DESC)
       FILTER (WHERE "observedAt" <= now() - interval '1 month'))[1]  AS p1,
    (array_agg("percentile" ORDER BY "observedAt" DESC)
       FILTER (WHERE "observedAt" <= now() - interval '3 months'))[1] AS p3,
    (array_agg("percentile" ORDER BY "observedAt" DESC)
       FILTER (WHERE "observedAt" <= now() - interval '6 months'))[1] AS p6,
    (array_agg("percentile" ORDER BY "observedAt" DESC)
       FILTER (WHERE "observedAt" <= now() - interval '12 months'))[1] AS p12
  FROM "PercentileSnapshot"
  GROUP BY "type", "subjectKey"
),
cohort_median AS (
  SELECT rt, birth_year,
    round(percentile_cont(0.5) WITHIN GROUP (ORDER BY rating))::int AS median,
    count(*) AS cnt
  FROM _ratings
  WHERE birth_year IS NOT NULL
  GROUP BY rt, birth_year
),
adj AS (
  SELECT
    c.person_key,
    CASE WHEN c.active AND c.dwz        IS NOT NULL AND md_d.median IS NOT NULL
         THEN c.dwz        - md_d.median END AS dwz_adj,
    CASE WHEN c.active AND c.fide_std   IS NOT NULL AND md_s.median IS NOT NULL
         THEN c.fide_std   - md_s.median END AS fide_std_adj,
    CASE WHEN c.active AND c.fide_rapid IS NOT NULL AND md_r.median IS NOT NULL
         THEN c.fide_rapid - md_r.median END AS fide_rapid_adj,
    CASE WHEN c.active AND c.fide_blitz IS NOT NULL AND md_b.median IS NOT NULL
         THEN c.fide_blitz - md_b.median END AS fide_blitz_adj
  FROM _combined c
  LEFT JOIN cohort_median md_d ON md_d.rt = 'DWZ'           AND md_d.birth_year = c.birth_year AND md_d.cnt >= ${MIN_COHORT_SIZE}
  LEFT JOIN cohort_median md_s ON md_s.rt = 'FIDE_STANDARD' AND md_s.birth_year = c.birth_year AND md_s.cnt >= ${MIN_COHORT_SIZE}
  LEFT JOIN cohort_median md_r ON md_r.rt = 'FIDE_RAPID'    AND md_r.birth_year = c.birth_year AND md_r.cnt >= ${MIN_COHORT_SIZE}
  LEFT JOIN cohort_median md_b ON md_b.rt = 'FIDE_BLITZ'    AND md_b.birth_year = c.birth_year AND md_b.cnt >= ${MIN_COHORT_SIZE}
),
perf_games AS (
  SELECT g.subject_id, g.opponent_id, g.score
  FROM (
    -- individual tournaments — white's then black's perspective
    SELECT p."whitePlayerId" AS subject_id, p."blackPlayerId" AS opponent_id,
           CASE p.result WHEN 'WHITE_WIN' THEN 1.0 WHEN 'DRAW' THEN 0.5 ELSE 0.0 END AS score,
           r."tournamentId" AS tournament_id, r."updatedAt" AS round_updated
    FROM "Pairing" p
    JOIN "Round" r ON r.id = p."roundId"
    WHERE p.result IN ('WHITE_WIN','BLACK_WIN','DRAW')
      AND p."blackPlayerId" IS NOT NULL
      AND r."koTiebreakStage" IS NULL
    UNION ALL
    SELECT p."blackPlayerId", p."whitePlayerId",
           CASE p.result WHEN 'BLACK_WIN' THEN 1.0 WHEN 'DRAW' THEN 0.5 ELSE 0.0 END,
           r."tournamentId", r."updatedAt"
    FROM "Pairing" p
    JOIN "Round" r ON r.id = p."roundId"
    WHERE p.result IN ('WHITE_WIN','BLACK_WIN','DRAW')
      AND p."blackPlayerId" IS NOT NULL
      AND r."koTiebreakStage" IS NULL
    UNION ALL
    -- team tournaments — BoardPairing reached via TeamPairing → Round; a
    -- captain report awaiting approval in a division that does not release
    -- results before approval is no public game yet (team leagues, Phase 6
    -- item 7: the perf-gap page is public)
    SELECT bp."whitePlayerId", bp."blackPlayerId",
           CASE bp.result WHEN 'WHITE_WIN' THEN 1.0 WHEN 'DRAW' THEN 0.5 ELSE 0.0 END,
           r."tournamentId", r."updatedAt"
    FROM "BoardPairing" bp
    JOIN "TeamPairing" tp ON tp.id = bp."teamPairingId"
    JOIN "Round" r ON r.id = tp."roundId"
    WHERE bp.result IN ('WHITE_WIN','BLACK_WIN','DRAW')
      AND bp."blackPlayerId" IS NOT NULL
      AND r."koTiebreakStage" IS NULL
      AND NOT (tp."reportStatus" IN (${AWAITING_APPROVAL_SQL}) AND EXISTS (
        SELECT 1 FROM "Tournament" ht WHERE ht.id = r."tournamentId" AND ht."leagueReleaseResults" = false))
    UNION ALL
    SELECT bp."blackPlayerId", bp."whitePlayerId",
           CASE bp.result WHEN 'BLACK_WIN' THEN 1.0 WHEN 'DRAW' THEN 0.5 ELSE 0.0 END,
           r."tournamentId", r."updatedAt"
    FROM "BoardPairing" bp
    JOIN "TeamPairing" tp ON tp.id = bp."teamPairingId"
    JOIN "Round" r ON r.id = tp."roundId"
    WHERE bp.result IN ('WHITE_WIN','BLACK_WIN','DRAW')
      AND bp."blackPlayerId" IS NOT NULL
      AND r."koTiebreakStage" IS NULL
      AND NOT (tp."reportStatus" IN (${AWAITING_APPROVAL_SQL}) AND EXISTS (
        SELECT 1 FROM "Tournament" ht WHERE ht.id = r."tournamentId" AND ht."leagueReleaseResults" = false))
  ) g
  JOIN "Tournament" t ON t.id = g.tournament_id
  -- A test copy (docs/plans/arbiter-flexibility.md, Phase 6) keeps the
  -- players' ids and holds random results: never a performance game.
  WHERE t."isTestCopy" = false
    AND t."timeControlType" = 'STANDARD'
    AND COALESCE(t."dateTo", t."dateFrom", g.round_updated)
        >= now() - (${PERF_WINDOW_MONTHS} * interval '1 month')
),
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
perf_by_fide AS (
  SELECT fide_id,
         count(*)::int AS n,
         sum(opp_rating)::bigint AS sum_opp,
         sum(CASE WHEN score = 1 THEN 1 WHEN score = 0 THEN -1 ELSE 0 END)::int AS wl
  FROM perf_rated
  WHERE fide_id IS NOT NULL AND opp_rating IS NOT NULL
  GROUP BY fide_id
),
perf_by_pkz AS (
  SELECT pkz,
         count(*)::int AS n,
         sum(opp_rating)::bigint AS sum_opp,
         sum(CASE WHEN score = 1 THEN 1 WHEN score = 0 THEN -1 ELSE 0 END)::int AS wl
  FROM perf_rated
  WHERE fide_id IS NULL AND pkz IS NOT NULL AND opp_rating IS NOT NULL
  GROUP BY pkz
),
perf AS (
  SELECT x.person_key,
         COALESCE(pf.n, 0) + COALESCE(pp.n, 0)             AS n,
         COALESCE(pf.sum_opp, 0) + COALESCE(pp.sum_opp, 0) AS sum_opp,
         COALESCE(pf.wl, 0) + COALESCE(pp.wl, 0)           AS wl
  FROM _combined x
  LEFT JOIN perf_by_fide pf ON pf.fide_id = x.fide_id
  LEFT JOIN perf_by_pkz  pp ON pp.pkz     = x.pkz
  WHERE COALESCE(pf.n, 0) + COALESCE(pp.n, 0) > 0
)
INSERT INTO ${target} (
  id, "personKey", name, title, "fideId", pkz, dwz, "dwzIndex",
  "fideStd", "fideRapid", "fideBlitz", "birthYear", sex, federation,
  club, "clubSlug", city, state, "lvCode", "bezirkCode", active, "computedAt",
  "dwzPercentile", "fideStdPercentile", "fideRapidPercentile", "fideBlitzPercentile",
  "dwzPercentileDelta1m", "fideStdPercentileDelta1m",
  "fideRapidPercentileDelta1m", "fideBlitzPercentileDelta1m",
  "dwzPercentileDelta3m", "fideStdPercentileDelta3m",
  "fideRapidPercentileDelta3m", "fideBlitzPercentileDelta3m",
  "dwzPercentileDelta6m", "fideStdPercentileDelta6m",
  "fideRapidPercentileDelta6m", "fideBlitzPercentileDelta6m",
  "dwzPercentileDelta12m", "fideStdPercentileDelta12m",
  "fideRapidPercentileDelta12m", "fideBlitzPercentileDelta12m",
  "dwzAgeAdjusted", "fideStdAgeAdjusted",
  "fideRapidAgeAdjusted", "fideBlitzAgeAdjusted",
  "dwzPerfGap", "perfGameCount"
)
SELECT
  gen_random_uuid()::text,
  x.person_key,
  x.name,
  x.title,
  x.fide_id,
  x.pkz,
  x.dwz,
  x.dwz_index,
  x.fide_std,
  x.fide_rapid,
  x.fide_blitz,
  x.birth_year,
  x.sex,
  x.federation,
  x.club,
  c.slug,
  c.city,
  c.state,
  c."lvCode",
  c."bezirkCode",
  x.active,
  now(),
  CASE WHEN cd.n >= ${MIN_COHORT_SIZE} THEN round(100.0 * cd.le / cd.n, 1) END,
  CASE WHEN cs.n >= ${MIN_COHORT_SIZE} THEN round(100.0 * cs.le / cs.n, 1) END,
  CASE WHEN cr.n >= ${MIN_COHORT_SIZE} THEN round(100.0 * cr.le / cr.n, 1) END,
  CASE WHEN cb.n >= ${MIN_COHORT_SIZE} THEN round(100.0 * cb.le / cb.n, 1) END,
  w_d.latest - w_d.p1,  w_s.latest - w_s.p1,  w_r.latest - w_r.p1,  w_b.latest - w_b.p1,
  w_d.latest - w_d.p3,  w_s.latest - w_s.p3,  w_r.latest - w_r.p3,  w_b.latest - w_b.p3,
  w_d.latest - w_d.p6,  w_s.latest - w_s.p6,  w_r.latest - w_r.p6,  w_b.latest - w_b.p6,
  w_d.latest - w_d.p12, w_s.latest - w_s.p12, w_r.latest - w_r.p12, w_b.latest - w_b.p12,
  a.dwz_adj,
  a.fide_std_adj,
  a.fide_rapid_adj,
  a.fide_blitz_adj,
  -- Underrated-player detector: Tperf − publishedDwz (perf-gap.ts twin). Only
  -- when the person cleared MIN_PERF_GAMES and has a published DWZ; else NULL.
  CASE WHEN pr.n >= ${MIN_PERF_GAMES} AND x.dwz IS NOT NULL
       THEN round(pr.sum_opp::numeric / pr.n + 400.0 * pr.wl / pr.n)::int - x.dwz
  END,
  -- Qualifying-game count: set whenever the person has >= 1 (perf drops n = 0),
  -- so the profile chip can explain a below-threshold gap; NULL when no games.
  pr.n
FROM _combined x
LEFT JOIN "Club" c ON c."clubKey" = x.club_key
LEFT JOIN cum cd ON x.active AND cd.bracket = x.bracket AND cd.rt = 'DWZ'           AND cd.rating = x.dwz
LEFT JOIN cum cs ON x.active AND cs.bracket = x.bracket AND cs.rt = 'FIDE_STANDARD' AND cs.rating = x.fide_std
LEFT JOIN cum cr ON x.active AND cr.bracket = x.bracket AND cr.rt = 'FIDE_RAPID'    AND cr.rating = x.fide_rapid
LEFT JOIN cum cb ON x.active AND cb.bracket = x.bracket AND cb.rt = 'FIDE_BLITZ'    AND cb.rating = x.fide_blitz
LEFT JOIN pct_windows w_d ON w_d.rt = 'DWZ'           AND w_d."subjectKey" = x.pkz
LEFT JOIN pct_windows w_s ON w_s.rt = 'FIDE_STANDARD' AND w_s."subjectKey" = x.fide_id
LEFT JOIN pct_windows w_r ON w_r.rt = 'FIDE_RAPID'    AND w_r."subjectKey" = x.fide_id
LEFT JOIN pct_windows w_b ON w_b.rt = 'FIDE_BLITZ'    AND w_b."subjectKey" = x.fide_id
LEFT JOIN adj a   ON a.person_key = x.person_key
LEFT JOIN perf pr ON pr.person_key = x.person_key
`;

const COUNTS_SQL = `
SELECT
  count(*)::int                                        AS "personCount",
  (count(*) FILTER (WHERE dwz IS NOT NULL))::int       AS "dwzCount",
  (count(*) FILTER (WHERE pkz IS NULL))::int           AS "fideOnlyCount",
  (count(*) FILTER (WHERE active))::int                AS "activeCount",
  (count(*) FILTER (WHERE "clubSlug" IS NOT NULL))::int AS "regionMatchedCount",
  (count(*) FILTER (WHERE "dwzPercentile" IS NOT NULL
                       OR "fideStdPercentile" IS NOT NULL
                       OR "fideRapidPercentile" IS NOT NULL
                       OR "fideBlitzPercentile" IS NOT NULL))::int AS "percentileCount",
  (count(*) FILTER (WHERE "dwzPercentileDelta12m" IS NOT NULL
                       OR "fideStdPercentileDelta12m" IS NOT NULL
                       OR "fideRapidPercentileDelta12m" IS NOT NULL
                       OR "fideBlitzPercentileDelta12m" IS NOT NULL))::int AS "deltaCount",
  (count(*) FILTER (WHERE "dwzAgeAdjusted" IS NOT NULL
                       OR "fideStdAgeAdjusted" IS NOT NULL
                       OR "fideRapidAgeAdjusted" IS NOT NULL
                       OR "fideBlitzAgeAdjusted" IS NOT NULL))::int AS "talentIndexCount",
  (count(*) FILTER (WHERE "dwzPerfGap" IS NOT NULL))::int AS "perfGapCount"
FROM "RankingEntry"
`;

// Prisma's interactive transaction rejects the commit once this elapses ("A
// commit cannot be executed on an expired transaction") and rolls the rebuild
// back. With the build-then-swap rebuild the whole job runs in ~70s on
// production-scale data (2.1M source rows) — measured locally 2026-07-27:
// _combined 20s + _ratings 2s + heap INSERT 22s + 23 index builds 25s + swap
// ~ms. 10 min is therefore a generous safety valve (~8× headroom) that fails
// fast if the fast path ever regresses, NOT a limit the healthy path
// approaches.
//
// History: before the temp-table staging (docs/plans/ranking-refresh-perf.md)
// this was one monster inlined-CTE statement that ran ~40 min CPU-bound and
// blew a 10-min ceiling on EVERY prod run, so the derived columns never
// populated. After the staging, per-row maintenance of the table's 23 indexes
// still made the in-place INSERT take ~150s (and rising with every new index)
// — hence the swap. Exported so a regression test pins it comfortably above
// the real runtime.
export const REBUILD_TIMEOUT_MS = 10 * 60 * 1000;

export async function refreshRankings(): Promise<RefreshRankingsResult> {
  // Concurrent rebuilds race DELETE+INSERT into a
  // RankingEntry_personKey_key unique violation (the second tx's snapshot
  // cannot see the first's uncommitted rows) — queue them instead.
  return withCoalescedSerialLock("ranking-refresh", "Ranking Refresh", console.log, () =>
    rebuildRankings(),
  );
}

/**
 * Advisory lock key of the rebuild transaction. `withCoalescedSerialLock`
 * queues the rebuilds of ONE process; a rebuild in another process (a script
 * such as scripts/simulate-dwz-sync.ts beside the server, a second worker)
 * would meet this one at `CREATE TABLE "RankingEntry_next"` / `DROP TABLE
 * "RankingEntry"` and end in a deadlock (40P01) or a duplicate-table error.
 * The transaction-scoped advisory lock queues them across processes too;
 * it is released at commit / rollback.
 */
export const RANKING_REFRESH_LOCK_KEY = "ranking-refresh";

async function rebuildRankings(): Promise<RefreshRankingsResult> {
  await db.$transaction(
    async (tx) => {
      // First statement: wait for a rebuild of another process (see above).
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, RANKING_REFRESH_LOCK_KEY);
      // Async commit is safe here: the table is a derived artifact — if the
      // server crashes in the flush window we just rebuild on next sync.
      await tx.$executeRawUnsafe(`SET LOCAL synchronous_commit = off`);
      // Bound peak memory on the 3.8GB OOM-watched box: 128MB work_mem keeps
      // the staged sorts in RAM and disabling parallelism stops per-node
      // work_mem being multiplied across workers (this query barely
      // parallelizes anyway). Verified on prod 2026-07-11 to leave ~1GB free.
      // maintenance_work_mem bounds each of the serial index builds; jit off
      // because the one-shot stage-3 statement spent ~6s compiling for zero
      // gain (measured 2026-07-27).
      await tx.$executeRawUnsafe(`SET LOCAL work_mem = '128MB'`);
      await tx.$executeRawUnsafe(`SET LOCAL maintenance_work_mem = '256MB'`);
      await tx.$executeRawUnsafe(`SET LOCAL max_parallel_workers_per_gather = 0`);
      await tx.$executeRawUnsafe(`SET LOCAL jit = off`);

      // The live table's index + constraint catalog — the replacement table
      // reproduces exactly these, so schema migrations that add or drop an
      // index keep working without touching this code.
      const indexes = await tx.$queryRawUnsafe<
        { indexname: string; indexdef: string }[]
      >(
        `SELECT indexname, indexdef FROM pg_indexes
         WHERE schemaname = 'public' AND tablename = 'RankingEntry'
         ORDER BY indexname`,
      );
      const constraints = await tx.$queryRawUnsafe<
        { conname: string; contype: string }[]
      >(
        `SELECT conname, contype::text AS contype FROM pg_constraint
         WHERE conrelid = '"RankingEntry"'::regclass AND contype IN ('p', 'u')`,
      );
      const constraintNames = new Set(constraints.map((c) => c.conname));

      // Belt and braces: a leftover _next can only exist if a previous run
      // crashed BETWEEN transactions — impossible with the single-tx shape —
      // but a stray manual table must not break the weekly sync.
      await tx.$executeRawUnsafe(`DROP TABLE IF EXISTS "RankingEntry_next"`);
      await tx.$executeRawUnsafe(
        `CREATE TABLE "RankingEntry_next" (LIKE "RankingEntry" INCLUDING DEFAULTS)`,
      );

      // Stage the two big intermediates + ANALYZE so the planner sizes the
      // stage-3 joins on real cardinalities (see the const comments above).
      await tx.$executeRawUnsafe(COMBINED_SQL);
      await tx.$executeRawUnsafe(`ANALYZE _combined`);
      await tx.$executeRawUnsafe(RATINGS_SQL);
      await tx.$executeRawUnsafe(`ANALYZE _ratings`);

      // Heap-only fill: no indexes exist on _next yet, so the INSERT pays no
      // per-row index maintenance (the whole point of the swap).
      await tx.$executeRawUnsafe(buildRankingInsertSql(`"RankingEntry_next"`));

      // Bulk-build every index under a temporary _next name, then re-attach
      // the PRIMARY KEY / UNIQUE constraints on top of their indexes.
      for (const { indexname, indexdef } of indexes) {
        await tx.$executeRawUnsafe(
          indexdef
            .replace(`INDEX "${indexname}"`, `INDEX "${indexname}_next"`)
            .replace(`ON public."RankingEntry"`, `ON public."RankingEntry_next"`),
        );
      }
      for (const { conname, contype } of constraints) {
        const kind = contype === "p" ? "PRIMARY KEY" : "UNIQUE";
        await tx.$executeRawUnsafe(
          `ALTER TABLE "RankingEntry_next" ADD CONSTRAINT "${conname}_next"
           ${kind} USING INDEX "${conname}_next"`,
        );
      }

      // Atomic swap — the first statement that blocks readers, held only
      // until this transaction commits (milliseconds away).
      await tx.$executeRawUnsafe(`DROP TABLE "RankingEntry"`);
      await tx.$executeRawUnsafe(
        `ALTER TABLE "RankingEntry_next" RENAME TO "RankingEntry"`,
      );
      for (const { conname } of constraints) {
        // Renames the backing index along with the constraint.
        await tx.$executeRawUnsafe(
          `ALTER TABLE "RankingEntry" RENAME CONSTRAINT "${conname}_next" TO "${conname}"`,
        );
      }
      for (const { indexname } of indexes) {
        if (constraintNames.has(indexname)) continue; // renamed with its constraint
        await tx.$executeRawUnsafe(
          `ALTER INDEX "${indexname}_next" RENAME TO "${indexname}"`,
        );
      }
    },
    { timeout: REBUILD_TIMEOUT_MS, maxWait: 30_000 },
  );

  // Fresh planner stats — the table just went from N to M rows wholesale.
  await db.$executeRawUnsafe(`ANALYZE "RankingEntry"`);

  const [counts] = await db.$queryRawUnsafe<RefreshRankingsResult[]>(COUNTS_SQL);

  // Club talent-pipeline pass: recompute the Nachwuchsschmiede-Index aggregates
  // on every Club from the freshly-rebuilt RankingEntry. Runs OUTSIDE the
  // rebuild transaction (above), after ANALYZE, so the DELETE+INSERT tx stays
  // short; a crash between the two is repaired by the next refresh or the
  // startup catch-up.
  const talent = await updateClubTalentAggregates();

  return {
    ...counts,
    clubTalentUpdated: talent.updatedCount,
    clubTalentReset: talent.resetCount,
  };
}

/**
 * Post-sync wrapper: refresh failures must never fail the import that
 * triggered them (mirrors refreshClubsForSync). MUST be called while holding
 * the rating-list sync lock; every current caller already runs inside it.
 */
export async function refreshRankingsForSync(
  log: (line: string) => void = (line) => console.log(line),
): Promise<void> {
  try {
    log("[Ranking Refresh] Rebuilding ranking directory from rating lists...");
    const r = await refreshRankings();
    log(
      `[Ranking Refresh] Done: persons=${r.personCount} dwz=${r.dwzCount} ` +
        `fideOnly=${r.fideOnlyCount} active=${r.activeCount} region=${r.regionMatchedCount} ` +
        `percentile=${r.percentileCount} delta12m=${r.deltaCount} talentIndex=${r.talentIndexCount} ` +
        `perfGap=${r.perfGapCount} clubTalent updated=${r.clubTalentUpdated} reset=${r.clubTalentReset}`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`[Ranking Refresh] WARNING: refresh failed (import unaffected): ${message}`);
    console.error("[Ranking Refresh] post-sync refresh failed:", error);
  }
}
