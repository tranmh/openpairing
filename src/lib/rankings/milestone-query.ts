import { db } from "@/lib/db";
import { RANKINGS_PAGE_SIZE, RANKINGS_MAX_PAGE } from "./ranking-query";
import type { RankingType } from "./ranking-types";

/**
 * Read side of the milestone record boards ("Jüngste, die je 1800 erreichten").
 * MilestoneCrossing has no Prisma relation to RankingEntry, so this is a raw
 * join `m.subjectKey = RankingEntry.pkz` (DWZ) / `= fideId` (FIDE_*), with the
 * join column drawn from a hardcoded allowlist (never from input). Rides the
 * MilestoneCrossing(type, threshold, censored, ageAtCrossing) index youngest-
 * first, nested-looping ~100 probes into RankingEntry(pkz|fideId).
 *
 * Defaults hide left-censored ("≤ X", minimum-known-age) rows and rows without
 * a computable age (birthYear unknown). Ordering tiebreaks on observedAt then
 * subjectKey so equal displayed ages stay deterministic across pages.
 */

/** RankingEntry column carrying the subjectKey. Hardcoded allowlist. */
export function personColumnFor(type: RankingType): "pkz" | "fideId" {
  return type === "DWZ" ? "pkz" : "fideId";
}

export interface MilestoneQueryParams {
  type: RankingType;
  threshold: number;
  sex?: "M" | "F";
  state?: string;
  /** DSB Landesverband entity code, e.g. "C00" (Württemberg). */
  lv?: string;
  /** DSB Bezirk entity code, e.g. "C03" (Bezirk Neckar-Fils). */
  bezirk?: string;
  /** Include left-censored (minimum-known-age) rows. Default false. */
  includeCensored?: boolean;
  page?: number;
}

export interface MilestoneRecordRow {
  rank: number;
  name: string;
  title: string | null;
  fideId: string | null;
  pkz: string | null;
  dwzIndex: number | null;
  club: string | null;
  clubSlug: string | null;
  state: string | null;
  birthYear: number | null;
  /** Age at crossing (one decimal, non-null here). */
  ageAtCrossing: number;
  /** When the crossing was observed (the record tiebreak + displayed date). */
  observedAt: Date;
  /** True for a minimum-known-age row ("≤"); only present when includeCensored. */
  censored: boolean;
}

export interface MilestoneRecordPage {
  rows: MilestoneRecordRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** True when total exceeds the deep-offset cap — UI must say so. */
  capped: boolean;
}

interface BuiltMilestoneSql {
  listSql: string;
  countSql: string;
  /** Positional params for both statements (count uses a prefix of these). */
  values: unknown[];
  /** Number of leading params the count statement uses (excludes limit/offset). */
  countParamCount: number;
}

/**
 * Build the list + count SQL with positional params. Pure (no DB) so the WHERE
 * shape — censored/age guards, optional sex/state, ordering, pagination — can
 * be unit-tested. The join column is interpolated from the allowlist above.
 */
export function buildMilestoneRecordsSql(
  params: MilestoneQueryParams,
  page: number,
): BuiltMilestoneSql {
  const col = personColumnFor(params.type);
  const values: unknown[] = [params.type, params.threshold];
  const where: string[] = [
    `m."type" = $1::"RatingListType"`,
    `m."threshold" = $2`,
    `m."ageAtCrossing" IS NOT NULL`,
  ];
  if (!params.includeCensored) where.push(`m."censored" = false`);
  if (params.sex) {
    values.push(params.sex);
    where.push(`re."sex" = $${values.length}`);
  }
  if (params.state) {
    values.push(params.state);
    where.push(`re."state" = $${values.length}`);
  }
  if (params.lv) {
    values.push(params.lv);
    where.push(`re."lvCode" = $${values.length}`);
  }
  if (params.bezirk) {
    values.push(params.bezirk);
    where.push(`re."bezirkCode" = $${values.length}`);
  }
  const countParamCount = values.length;
  const whereSql = where.join("\n      AND ");

  const from = `
    FROM "MilestoneCrossing" m
    JOIN "RankingEntry" re ON re."${col}" = m."subjectKey"
    WHERE ${whereSql}`;

  const countSql = `SELECT count(*)::int AS total ${from}`;

  values.push(RANKINGS_PAGE_SIZE);
  const limitParam = values.length;
  values.push((page - 1) * RANKINGS_PAGE_SIZE);
  const offsetParam = values.length;

  const listSql = `
    SELECT re."name", re."title", re."fideId", re."pkz", re."dwzIndex",
           re."club", re."clubSlug", re."state", m."birthYear",
           m."ageAtCrossing", m."observedAt", m."censored"
    ${from}
    ORDER BY m."ageAtCrossing" ASC, m."observedAt" ASC, m."subjectKey" ASC
    LIMIT $${limitParam} OFFSET $${offsetParam}`;

  return { listSql, countSql, values, countParamCount };
}

export async function queryMilestoneRecords(
  params: MilestoneQueryParams,
): Promise<MilestoneRecordPage> {
  const requestedPage = Math.max(1, Math.trunc(params.page ?? 1));
  const page = Math.min(requestedPage, RANKINGS_MAX_PAGE);
  const { listSql, countSql, values, countParamCount } =
    buildMilestoneRecordsSql(params, page);

  const [countRows, listRows] = await Promise.all([
    db.$queryRawUnsafe<{ total: number }[]>(
      countSql,
      ...values.slice(0, countParamCount),
    ),
    db.$queryRawUnsafe<Omit<MilestoneRecordRow, "rank">[]>(listSql, ...values),
  ]);
  const total = countRows[0]?.total ?? 0;

  const reachablePages = Math.min(
    Math.ceil(total / RANKINGS_PAGE_SIZE),
    RANKINGS_MAX_PAGE,
  );
  return {
    rows: listRows.map((row, i) => ({
      ...row,
      rank: (page - 1) * RANKINGS_PAGE_SIZE + i + 1,
    })),
    total,
    page,
    pageSize: RANKINGS_PAGE_SIZE,
    totalPages: reachablePages,
    capped: total > RANKINGS_MAX_PAGE * RANKINGS_PAGE_SIZE,
  };
}

/**
 * The uncensored ages of everyone who reached (type, threshold) — the pace
 * percentile pool for the profile chip. Censored (upper-bound) ages are
 * excluded so they can't bias the distribution old and flatter everyone.
 */
export async function loadMilestonePaceCohort(
  type: RankingType,
  threshold: number,
): Promise<number[]> {
  const rows = await db.milestoneCrossing.findMany({
    where: {
      type,
      threshold,
      censored: false,
      ageAtCrossing: { not: null },
    },
    select: { ageAtCrossing: true },
  });
  return rows.map((r) => r.ageAtCrossing as number);
}
