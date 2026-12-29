import type { RankingEntry } from "@/generated/prisma/client";

/**
 * Pure, db-free ranking constants + types. Kept separate from ranking-query.ts
 * (which imports `@/lib/db`) so Client Components can import a column map or the
 * age-adjusted union without dragging Prisma + the `pg` adapter into the browser
 * bundle. ranking-query.ts re-exports everything here for server-side callers.
 */

export type RankingType = "DWZ" | "FIDE_STANDARD" | "FIDE_RAPID" | "FIDE_BLITZ";

/**
 * The four rating types as a runtime array (enum source for Zod, filter bars,
 * chart series). Kept distinct from AGE_ADJUSTED_TYPES so callers express which
 * feature they mean, even though the values currently coincide.
 */
export const RANKING_TYPES = [
  "DWZ",
  "FIDE_STANDARD",
  "FIDE_RAPID",
  "FIDE_BLITZ",
] as const satisfies readonly RankingType[];

/** RankingType → the RankingEntry column ranked by. */
export const RATING_COLUMN = {
  DWZ: "dwz",
  FIDE_STANDARD: "fideStd",
  FIDE_RAPID: "fideRapid",
  FIDE_BLITZ: "fideBlitz",
} as const satisfies Record<RankingType, keyof RankingEntry>;

/** RankingType → the stored current-bracket percentile column. */
export const PERCENTILE_COLUMN = {
  DWZ: "dwzPercentile",
  FIDE_STANDARD: "fideStdPercentile",
  FIDE_RAPID: "fideRapidPercentile",
  FIDE_BLITZ: "fideBlitzPercentile",
} as const satisfies Record<RankingType, keyof RankingEntry>;

/** Talent-momentum windows: how far back the percentile delta reaches. */
export const TALENT_WINDOWS = ["1m", "3m", "6m", "12m"] as const;
export type TalentWindow = (typeof TALENT_WINDOWS)[number];

/**
 * [window][RankingType] → the materialized birth-year-percentile delta column.
 * Four windows so the talent finder is useful with as little as one month of
 * snapshot history, not only after a full year.
 */
export const DELTA_COLUMN = {
  "1m": {
    DWZ: "dwzPercentileDelta1m",
    FIDE_STANDARD: "fideStdPercentileDelta1m",
    FIDE_RAPID: "fideRapidPercentileDelta1m",
    FIDE_BLITZ: "fideBlitzPercentileDelta1m",
  },
  "3m": {
    DWZ: "dwzPercentileDelta3m",
    FIDE_STANDARD: "fideStdPercentileDelta3m",
    FIDE_RAPID: "fideRapidPercentileDelta3m",
    FIDE_BLITZ: "fideBlitzPercentileDelta3m",
  },
  "6m": {
    DWZ: "dwzPercentileDelta6m",
    FIDE_STANDARD: "fideStdPercentileDelta6m",
    FIDE_RAPID: "fideRapidPercentileDelta6m",
    FIDE_BLITZ: "fideBlitzPercentileDelta6m",
  },
  "12m": {
    DWZ: "dwzPercentileDelta12m",
    FIDE_STANDARD: "fideStdPercentileDelta12m",
    FIDE_RAPID: "fideRapidPercentileDelta12m",
    FIDE_BLITZ: "fideBlitzPercentileDelta12m",
  },
} as const satisfies Record<TalentWindow, Record<RankingType, keyof RankingEntry>>;

/**
 * The age-adjusted rating (rating − same-birth-year cohort median) is now
 * computed for every rating type and every age — see
 * src/lib/rankings/age-adjusted.ts. The union stays a distinct alias so callers
 * reading the score column keep expressing intent, but it mirrors RankingType.
 */
export const AGE_ADJUSTED_TYPES = [
  "DWZ",
  "FIDE_STANDARD",
  "FIDE_RAPID",
  "FIDE_BLITZ",
] as const;
export type AgeAdjustedRankingType = (typeof AGE_ADJUSTED_TYPES)[number];

/** AgeAdjustedRankingType → the materialized age-adjusted score column. */
export const AGE_ADJUSTED_COLUMN = {
  DWZ: "dwzAgeAdjusted",
  FIDE_STANDARD: "fideStdAgeAdjusted",
  FIDE_RAPID: "fideRapidAgeAdjusted",
  FIDE_BLITZ: "fideBlitzAgeAdjusted",
} as const satisfies Record<AgeAdjustedRankingType, keyof RankingEntry>;

export const RANKINGS_PAGE_SIZE = 50;

/**
 * Deep-offset guard: past this page the answer is "refine your filter", not
 * page 201 — an unbounded OFFSET scan would also walk the whole index. The UI
 * must surface the cap explicitly (no silent truncation).
 */
export const RANKINGS_MAX_PAGE = 200;
