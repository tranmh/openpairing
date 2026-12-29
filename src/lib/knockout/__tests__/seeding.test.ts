import { describe, it, expect } from "vitest";
import { seedByRating, seedRandomly, seedManually, seedPlayers } from "../seeding";
import type { KoStandalonePlayer } from "../types";

function makePlayers(ratings: number[]): KoStandalonePlayer[] {
  return ratings.map((r, i) => ({
    playerId: `p${i + 1}`,
    rating: r,
    seed: i + 1,
  }));
}

describe("seedByRating", () => {
  it("sorts players by rating descending", () => {
    const players = makePlayers([1500, 2000, 1800, 1200]);
    const seeded = seedByRating(players);
    expect(seeded.map((p) => p.rating)).toEqual([2000, 1800, 1500, 1200]);
  });

  it("preserves order for equal ratings (stable sort)", () => {
    const players = makePlayers([1500, 1500, 1500]);
    const seeded = seedByRating(players);
    expect(seeded.map((p) => p.playerId)).toEqual(["p1", "p2", "p3"]);
  });

  it("does not mutate original array", () => {
    const players = makePlayers([1500, 2000]);
    seedByRating(players);
    expect(players[0].rating).toBe(1500);
  });
});

describe("seedRandomly", () => {
  it("returns all players", () => {
    const players = makePlayers([1500, 2000, 1800]);
    const seeded = seedRandomly(players);
    expect(seeded).toHaveLength(3);
    const ids = seeded.map((p) => p.playerId).sort();
    expect(ids).toEqual(["p1", "p2", "p3"]);
  });

  it("does not mutate original array", () => {
    const players = makePlayers([1500, 2000]);
    const original = [...players];
    seedRandomly(players);
    expect(players).toEqual(original);
  });

  it("produces different orderings (probabilistic)", () => {
    const players = makePlayers([1, 2, 3, 4, 5, 6, 7, 8]);
    const results = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const seeded = seedRandomly(players);
      results.add(seeded.map((p) => p.playerId).join(","));
    }
    // Very unlikely to get the same ordering 20 times
    expect(results.size).toBeGreaterThan(1);
  });
});

describe("seedManually", () => {
  it("returns players in their original order", () => {
    const players = makePlayers([1200, 2000, 1500]);
    const seeded = seedManually(players);
    expect(seeded.map((p) => p.playerId)).toEqual(["p1", "p2", "p3"]);
    expect(seeded.map((p) => p.rating)).toEqual([1200, 2000, 1500]);
  });

  it("returns a copy", () => {
    const players = makePlayers([1500]);
    const seeded = seedManually(players);
    expect(seeded).not.toBe(players);
  });
});

describe("seedPlayers", () => {
  it("dispatches to BY_RATING", () => {
    const players = makePlayers([1500, 2000, 1800]);
    const seeded = seedPlayers(players, "BY_RATING");
    expect(seeded[0].rating).toBe(2000);
  });

  it("dispatches to RANDOM", () => {
    const players = makePlayers([1500, 2000, 1800]);
    const seeded = seedPlayers(players, "RANDOM");
    expect(seeded).toHaveLength(3);
  });

  it("dispatches to MANUAL", () => {
    const players = makePlayers([1200, 2000, 1500]);
    const seeded = seedPlayers(players, "MANUAL");
    expect(seeded.map((p) => p.rating)).toEqual([1200, 2000, 1500]);
  });
});
