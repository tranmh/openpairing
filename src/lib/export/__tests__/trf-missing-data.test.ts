// src/lib/export/__tests__/trf-missing-data.test.ts
import { describe, it, expect } from "vitest";
import { findTrfMissingData } from "../trf-missing-data";
import type { TrfPlayer, TrfRound } from "../trf-export";

/**
 * Pre-export check for the TRF16 download: FIDE only rates a file whose
 * players carry a birth date, a FIDE ID and a three-letter federation code,
 * so the arbiter is warned about every exported player missing one of them.
 * "Exported" means exactly the set `buildTrfExport` writes (active players
 * plus withdrawn players who were paired), so the warning never names a
 * player who is not in the file.
 */

function player(overrides: Partial<TrfPlayer> & { id: string; startingRank: number }): TrfPlayer {
  return {
    name: `Player ${overrides.startingRank}`,
    title: null,
    ratingInternational: 2000,
    fideId: "1503014",
    birthDate: new Date("1990-11-30"),
    federation: "GER",
    sex: "m",
    ...overrides,
  };
}

const NO_ROUNDS: TrfRound[] = [];
const FIDE = { fideRated: true };

describe("findTrfMissingData", () => {
  it("reports nothing when every player is complete", () => {
    const report = findTrfMissingData(
      [player({ id: "a", startingRank: 1 }), player({ id: "b", startingRank: 2 })],
      NO_ROUNDS,
      FIDE,
    );
    expect(report.players).toEqual([]);
    expect(report.playerCount).toBe(2);
    expect(report.counts).toEqual({ name: 0, birthDate: 0, fideId: 0, federation: 0 });
  });

  it("names each missing field per player, in a fixed order", () => {
    const report = findTrfMissingData(
      [
        player({ id: "a", startingRank: 1, birthDate: null }),
        player({ id: "b", startingRank: 2, fideId: null }),
        player({ id: "c", startingRank: 3, federation: null }),
        player({ id: "d", startingRank: 4, birthDate: null, fideId: null, federation: null }),
        player({ id: "e", startingRank: 5 }),
      ],
      NO_ROUNDS,
      FIDE,
    );
    expect(report.players).toEqual([
      { id: "a", name: "Player 1", startingRank: 1, missing: ["birthDate"] },
      { id: "b", name: "Player 2", startingRank: 2, missing: ["fideId"] },
      { id: "c", name: "Player 3", startingRank: 3, missing: ["federation"] },
      {
        id: "d",
        name: "Player 4",
        startingRank: 4,
        missing: ["birthDate", "fideId", "federation"],
      },
    ]);
    expect(report.counts).toEqual({ name: 0, birthDate: 2, fideId: 2, federation: 2 });
    expect(report.playerCount).toBe(5);
  });

  it("treats a blank, zero or non-numeric FIDE ID as missing", () => {
    const report = findTrfMissingData(
      [
        player({ id: "a", startingRank: 1, fideId: "   " }),
        player({ id: "b", startingRank: 2, fideId: "0" }),
        player({ id: "c", startingRank: 3, fideId: "n/a" }),
        player({ id: "d", startingRank: 4, fideId: " 24600491 " }),
      ],
      NO_ROUNDS,
      FIDE,
    );
    expect(report.players.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("treats a federation the TRF writer would drop as missing (same rule as the file)", () => {
    const report = findTrfMissingData(
      [
        player({ id: "a", startingRank: 1, federation: "" }),
        player({ id: "b", startingRank: 2, federation: "Germany" }),
        player({ id: "c", startingRank: 3, federation: "C" }),
        // Lower case is upper-cased by the writer, so it is fine.
        player({ id: "d", startingRank: 4, federation: "ger" }),
      ],
      NO_ROUNDS,
      FIDE,
    );
    expect(report.players.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("only checks players that end up in the file", () => {
    const rounds: TrfRound[] = [
      {
        roundNumber: 1,
        pairings: [{ whitePlayerId: "a", blackPlayerId: "paired-out", result: "WHITE_WIN" }],
      },
    ];
    const report = findTrfMissingData(
      [
        player({ id: "a", startingRank: 1 }),
        // Withdrawn after playing: stays in the file, so it is checked.
        player({ id: "paired-out", startingRank: 2, active: false, birthDate: null }),
        // Withdrawn before ever being paired: dropped from the file, ignored.
        player({ id: "never-paired", startingRank: 3, active: false, fideId: null }),
      ],
      rounds,
      FIDE,
    );
    expect(report.players.map((p) => p.id)).toEqual(["paired-out"]);
    expect(report.playerCount).toBe(2);
  });

  it("lists players by starting rank", () => {
    const report = findTrfMissingData(
      [
        player({ id: "late", startingRank: 9, birthDate: null }),
        player({ id: "early", startingRank: 2, birthDate: null }),
      ],
      NO_ROUNDS,
      FIDE,
    );
    expect(report.players.map((p) => p.id)).toEqual(["early", "late"]);
  });

  // Altbach FINDING-40: a tournament not rated by FIDE was warned about FIDE
  // data before every TRF download (a school tournament: 15 of 15 players).
  it("a tournament not rated by FIDE lists nobody", () => {
    const report = findTrfMissingData(
      [player({ id: "a", startingRank: 1, birthDate: null, fideId: null, federation: null })],
      NO_ROUNDS,
      { fideRated: false },
    );
    expect(report).toEqual({
      fideRated: false,
      playerCount: 1,
      counts: { name: 0, birthDate: 0, fideId: 0, federation: 0 },
      players: [],
    });
  });
});
