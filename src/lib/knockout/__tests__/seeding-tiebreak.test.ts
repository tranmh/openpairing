import { describe, it, expect } from "vitest";
import { seedByRating, toKoSeedingPlayers } from "../seeding";
import { seedTeams } from "../team-knockout";

/**
 * R5: KNOCKOUT BY_RATING breaks exact rating ties (incl. many unrated players
 * at 0) with the starting-order key — FIDE title, then name — instead of the
 * registration order. KNOCKOUT_TEAM BY_RATING breaks average ties by team name
 * like `sortTeams(..., "rating_avg")`.
 */
describe("seedByRating — tie-break", () => {
  // The tie-break is the starting-order key (N1): build the input the way the
  // generator does, via toKoSeedingPlayers.
  const policy = { unratedHandling: "SORT_TO_END" as const, unratedDefaultRating: null };
  const p = (id: string, nat: number, name: string, title: string | null = null) => ({
    id,
    name,
    title,
    ratingNational: nat,
    ratingInternational: 0,
  });
  const seed = (players: ReturnType<typeof p>[]) =>
    seedByRating(toKoSeedingPlayers(players, "NATIONAL_RATING", policy)).map((x) => x.playerId);

  it("equal rating: FIDE title before untitled, regardless of input order", () => {
    expect(seed([p("a", 2200, "Adler"), p("z", 2200, "Zimmer", "FM")])).toEqual(["z", "a"]);
  });

  it("equal rating and title: name ascending, not registration order", () => {
    expect(seed([p("z", 0, "Zorn"), p("m", 0, "Meyer"), p("a", 0, "Abel")])).toEqual(["a", "m", "z"]);
  });

  it("rating still dominates", () => {
    expect(seed([p("gm", 2300, "A", "GM"), p("x", 2400, "Z")])).toEqual(["x", "gm"]);
  });

  it("entries without a key keep their input order (stable)", () => {
    const seeded = seedByRating([
      { playerId: "a", rating: 1500, seed: 1 },
      { playerId: "b", rating: 1500, seed: 2 },
    ]);
    expect(seeded.map((x) => x.playerId)).toEqual(["a", "b"]);
  });
});

describe("seedTeams BY_RATING — tie-break like sortTeams rating_avg", () => {
  it("equal average: team name ascending", () => {
    const seeded = seedTeams(
      [
        { teamId: "t1", avgRating: 1800, seed: 1, name: "Zeta" },
        { teamId: "t2", avgRating: 1800, seed: 2, name: "Alpha" },
        { teamId: "t3", avgRating: 1900, seed: 3, name: "Omega" },
      ],
      "BY_RATING",
    );
    expect(seeded.map((t) => t.teamId)).toEqual(["t3", "t2", "t1"]);
  });
});
