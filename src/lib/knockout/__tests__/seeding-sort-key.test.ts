import { describe, it, expect } from "vitest";
import { seedByRating, toKoSeedingPlayers } from "../seeding";
import { compareSortKeys, getSortKey } from "@/lib/player-sorting";
import { SORTING_DISPLAY_VALUES } from "@/lib/validations/tournament";

/**
 * N1: the KNOCKOUT BY_RATING tie-break is the starting-order key itself
 * (`getSortKey`), so tied players are seeded exactly in the order
 * "Startrangnummern neu sortieren" would produce for that sortingDisplay —
 * including the secondary rating of the THEN modes.
 */
type P = {
  id: string;
  name: string;
  title: string | null;
  ratingNational: number;
  ratingInternational: number;
};

const NO_POLICY = { unratedHandling: "SORT_TO_END" as const, unratedDefaultRating: null };

describe("toKoSeedingPlayers + seedByRating", () => {
  it("NAT_THEN_INT_RATING: equal DWZ → the higher Elo seeds first (secondary rating), not the name", () => {
    const players: P[] = [
      { id: "adam", name: "Adam", title: null, ratingNational: 1800, ratingInternational: 0 },
      { id: "zeller", name: "Zeller", title: null, ratingNational: 1800, ratingInternational: 2000 },
    ];
    const seeded = seedByRating(toKoSeedingPlayers(players, "NAT_THEN_INT_RATING", NO_POLICY));
    expect(seeded.map((p) => p.playerId)).toEqual(["zeller", "adam"]);
  });

  // Deterministic pseudo-random field with many ties in every rating column.
  function field(seed: number): P[] {
    let s = seed;
    const rnd = () => {
      s = (s * 1103515245 + 12345) % 2147483648;
      return s / 2147483648;
    };
    const titles = [null, null, null, "GM", "IM", "FM", "WGM", "CM"];
    const ratings = [0, 1500, 1800, 2000];
    return Array.from({ length: 24 }, (_, i) => ({
      id: `p${i}`,
      name: `N${Math.floor(rnd() * 6)}`,
      title: titles[Math.floor(rnd() * titles.length)],
      ratingNational: ratings[Math.floor(rnd() * ratings.length)],
      ratingInternational: ratings[Math.floor(rnd() * ratings.length)],
    }));
  }

  for (const sortingDisplay of SORTING_DISPLAY_VALUES) {
    it(`${sortingDisplay}: BY_RATING seeding order equals the getSortKey order`, () => {
      const key = getSortKey(sortingDisplay);
      for (const seed of [1, 7, 42, 99]) {
        const players = field(seed);
        const expected = [...players]
          .sort((a, b) => compareSortKeys(key(a), key(b)))
          .map((p) => p.id);
        const seeded = seedByRating(toKoSeedingPlayers(players, sortingDisplay, NO_POLICY)).map(
          (p) => p.playerId,
        );
        // Players with identical full keys (same name/title/ratings) may keep
        // either order — compare by key, not by id.
        const keyOf = new Map(players.map((p) => [p.id, JSON.stringify(key(p))]));
        expect(seeded.map((id) => keyOf.get(id))).toEqual(expected.map((id) => keyOf.get(id)));
      }
    });
  }
});
