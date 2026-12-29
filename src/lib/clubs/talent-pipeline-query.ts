import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import {
  MIN_PIPELINE_YOUTH_COUNT,
  PIPELINE_DEFAULT_PAGE_SIZE,
  PIPELINE_SORTS,
  parsePipelineSort,
  type PipelineSort,
} from "@/lib/clubs/talent-pipeline-constants";

/**
 * Shared query-building for the club Talent-Pipeline leaderboard
 * (Nachwuchsschmiede-Index). Extracted so the page, the paginated view and the
 * JSON export filter and sort identically — the export is literally "the
 * current leaderboard view, unpaginated".
 *
 * Reads only the materialized talent aggregates on `Club` (recomputed at the
 * tail of every ranking refresh, see refresh-club-talent.ts). This is an
 * aggregate over a ≤ ~3k-row table, so simple page/pageSize pagination is
 * correct and cheap — no deep-offset cap like the 826k-row player rankings.
 *
 * The client-safe scalar constants (`PIPELINE_SORTS`, thresholds, the sort
 * parser) live in `talent-pipeline-constants.ts` — kept out of this file so the
 * client filter bar and the Zod layer don't drag `@/lib/db` into the browser
 * bundle — and are re-exported here for this module's server consumers.
 */
export {
  MIN_PIPELINE_YOUTH_COUNT,
  PIPELINE_DEFAULT_PAGE_SIZE,
  PIPELINE_SORTS,
  parsePipelineSort,
  type PipelineSort,
};

// The two nullable median columns sort NULLs last so a "no data yet" club never
// outranks a measured one; the two Int columns are NOT NULL (Prisma rejects the
// nulls option on them) so they take a plain "desc". Every metric sort carries a
// `name` tiebreak for stable pagination.
export const PIPELINE_ORDER_BY: Record<
  PipelineSort,
  Prisma.ClubOrderByWithRelationInput[]
> = {
  youthDelta_desc: [
    { youthDeltaMedian12m: { sort: "desc", nulls: "last" } },
    { name: "asc" },
  ],
  youthCount_desc: [{ youthCount: "desc" }, { name: "asc" }],
  youthTop10_desc: [{ youthTop10Count: "desc" }, { name: "asc" }],
  youthAgeAdjusted_desc: [
    { youthAgeAdjustedMedian: { sort: "desc", nulls: "last" } },
    { name: "asc" },
  ],
  name_asc: [{ name: "asc" }],
};

/** Columns surfaced for each club in both the leaderboard list and the export. */
export const PIPELINE_SUMMARY_SELECT = {
  slug: true,
  name: true,
  city: true,
  state: true,
  memberCount: true,
  youthCount: true,
  youthDeltaMedian12m: true,
  youthTop10Count: true,
  youthAgeAdjustedMedian: true,
} as const;

export interface PipelineFilters {
  q: string;
  state: string;
  /** DSB Landesverband entity code of the CLUB (e.g. "C00" Württemberg). */
  lv: string;
  /** DSB Bezirk entity code of the CLUB (e.g. "C03" Neckar-Fils). */
  bezirk: string;
}

export type PipelineRow = Prisma.ClubGetPayload<{
  select: typeof PIPELINE_SUMMARY_SELECT;
}>;

export interface PipelinePage {
  rows: PipelineRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * Build the Prisma `where` for the leaderboard. Only clubs that currently have
 * members AND clear the youth threshold are ranked; the free-text name and
 * exact-state filters narrow further. Empty filter strings add nothing.
 */
export function buildPipelineWhere(f: PipelineFilters): Prisma.ClubWhereInput {
  const where: Prisma.ClubWhereInput = {
    memberCount: { gt: 0 },
    youthCount: { gte: MIN_PIPELINE_YOUTH_COUNT },
  };
  if (f.q.length > 0) where.name = { contains: f.q, mode: "insensitive" };
  if (f.state.length > 0) where.state = f.state;
  if (f.lv.length > 0) where.lvCode = f.lv;
  if (f.bezirk.length > 0) where.bezirkCode = f.bezirk;
  return where;
}

export interface QueryTalentPipelineParams extends PipelineFilters {
  sort: PipelineSort;
  page: number;
  pageSize?: number;
}

export async function queryTalentPipeline(
  params: QueryTalentPipelineParams,
): Promise<PipelinePage> {
  const pageSize = params.pageSize ?? PIPELINE_DEFAULT_PAGE_SIZE;
  const page = Math.max(1, Math.trunc(params.page));
  const where = buildPipelineWhere({
    q: params.q,
    state: params.state,
    lv: params.lv,
    bezirk: params.bezirk,
  });

  const [total, rows] = await Promise.all([
    db.club.count({ where }),
    db.club.findMany({
      where,
      select: PIPELINE_SUMMARY_SELECT,
      orderBy: PIPELINE_ORDER_BY[params.sort],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    rows,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
