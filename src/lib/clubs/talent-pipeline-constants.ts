/**
 * Client-safe constants for the club Talent-Pipeline leaderboard
 * (Nachwuchsschmiede-Index).
 *
 * Deliberately free of any `@/lib/db` / Prisma-runtime import so client
 * components (the filter bar) and the Zod validation layer can pull the sort
 * list and scalar thresholds without dragging the Prisma client into the
 * browser bundle. Mirrors the `presets.ts` split. The query builder in
 * `talent-pipeline-query.ts` imports and re-exports these for its server
 * consumers.
 */

/** Clubs with fewer than this many active U25 members are excluded from the
 *  leaderboard (one hot kid must not crown a club a "Nachwuchsschmiede"). Lives
 *  in the query layer, not the stored data, so it can be tuned without a refresh. */
export const MIN_PIPELINE_YOUTH_COUNT = 5;

export const PIPELINE_DEFAULT_PAGE_SIZE = 24;

export const PIPELINE_SORTS = [
  "youthDelta_desc", // default — the development signal
  "youthCount_desc",
  "youthTop10_desc",
  "youthAgeAdjusted_desc",
  "name_asc",
] as const;
export type PipelineSort = (typeof PIPELINE_SORTS)[number];

/** Coerce a raw `sort` query param to a valid sort, defaulting to youthDelta_desc. */
export function parsePipelineSort(raw: string | null | undefined): PipelineSort {
  return (PIPELINE_SORTS as readonly string[]).includes(raw ?? "")
    ? (raw as PipelineSort)
    : "youthDelta_desc";
}
