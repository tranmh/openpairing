import type { Prisma } from "@/generated/prisma/client";

/**
 * Shared query-building for the public club directory. Extracted so the
 * paginated directory route (`/api/public/clubs`) and the JSON export route
 * (`/api/public/clubs/export.json`) filter and sort identically — the export is
 * literally "the current directory view, unpaginated".
 */

export const CLUB_SORTS = [
  "members_desc",
  "avgDwz_desc",
  "avgElo_desc",
  "name_asc",
] as const;
export type ClubSort = (typeof CLUB_SORTS)[number];

export const CLUB_ORDER_BY: Record<ClubSort, Prisma.ClubOrderByWithRelationInput[]> = {
  members_desc: [{ memberCount: "desc" }, { name: "asc" }],
  avgDwz_desc: [{ avgDwz: "desc" }, { name: "asc" }],
  avgElo_desc: [{ avgElo: "desc" }, { name: "asc" }],
  name_asc: [{ name: "asc" }],
};

/** Columns surfaced for each club in both the directory list and the export. */
export const CLUB_SUMMARY_SELECT = {
  slug: true,
  name: true,
  federation: true,
  city: true,
  postalCode: true,
  latitude: true,
  longitude: true,
  memberCount: true,
  avgDwz: true,
  topDwz: true,
  avgElo: true,
  topElo: true,
} as const;

export interface ClubDirectoryFilters {
  q: string;
  postalCode: string;
  city: string;
}

/** Coerce a raw `sort` query param to a valid sort, defaulting to members_desc. */
export function parseClubSort(raw: string | null | undefined): ClubSort {
  return (CLUB_SORTS as readonly string[]).includes(raw ?? "")
    ? (raw as ClubSort)
    : "members_desc";
}

/** Read + trim the directory filter params from a query string. Pure. */
export function parseClubFilters(searchParams: URLSearchParams): ClubDirectoryFilters {
  return {
    q: (searchParams.get("q") ?? "").trim(),
    postalCode: (searchParams.get("postalCode") ?? "").trim(),
    city: (searchParams.get("city") ?? "").trim(),
  };
}

/**
 * Build the Prisma `where` for the directory. Only clubs that currently have
 * members are surfaced; zeroed-out clubs (gone from every rating list) stay
 * hidden but keep their imported coordinates.
 */
export function buildClubDirectoryWhere(f: ClubDirectoryFilters): Prisma.ClubWhereInput {
  const where: Prisma.ClubWhereInput = { memberCount: { gt: 0 } };
  if (f.q.length > 0) where.name = { contains: f.q, mode: "insensitive" };
  if (f.postalCode.length > 0) where.postalCode = { startsWith: f.postalCode };
  if (f.city.length > 0) where.city = { contains: f.city, mode: "insensitive" };
  return where;
}
