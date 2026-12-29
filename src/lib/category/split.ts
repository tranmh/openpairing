import type { SortingDisplay } from "@/generated/prisma/client";
import { getPlayerRating } from "@/lib/pairing/converter";
import { playerMatchesCategory, type CategoryKind } from "./predicate";

/** The category columns the split reads (a `CategoryConfig` row). */
export interface SplitCategory {
  type: CategoryKind;
  name: string;
  maxValue: number;
  minValue: number | null;
  genderFilter: string | null;
}

/** The player columns the split reads. */
export interface SplitPlayer {
  birthDate: Date | null;
  ratingNational: number;
  ratingInternational: number;
  sex: string | null;
  klassenstufe: string | null;
}

/** The group of players no category takes. */
export const SPLIT_OTHER_GROUP = "Other";

/**
 * Split a field by its categories (`POST …/split {splitBy:"category"}`):
 * every player goes to the first category, in the given order, that the
 * standings filter would put them in (`playerMatchesCategory`: AGE, AGE_MIN,
 * RATING, GRADE and the gender modifier alike); a player no category takes
 * goes to "Other". Empty groups are left out. Insertion order: the
 * categories' order, then "Other".
 */
export function splitPlayersByCategory<P extends SplitPlayer>(
  players: readonly P[],
  categories: readonly SplitCategory[],
  sortingDisplay: SortingDisplay,
): Map<string, P[]> {
  const groups = new Map<string, P[]>(categories.map((c) => [c.name, []]));
  const other: P[] = [];
  for (const player of players) {
    const category = categories.find((c) => playerInSplitCategory(player, c, sortingDisplay));
    if (category) groups.get(category.name)!.push(player);
    else other.push(player);
  }
  if (other.length > 0) groups.set(SPLIT_OTHER_GROUP, [...(groups.get(SPLIT_OTHER_GROUP) ?? []), ...other]);
  for (const [key, members] of groups) if (members.length === 0) groups.delete(key);
  return groups;
}

/** Does the standings filter put this player in this category (the split's one test). */
function playerInSplitCategory(player: SplitPlayer, c: SplitCategory, sortingDisplay: SortingDisplay): boolean {
  return playerMatchesCategory(
    {
      birthDate: player.birthDate,
      rating: getPlayerRating(player.ratingNational, player.ratingInternational, sortingDisplay),
      sex: player.sex,
      klassenstufe: player.klassenstufe,
    },
    {
      type: c.type,
      maxValue: c.maxValue,
      minValue: c.minValue,
      genderFilter: c.genderFilter === "F" || c.genderFilter === "M" ? c.genderFilter : null,
    },
  );
}

/**
 * The categories one part of a split keeps (`POST …/split`, D6.3): every
 * category of the original — with its category prizes — that takes at least
 * one player of the part, in the original's order. Left out:
 * - a category nobody in the part belongs to: its standings would be empty
 *   and each of its prizes printed "not awarded";
 * - with `splitBy: "category"`, the category the part was made of
 *   (`partCategory`): every player of the part is in it, so its standings
 *   and prizes would only repeat the part's own ranking and place prizes.
 * The prize amounts are copied as they are, like the place prizes: each
 * part is a copy of the settings the arbiter then adjusts.
 */
export function categoriesForSplitPart<C extends SplitCategory>(
  partPlayers: readonly SplitPlayer[],
  categories: readonly C[],
  sortingDisplay: SortingDisplay,
  partCategory: string | null = null,
): C[] {
  return categories.filter(
    (c) =>
      c.name !== partCategory && partPlayers.some((player) => playerInSplitCategory(player, c, sortingDisplay)),
  );
}
