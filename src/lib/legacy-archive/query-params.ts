import { z } from "zod";

/**
 * Query contract for the public DWZ archive (`LegacyDwzTournament` &co.).
 *
 * The archive is an *external/large pool* — the portal64 dump carries tens of
 * thousands of tournaments — so listing is paginated by contract (repo rule:
 * external pools paginate, and a cap is never the fix for a full page). All
 * helpers here are pure; DB access lives in `queries.ts`.
 */

export const ARCHIVE_DEFAULT_PAGE_SIZE = 25;
export const ARCHIVE_MAX_PAGE_SIZE = 100;
/** Guards against `?page=1e9` turning into a giant OFFSET scan. */
export const ARCHIVE_MAX_PAGE = 10_000;

export const archiveTournamentListQuerySchema = z.object({
  /** Free text matched against tournament name and DSB tournament code. */
  q: z.string().trim().min(2).max(120).optional(),
  /** DSB organisation code (`organisationVkz`), prefix match. */
  vkz: z.string().trim().regex(/^[A-Za-z0-9]{1,16}$/).optional(),
  /** Calendar year of `finishedOn`. */
  year: z.coerce.number().int().min(1900).max(2999).optional(),
  page: z.coerce.number().int().min(1).max(ARCHIVE_MAX_PAGE).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(ARCHIVE_MAX_PAGE_SIZE)
    .default(ARCHIVE_DEFAULT_PAGE_SIZE),
});

export type ArchiveTournamentListQuery = z.infer<
  typeof archiveTournamentListQuerySchema
>;

export const archiveTournamentDetailQuerySchema = z.object({
  /** Include the flat game list. Off by default — a large open is ~1000 rows. */
  games: z
    .enum(["1", "0", "true", "false"])
    .optional()
    .transform((v) => v === "1" || v === "true"),
});

export type ArchiveTournamentDetailQuery = z.infer<
  typeof archiveTournamentDetailQuerySchema
>;

/** `searchParams` → the raw record the schemas expect (absent = `undefined`,
 *  so `.default()` applies instead of failing on an empty string). */
export function archiveListInput(
  searchParams: URLSearchParams,
): Record<string, string | undefined> {
  const pick = (key: string) => {
    const value = searchParams.get(key)?.trim();
    return value ? value : undefined;
  };
  return {
    q: pick("q"),
    vkz: pick("vkz"),
    year: pick("year"),
    page: pick("page"),
    pageSize: pick("pageSize"),
  };
}

/** Half-open `[Jan 1, Jan 1 next year)` range in UTC — avoids the off-by-one
 *  a local-time `new Date(year, 0, 1)` produces east/west of UTC. */
export function yearRangeFilter(year: number): { gte: Date; lt: Date } {
  return {
    gte: new Date(Date.UTC(year, 0, 1)),
    lt: new Date(Date.UTC(year + 1, 0, 1)),
  };
}

/** Prisma `where` for the archive listing. Pure — returns a plain object so it
 *  is unit-testable without a database. */
export function buildArchiveTournamentWhere(query: {
  q?: string;
  vkz?: string;
  year?: number;
}): Record<string, unknown> {
  const and: Record<string, unknown>[] = [];

  if (query.q) {
    and.push({
      OR: [
        { name: { contains: query.q, mode: "insensitive" } },
        { tcode: { contains: query.q, mode: "insensitive" } },
      ],
    });
  }
  if (query.vkz) {
    and.push({ organisationVkz: { startsWith: query.vkz, mode: "insensitive" } });
  }
  if (query.year != null) {
    and.push({ finishedOn: yearRangeFilter(query.year) });
  }

  return and.length > 0 ? { AND: and } : {};
}

export function archiveSkip(page: number, pageSize: number): number {
  return (Math.max(Math.trunc(page), 1) - 1) * Math.max(Math.trunc(pageSize), 1);
}

/** Serializes the active filter back into a query string for pager links.
 *  Empty/absent filters are omitted so `/public/dwz-archive` stays clean, and
 *  `page=1` is dropped (it is the default). Pure. */
export function archiveQueryString(
  query: Partial<ArchiveTournamentListQuery>,
  overrides: Partial<ArchiveTournamentListQuery> = {},
): string {
  const merged = { ...query, ...overrides };
  const params = new URLSearchParams();
  if (merged.q) params.set("q", merged.q);
  if (merged.vkz) params.set("vkz", merged.vkz);
  if (merged.year != null) params.set("year", String(merged.year));
  if (merged.page != null && merged.page > 1) params.set("page", String(merged.page));
  if (merged.pageSize != null && merged.pageSize !== ARCHIVE_DEFAULT_PAGE_SIZE) {
    params.set("pageSize", String(merged.pageSize));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

/** A tournament is addressable by its legacy numeric id (what portal64 URLs and
 *  operators use) or by the cuid we assigned. Digits-only → legacy id. */
export function tournamentRefWhere(
  idOrLegacyId: string,
): { legacyId: number } | { id: string } {
  const trimmed = idOrLegacyId.trim();
  if (/^\d{1,9}$/.test(trimmed)) return { legacyId: Number(trimmed) };
  return { id: trimmed };
}
