import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";

/**
 * Aggregate rating statistics for the public "Zahlen" dashboard: headline
 * counts plus DWZ and Elo distribution histograms and the top clubs by average
 * rating. Histograms are bucketed in SQL (one grouped pass per list type) and
 * shaped into fixed bins by the pure {@link normalizeHistogram} helper.
 */

export interface HistogramBin {
  /** Inclusive lower bound of the bin (e.g. 1500 means 1500–1599). */
  from: number;
  label: string;
  count: number;
}

export interface RatingStats {
  clubCount: number;
  dwzPlayerCount: number;
  eloPlayerCount: number;
  dwzHistogram: HistogramBin[];
  eloHistogram: HistogramBin[];
  topDwzClubs: TopClub[];
  topEloClubs: TopClub[];
}

export interface TopClub {
  slug: string;
  name: string;
  city: string | null;
  memberCount: number;
  rating: number;
}

export interface HistogramOptions {
  min: number;
  max: number;
  step: number;
}

/**
 * Optional DSB organization scope: Landesverband ("C00" Württemberg) and/or
 * Bezirk ("C03" Neckar-Fils) entity codes. Club-level stats filter on the
 * Club columns directly; the entry-level histograms/counts resolve the club
 * through ClubOrg via the ZPS prefix of the DWZ national id.
 */
export interface RatingStatsFilter {
  lv?: string;
  bezirk?: string;
}

function hasOrgFilter(filter: RatingStatsFilter): boolean {
  return Boolean(filter.lv || filter.bezirk);
}

/** Club-table where fragment for the org scope ({} when unfiltered). */
function orgClubWhere(filter: RatingStatsFilter): Prisma.ClubWhereInput {
  return {
    ...(filter.lv ? { lvCode: filter.lv } : {}),
    ...(filter.bezirk ? { bezirkCode: filter.bezirk } : {}),
  };
}

/**
 * SQL fragment constraining RatingListEntry rows (aliased `e`) to clubs in
 * the selected org: the ZPS is the part of the national id before the first
 * "-", resolved through ClubOrg. `Prisma.empty` when no filter is set, so the
 * unfiltered queries stay exactly as before.
 */
function orgEntryCondition(filter: RatingStatsFilter): Prisma.Sql {
  if (!hasOrgFilter(filter)) return Prisma.empty;
  return Prisma.sql`AND EXISTS (
      SELECT 1 FROM "ClubOrg" o
      WHERE o.zps = split_part(e."nationalId", '-', 1)
      ${filter.lv ? Prisma.sql`AND o."lvCode" = ${filter.lv}` : Prisma.empty}
      ${filter.bezirk ? Prisma.sql`AND o."bezirkCode" = ${filter.bezirk}` : Prisma.empty}
    )`;
}

const DWZ_OPTS: HistogramOptions = { min: 600, max: 2600, step: 200 };
const ELO_OPTS: HistogramOptions = { min: 1000, max: 2800, step: 200 };

/** Shapes raw (bucketStart, count) rows into a dense, ordered set of bins.
 *  Buckets below `min` fold into the first bin and buckets at/above `max` fold
 *  into the last; every bin in [min, max] is present even with a zero count. */
export function normalizeHistogram(
  raw: { bucket: number; count: number }[],
  { min, max, step }: HistogramOptions,
): HistogramBin[] {
  const counts = new Map<number, number>();
  for (let b = min; b <= max; b += step) counts.set(b, 0);

  for (const { bucket, count } of raw) {
    const clamped = Math.min(Math.max(bucket, min), max);
    // Snap to the bin start in case the SQL step differs from the display step.
    const binStart = min + Math.floor((clamped - min) / step) * step;
    counts.set(binStart, (counts.get(binStart) ?? 0) + count);
  }

  const bins: HistogramBin[] = [];
  for (let b = min; b <= max; b += step) {
    const label =
      b === max ? `${b}+` : b === min ? `<${b + step}` : `${b}–${b + step - 1}`;
    bins.push({ from: b, label, count: counts.get(b) ?? 0 });
  }
  return bins;
}

async function histogramFor(
  type: "DWZ" | "FIDE_STANDARD",
  opts: HistogramOptions,
  filter: RatingStatsFilter,
): Promise<HistogramBin[]> {
  const rows = await db.$queryRaw<{ bucket: number; count: bigint }[]>`
    SELECT (e.rating / ${opts.step}) * ${opts.step} AS bucket, COUNT(*)::int AS count
    FROM "RatingListEntry" e
    JOIN "RatingList" l ON e."ratingListId" = l.id
    WHERE l.type = ${Prisma.raw(`'${type}'`)} AND e.rating > 0 AND l."playerCount" > 0
    ${orgEntryCondition(filter)}
    GROUP BY bucket
  `;
  return normalizeHistogram(
    rows.map((r) => ({ bucket: Number(r.bucket), count: Number(r.count) })),
    opts,
  );
}

/** Rated-player headline count; drops to raw SQL only when an org filter
 *  needs the ZPS→ClubOrg resolution Prisma's where can't express. */
async function ratedPlayerCount(
  type: "DWZ" | "FIDE_STANDARD",
  filter: RatingStatsFilter,
): Promise<number> {
  if (!hasOrgFilter(filter)) {
    return db.ratingListEntry.count({
      where: { rating: { gt: 0 }, ratingList: { type, playerCount: { gt: 0 } } },
    });
  }
  const rows = await db.$queryRaw<{ count: number }[]>`
    SELECT COUNT(*)::int AS count
    FROM "RatingListEntry" e
    JOIN "RatingList" l ON e."ratingListId" = l.id
    WHERE l.type = ${Prisma.raw(`'${type}'`)} AND e.rating > 0 AND l."playerCount" > 0
    ${orgEntryCondition(filter)}
  `;
  return Number(rows[0]?.count ?? 0);
}

export async function getRatingStats(
  filter: RatingStatsFilter = {},
): Promise<RatingStats> {
  const [
    clubCount,
    dwzPlayerCount,
    eloPlayerCount,
    dwzHistogram,
    eloHistogram,
    topDwzClubs,
    topEloClubs,
  ] = await Promise.all([
    db.club.count({
      where: { memberCount: { gt: 0 }, ...orgClubWhere(filter) },
    }),
    ratedPlayerCount("DWZ", filter),
    ratedPlayerCount("FIDE_STANDARD", filter),
    histogramFor("DWZ", DWZ_OPTS, filter),
    histogramFor("FIDE_STANDARD", ELO_OPTS, filter),
    topClubs("avgDwz", filter),
    topClubs("avgElo", filter),
  ]);

  return {
    clubCount,
    dwzPlayerCount,
    eloPlayerCount,
    dwzHistogram,
    eloHistogram,
    topDwzClubs,
    topEloClubs,
  };
}

/** Top clubs by an average-rating column, requiring a minimum roster so a
 *  one-GM club doesn't top the chart. */
async function topClubs(
  field: "avgDwz" | "avgElo",
  filter: RatingStatsFilter,
): Promise<TopClub[]> {
  const rows = await db.club.findMany({
    where: { memberCount: { gte: 5 }, [field]: { not: null }, ...orgClubWhere(filter) },
    select: { slug: true, name: true, city: true, memberCount: true, [field]: true },
    orderBy: { [field]: "desc" },
    take: 10,
  });
  return rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    city: r.city,
    memberCount: r.memberCount,
    rating: (r[field] as number) ?? 0,
  }));
}
