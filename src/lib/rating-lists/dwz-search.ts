import { db } from "@/lib/db";

export interface DwzSearchPlayer {
  id: string;
  name: string;
  dwz: number;
  club: string;
  fideId: string | null;
  nationalId: string | null;
  birthDate: string | null;
  federation: string | null;
  sex: string | null;
  pkz: string | null;
  dwzIndex: number | null;
  /** DSB playing-right at this club: true = active, false = passive, null =
   *  unknown (pre-import data). One row per club, so this distinguishes a
   *  player's active club from their passive memberships. */
  membershipActive: boolean | null;
}

/**
 * Search the local DWZ rating list in the database.
 * Default: startsWith match on name. Prefix with * for substring match.
 * Optional `club` narrows results by club name (case-insensitive substring).
 * Returns null if no DWZ list is imported.
 */
export async function searchDwzLocal(
  query: string,
  options: { limit: number; offset: number; club?: string },
): Promise<{ players: DwzSearchPlayer[]; total: number } | null> {
  // Only consider completed lists. playerCount=0 marks an in-progress / failed
  // import (see syncDwzRatingList); surfacing its partial entries would mix
  // half-imported rows with the previous complete list.
  //
  // The NEWEST complete list: an import marks the new list complete before it
  // deletes the old one (milestone capture runs in between, dwz-zip-import.ts),
  // so two complete lists exist for a while. Without an order Postgres returns
  // whichever row it scans first — after the playerCount UPDATE moved the new
  // list's row to the end of the heap, usually the stale one.
  const dwzList = await db.ratingList.findFirst({
    where: { type: "DWZ", playerCount: { gt: 0 } },
    orderBy: [{ importedAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });

  if (!dwzList) return null;

  const hasWildcard = query.startsWith("*");
  const searchTerm = (hasWildcard ? query.slice(1) : query).trim();
  const clubTerm = (options.club ?? "").trim();

  // Require at least one searchable criterion.
  if (!searchTerm && !clubTerm) {
    return { players: [], total: 0 };
  }

  const where: Record<string, unknown> = {
    ratingListId: dwzList.id,
  };

  if (clubTerm) {
    where.club = { contains: clubTerm, mode: "insensitive" as const };
  }

  if (searchTerm) {
    const nameFilter = hasWildcard
      ? { contains: searchTerm, mode: "insensitive" as const }
      : { startsWith: searchTerm, mode: "insensitive" as const };

    where.OR = [
      { name: nameFilter },
      { fideId: searchTerm },
      { nationalId: searchTerm },
      { pkz: searchTerm },
    ];
  }

  const [entries, total] = await Promise.all([
    db.ratingListEntry.findMany({
      where,
      orderBy: { name: "asc" },
      take: options.limit,
      skip: options.offset,
    }),
    db.ratingListEntry.count({ where }),
  ]);

  const players = dedupeMemberships(entries.map(mapEntryToDwzSearchPlayer));
  return { players, total };
}

/** Collapses a person's multiple club-membership rows (same `pkz`) to one,
 *  preferring the ACTIVE membership — the registrant must not accidentally
 *  register under a passive membership's club. Rows without a `pkz` are never
 *  merged. Page-local by design: results are ordered by name, so a person's
 *  rows are adjacent except at a page boundary; `total` intentionally keeps
 *  the raw row count (it only feeds "more results" hints). */
function dedupeMemberships(players: DwzSearchPlayer[]): DwzSearchPlayer[] {
  const byPerson = new Map<string, DwzSearchPlayer>();
  for (const player of players) {
    const key = player.pkz && player.pkz !== "" ? `pkz:${player.pkz}` : `id:${player.id}`;
    const existing = byPerson.get(key);
    if (!existing) {
      byPerson.set(key, player);
    } else if (player.membershipActive === true && existing.membershipActive !== true) {
      byPerson.set(key, player);
    }
  }
  return [...byPerson.values()];
}

function mapEntryToDwzSearchPlayer(
  entry: {
    id: string;
    name: string;
    rating: number;
    fideId: string | null;
    nationalId: string | null;
    birthDate: string | null;
    federation: string | null;
    sex: string | null;
    club: string | null;
    pkz: string | null;
    dwzIndex: number | null;
    membershipActive: boolean | null;
  },
): DwzSearchPlayer {
  return {
    id: entry.id,
    name: entry.name,
    dwz: entry.rating,
    club: entry.club || "",
    fideId: entry.fideId,
    nationalId: entry.nationalId,
    birthDate: entry.birthDate,
    federation: entry.federation,
    sex: entry.sex,
    pkz: entry.pkz,
    dwzIndex: entry.dwzIndex,
    membershipActive: entry.membershipActive,
  };
}
