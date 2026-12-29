import type { SortingDisplay } from "@/generated/prisma/client";
import { getPlayerRating } from "@/lib/pairing/converter";
import { playerMatchesCategory, type CategoryKind } from "./predicate";

export interface FilterableCategory {
  id: string;
  type: CategoryKind;
  name: string;
  maxValue: number;
  /** Optional inclusive lower bound for RATING / GRADE ranges (null = open-ended). */
  minValue?: number | null;
  /** Optional gender modifier ("F"/"M" or null). See CategoryDef. */
  genderFilter?: "F" | "M" | null;
}

export interface FilterablePlayer {
  id: string;
  group: string | null;
  birthDate: string | null;
  /** DSB/FIDE federation code (e.g. "GER"). Required for DWZ/Elo evaluation;
   *  null/"" counts as missing for the missing-data filters. */
  federation?: string | null;
  ratingNational: number;
  ratingInternational: number;
  /** DSB/FIDE sex code; null when unknown. Required when any category has
   *  a non-null genderFilter. Callers selecting players for category
   *  filtering must include `sex` in their Prisma select. */
  sex?: string | null;
  /** School grade (Player.klassenstufe). Required when any category is of
   *  type GRADE; callers must include `klassenstufe` in their select. */
  klassenstufe?: string | null;
}

export interface FilterOptions {
  categories: FilterableCategory[];
  groups: string[];
}

const CAT_PREFIX = "cat:";
const GRP_PREFIX = "grp:";
const MISSING_PREFIX = "missing:";

/** A player can't be evaluated for a national rating (DWZ) without both a
 *  birth year (Jahrgang) and a federation. Empty-string federation counts as
 *  missing. */
export function isMissingDwzData(player: FilterablePlayer): boolean {
  return !player.birthDate || !player.federation;
}

/** Elo evaluation additionally needs a non-zero international rating on top of
 *  the DWZ prerequisites (birth year + federation). */
export function isMissingEloData(player: FilterablePlayer): boolean {
  return isMissingDwzData(player) || !player.ratingInternational;
}

export function buildFilterOptions(
  categories: FilterableCategory[],
  ageGroups: string[],
  players: FilterablePlayer[],
): FilterOptions {
  const categoryNames = new Set(categories.map((c) => c.name));

  const merged: string[] = [];
  const seen = new Set<string>();
  for (const g of ageGroups) {
    if (categoryNames.has(g) || seen.has(g)) continue;
    seen.add(g);
    merged.push(g);
  }
  for (const player of players) {
    const g = player.group;
    if (!g || categoryNames.has(g) || seen.has(g)) continue;
    seen.add(g);
    merged.push(g);
  }

  return { categories, groups: merged };
}

export function selectPlayersForFilter<T extends FilterablePlayer>(
  players: T[],
  filterValue: string,
  categories: FilterableCategory[],
  sortingDisplay: SortingDisplay,
): T[] {
  if (filterValue === "all") return players;

  if (filterValue.startsWith(CAT_PREFIX)) {
    const id = filterValue.slice(CAT_PREFIX.length);
    const category = categories.find((c) => c.id === id);
    if (!category) return players;
    return players.filter((p) =>
      playerMatchesCategory(
        {
          birthDate: p.birthDate ? new Date(p.birthDate) : null,
          rating: getPlayerRating(p.ratingNational, p.ratingInternational, sortingDisplay),
          sex: p.sex ?? null,
          klassenstufe: p.klassenstufe ?? null,
        },
        category,
      ),
    );
  }

  if (filterValue.startsWith(GRP_PREFIX)) {
    const value = filterValue.slice(GRP_PREFIX.length);
    return players.filter((p) => p.group === value);
  }

  if (filterValue.startsWith(MISSING_PREFIX)) {
    const kind = filterValue.slice(MISSING_PREFIX.length);
    if (kind === "dwz") return players.filter(isMissingDwzData);
    if (kind === "elo") return players.filter(isMissingEloData);
    return players;
  }

  return players;
}
