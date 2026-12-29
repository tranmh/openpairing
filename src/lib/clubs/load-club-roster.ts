import { db } from "@/lib/db";
import {
  mergeRawEntries,
  sortMergedEntries,
  type MergedSearchEntry,
  type RawSearchEntry,
} from "@/lib/rating-lists/search-merge";
import { expandGermanNameVariants } from "@/lib/rating-lists/name-normalize";
import { zpsFromClubKey } from "./club-key";

/**
 * Loads a club's member roster as merged rows — one per human, each carrying
 * both DWZ and FIDE (Standard/Rapid/Blitz) ratings — by reusing the same
 * `mergeRawEntries` the search endpoint uses.
 *
 * Membership is reconstructed from two angles so a member shows up with all
 * their ratings even though the materialized `Club` only stores the key:
 *   1. DSB rows whose `nationalId` carries this club's vkz prefix.
 *   2. Rows whose free-text `club` matches the club name (covers FIDE-only
 *      members and the ASCII vs umlaut spelling split).
 *   3. The FIDE rows belonging to any member found in (1)/(2), pulled by
 *      `fideId` so a DSB member's Elo attaches even when their FIDE row lists
 *      a different / empty club string.
 */

/** Hard cap on raw rows fetched for one club — far above any real club roster,
 *  guards a pathological club-name match from loading the whole table. */
const MAX_RAW_ROWS = 4000;

const RAW_SELECT = {
  id: true,
  name: true,
  title: true,
  rating: true,
  fideId: true,
  nationalId: true,
  pkz: true,
  birthDate: true,
  federation: true,
  sex: true,
  club: true,
  kFactor: true,
  dwzIndex: true,
  membershipActive: true,
  ratingList: { select: { type: true, validityPeriod: true } },
} as const;

export async function loadClubRoster(club: {
  clubKey: string;
  name: string;
}): Promise<MergedSearchEntry[]> {
  const vkz = zpsFromClubKey(club.clubKey);
  const nameVariants = expandGermanNameVariants(club.name);

  const or: Record<string, unknown>[] = [];
  if (vkz) {
    or.push({ pkz: { not: null }, nationalId: { startsWith: `${vkz}-` } });
  }
  for (const variant of nameVariants) {
    or.push({ club: { equals: variant, mode: "insensitive" as const } });
  }

  const primary = (await db.ratingListEntry.findMany({
    where: { ratingList: { playerCount: { gt: 0 } }, OR: or },
    select: RAW_SELECT,
    take: MAX_RAW_ROWS,
  })) as RawSearchEntry[];

  // Pull FIDE rows for any member identified above (their Elo may sit on a row
  // whose club string didn't match the club name).
  const fideIds = Array.from(
    new Set(primary.map((e) => e.fideId).filter((id): id is string => !!id)),
  );
  let extra: RawSearchEntry[] = [];
  if (fideIds.length > 0) {
    extra = (await db.ratingListEntry.findMany({
      where: {
        fideId: { in: fideIds },
        ratingList: { playerCount: { gt: 0 } },
      },
      select: RAW_SELECT,
      take: MAX_RAW_ROWS,
    })) as RawSearchEntry[];
  }

  const byId = new Map<string, RawSearchEntry>();
  for (const e of [...primary, ...extra]) byId.set(e.id, e);

  return sortMergedEntries(mergeRawEntries(Array.from(byId.values())));
}
