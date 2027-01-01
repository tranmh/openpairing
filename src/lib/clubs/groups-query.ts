import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { ClubDirectoryFilters, ClubSort } from "./directory-query";

/**
 * The groups of the public club directory: clubs created by users
 * (`LeagueClub`). Public are the name, the town of the first venue and the
 * number of members, never contact data or a venue's address.
 */
export function buildGroupWhere(f: ClubDirectoryFilters): Prisma.LeagueClubWhereInput {
  const contains = (value: string) => ({ contains: value, mode: "insensitive" as const });
  const and: Prisma.LeagueClubWhereInput[] = [];
  if (f.q) and.push({ OR: [{ name: contains(f.q) }, { shortName: contains(f.q) }] });
  if (f.city) and.push({ venues: { some: { city: contains(f.city) } } });
  // A venue has no field of its own for the postcode: it stands before the town.
  if (f.postalCode) and.push({ venues: { some: { OR: [{ city: contains(f.postalCode) }, { address: contains(f.postalCode) }] } } });
  return { AND: and };
}

const GROUP_SELECT = {
  id: true,
  name: true,
  shortName: true,
  venues: { select: { city: true }, orderBy: { number: "asc" }, take: 1 },
  _count: { select: { members: { where: { active: true } } } },
} as const satisfies Prisma.LeagueClubSelect;

export interface GroupSummary {
  id: string;
  name: string;
  shortName: string | null;
  city: string | null;
  memberCount: number;
}

type GroupRow = Prisma.LeagueClubGetPayload<{ select: typeof GROUP_SELECT }>;
const toSummary = ({ venues, _count, ...g }: GroupRow): GroupSummary => ({
  ...g,
  city: venues[0]?.city ?? null,
  memberCount: _count.members,
});

/** Groups have no rating average: every order but the one by members is by name. */
export async function listGroups(filters: ClubDirectoryFilters, sort: ClubSort, page: number, pageSize: number) {
  const where = buildGroupWhere(filters);
  const byName: Prisma.LeagueClubOrderByWithRelationInput[] = [{ name: "asc" }, { id: "asc" }];
  const [total, rows] = await Promise.all([
    db.leagueClub.count({ where }),
    db.leagueClub.findMany({
      where,
      select: GROUP_SELECT,
      orderBy: sort === "members_desc" ? [{ members: { _count: "desc" } }, ...byName] : byName,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { total, groups: rows.map(toSummary) };
}

export async function loadGroup(id: string): Promise<GroupSummary | null> {
  const row = await db.leagueClub.findUnique({ where: { id }, select: GROUP_SELECT });
  return row && toSummary(row);
}
