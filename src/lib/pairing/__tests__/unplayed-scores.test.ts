import { describe, it, expect } from "vitest";
import { parse } from "@echecs/trf";
import { roundsToPastGames } from "../converter";
import { pairingInputToTrf } from "../trf-writer";
import type { PairingInput } from "../types";

// DOUBLE_FORFEIT and NOT_PLAYED are not zero-sum: BOTH players score 0.
// PastGame.result alone (white's perspective) cannot express that — the
// engine TRF must not credit black with 1 - 0 = 1 phantom point.

describe("roundsToPastGames — non-zero-sum results", () => {
  const round = (result: string) => [
    {
      pairings: [
        {
          whitePlayerId: "w",
          blackPlayerId: "b",
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          result: result as any,
        },
      ],
    },
  ];

  it("DOUBLE_FORFEIT scores 0 for white AND 0 for black", () => {
    const [games] = roundsToPastGames(round("DOUBLE_FORFEIT"));
    expect(games[0].result).toBe(0);
    expect(games[0].blackScore).toBe(0);
  });

  it("NOT_PLAYED scores 0 for white AND 0 for black", () => {
    const [games] = roundsToPastGames(round("NOT_PLAYED"));
    expect(games[0].result).toBe(0);
    expect(games[0].blackScore).toBe(0);
  });

  it("BLACK_WIN still scores 1 for black", () => {
    const [games] = roundsToPastGames(round("BLACK_WIN"));
    expect(games[0].result).toBe(0);
    expect(games[0].blackScore).toBe(1);
  });

  it("DRAW scores 0.5 for black", () => {
    const [games] = roundsToPastGames(round("DRAW"));
    expect(games[0].blackScore).toBe(0.5);
  });

  it("WHITE_WIN scores 0 for black", () => {
    const [games] = roundsToPastGames(round("WHITE_WIN"));
    expect(games[0].blackScore).toBe(0);
  });
});

describe("pairingInputToTrf — double forfeit scoring", () => {
  it("gives the black player of a double forfeit 0 points, not 1", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        [
          { white: "p1", black: "p2", result: 0, blackScore: 0 },
          { white: "p3", black: "p4", result: 1, blackScore: 0 },
        ],
      ],
      controls: { totalRounds: 5 },
    };

    const trf = pairingInputToTrf(input, 2);
    const parsed = parse(trf)!;

    const points = new Map(parsed.players.map((p) => [p.pairingNumber, p.points]));
    expect(points.get(1)).toBe(0); // white of the double forfeit
    expect(points.get(2)).toBe(0); // black of the double forfeit — was 1 before the fix
    expect(points.get(3)).toBe(1);
    expect(points.get(4)).toBe(0);

    const p2 = parsed.players.find((p) => p.pairingNumber === 2)!;
    expect(p2.results[0].result).toBe("0");
  });

  it("keeps zero-sum behaviour when blackScore is absent (legacy input)", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
      ],
      gameHistory: [[{ white: "p1", black: "p2", result: 0 }]],
    };

    const trf = pairingInputToTrf(input, 2);
    const parsed = parse(trf)!;
    const p2 = parsed.players.find((p) => p.pairingNumber === 2)!;
    expect(p2.points).toBe(1);
  });
});
