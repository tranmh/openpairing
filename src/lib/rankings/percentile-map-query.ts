import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { RATING_COLUMN, type RankingType } from "./ranking-types";
import {
  assemblePercentileMap,
  MAP_PERCENTILES,
  type PercentileMapResult,
  type RawCohortPercentiles,
} from "./percentile-map";

/**
 * Percentile-map data: for each birth-year cohort of active rated players, the
 * rating VALUE at p5/p10/p25/p50/p75/p90/p95 — the inverse of the stored
 * per-player percentile rank. One grouped `percentile_cont` pass in Postgres
 * (Prisma has no percentile_cont); the MIN_COHORT_SIZE gate + age derivation
 * live in the pure `assemblePercentileMap` so they stay unit-testable without a
 * DB. Precedent for the raw-SQL shape: src/lib/rankings/refresh-rankings.ts
 * (cohort_median) and src/lib/clubs/rating-stats.ts (whitelisted column via
 * Prisma.raw + parameterized filters via Prisma.sql).
 */

export interface PercentileMapQueryParams {
  type: RankingType;
  state?: string;
  /** DSB Landesverband entity code, e.g. "C00" (Württemberg). */
  lv?: string;
  /** DSB Bezirk entity code, e.g. "C03" (Bezirk Neckar-Fils). */
  bezirk?: string;
  sex?: "M" | "F";
  /** Age = referenceYear − birthYear; defaults to the current year. */
  referenceYear?: number;
}

/** ARRAY[...] literal for percentile_cont, derived from MAP_PERCENTILES. */
const PERCENTILE_FRACTIONS = Prisma.raw(
  `ARRAY[${MAP_PERCENTILES.map((p) => (p / 100).toFixed(2)).join(",")}]`,
);

export async function queryPercentileMap(
  params: PercentileMapQueryParams,
): Promise<PercentileMapResult> {
  const referenceYear = params.referenceYear ?? new Date().getFullYear();
  // RATING_COLUMN values are the literal (quoted, camelCase) DB column names;
  // params.type is a validated enum, so this identifier is whitelisted — never
  // user input interpolated into SQL.
  const ratingCol = Prisma.raw(`"${RATING_COLUMN[params.type]}"`);

  const filters: Prisma.Sql[] = [];
  if (params.sex) filters.push(Prisma.sql`AND "sex" = ${params.sex}`);
  if (params.state) filters.push(Prisma.sql`AND "state" = ${params.state}`);
  if (params.lv) filters.push(Prisma.sql`AND "lvCode" = ${params.lv}`);
  if (params.bezirk)
    filters.push(Prisma.sql`AND "bezirkCode" = ${params.bezirk}`);
  const filterSql = filters.length ? Prisma.join(filters, " ") : Prisma.empty;

  const rows = await db.$queryRaw<
    { birth_year: number; cohort_size: number; percentiles: number[] }[]
  >`
    SELECT "birthYear"   AS birth_year,
           count(*)::int AS cohort_size,
           percentile_cont(${PERCENTILE_FRACTIONS})
             WITHIN GROUP (ORDER BY ${ratingCol}) AS percentiles
    FROM "RankingEntry"
    WHERE "active" = true
      AND ${ratingCol} IS NOT NULL
      AND "birthYear" IS NOT NULL
      ${filterSql}
    GROUP BY "birthYear"
    ORDER BY "birthYear" DESC
  `;

  const raw: RawCohortPercentiles[] = rows.map((r) => ({
    birthYear: Number(r.birth_year),
    cohortSize: Number(r.cohort_size),
    percentiles: r.percentiles.map((p) => Math.round(Number(p))),
  }));

  return assemblePercentileMap(raw, referenceYear);
}
