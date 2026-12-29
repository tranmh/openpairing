import type { SortingDisplay } from "@/generated/prisma/enums";
import { getPlayerRating } from "@/lib/pairing/converter";
import { applyUnratedPolicy, type UnratedPolicy } from "@/lib/pairing/unrated";
import { compareSortKeys, getSortKey } from "@/lib/player-sorting";
import { shuffled } from "@/lib/shuffle";
import type { KoStandalonePlayer } from "./types";

/**
 * Build the BY_RATING seeding input for an individual KO field: the seeding
 * rating (`getPlayerRating` for the tournament's sortingDisplay, then the
 * unrated policy) plus the full starting-order key (`getSortKey`), which is
 * the ONE tie-break — so tied players are seeded exactly as the players-page
 * resort ("Startrangnummern neu sortieren") orders them: rating → FIDE title
 * → (secondary rating of the THEN modes) → name.
 *
 * The seeding rating equals the key's primary rating for every sortingDisplay;
 * the two only differ under `unratedHandling = BLANKET_DEFAULT`, where an
 * unrated player seeds at the default rating while the key still sorts him
 * at 0 (the key then only orders players whose seeding ratings tie).
 */
export function toKoSeedingPlayers(
  players: Array<{
    id: string;
    name: string;
    title?: string | null;
    ratingNational: number;
    ratingInternational: number;
  }>,
  sortingDisplay: string,
  policy: UnratedPolicy,
): KoStandalonePlayer[] {
  const key = getSortKey(sortingDisplay);
  return players.map((p, i) => ({
    playerId: p.id,
    rating: applyUnratedPolicy(
      getPlayerRating(p.ratingNational, p.ratingInternational, sortingDisplay as SortingDisplay),
      policy,
    ),
    seed: i + 1,
    sortKey: key(p),
  }));
}

/**
 * Tie-break for equal seeding ratings: the starting-order key. Entries
 * without a key compare equal, so the stable sort keeps their input order.
 */
export function playerRatingTieBreak(
  a: KoStandalonePlayer,
  b: KoStandalonePlayer,
): number {
  if (!a.sortKey || !b.sortKey) return 0;
  return compareSortKeys(a.sortKey, b.sortKey);
}

/**
 * Seed players by rating (highest rating = seed 1). Exact ties (incl. many
 * unrated players at 0) are broken by `tieBreak` — by default the
 * starting-order key — not by registration order. Stable beyond that.
 */
export function seedByRating(
  players: KoStandalonePlayer[],
  tieBreak: (a: KoStandalonePlayer, b: KoStandalonePlayer) => number = playerRatingTieBreak,
): KoStandalonePlayer[] {
  return [...players].sort((a, b) => b.rating - a.rating || tieBreak(a, b));
}

/**
 * Seed players randomly using Fisher-Yates shuffle.
 */
export function seedRandomly(players: KoStandalonePlayer[]): KoStandalonePlayer[] {
  return shuffled(players);
}

/**
 * Manual seeding — returns players in their provided order.
 * The caller is responsible for pre-ordering.
 */
export function seedManually(players: KoStandalonePlayer[]): KoStandalonePlayer[] {
  return [...players];
}

/**
 * Seed players using the specified method.
 * Returns a new array ordered by seed (index 0 = top seed).
 */
export function seedPlayers(
  players: KoStandalonePlayer[],
  method: "BY_RATING" | "RANDOM" | "MANUAL"
): KoStandalonePlayer[] {
  switch (method) {
    case "BY_RATING":
      return seedByRating(players);
    case "RANDOM":
      return seedRandomly(players);
    case "MANUAL":
      return seedManually(players);
  }
}
