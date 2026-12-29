import { describe, it, expect } from "vitest";
import { calculateWamGroupStandings } from "../standings";
import type { GameResult } from "@/generated/prisma/client";

describe("WAM standings with withdrawn players", () => {
  const baseRounds = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p2" as string | null, result: "WHITE_WIN" as GameResult },
        { whitePlayerId: "p3", blackPlayerId: "p4" as string | null, result: "DRAW" as GameResult },
      ],
    },
  ];

  it("includes withdrawn player in standings", () => {
    const result = calculateWamGroupStandings({
      players: [
        { id: "p1", name: "A", rating: 2000, startingRank: 1, withdrawn: true },
        { id: "p2", name: "B", rating: 1900, startingRank: 2 },
        { id: "p3", name: "C", rating: 1800, startingRank: 3 },
        { id: "p4", name: "D", rating: 1700, startingRank: 4 },
      ],
      rounds: baseRounds,
      tiebreakTypes: ["POINTS"],
      pointsForBye: 1,
    });

    // All 4 players should be in standings
    expect(result.rows).toHaveLength(4);

    // p1 (withdrawn) should have score 1 (won round 1)
    const p1 = result.rows.find((r) => r.playerId === "p1");
    expect(p1).toBeDefined();
    expect(p1!.score).toBe(1);
    expect(p1!.withdrawn).toBe(true);
  });

  it("marks withdrawn flag on standings row", () => {
    const result = calculateWamGroupStandings({
      players: [
        { id: "p1", name: "A", rating: 2000, startingRank: 1, withdrawn: true },
        { id: "p2", name: "B", rating: 1900, startingRank: 2 },
      ],
      rounds: [
        {
          roundNumber: 1,
          pairings: [
            { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" as GameResult },
          ],
        },
      ],
      tiebreakTypes: [],
      pointsForBye: 1,
    });

    const p1 = result.rows.find((r) => r.playerId === "p1");
    const p2 = result.rows.find((r) => r.playerId === "p2");
    expect(p1!.withdrawn).toBe(true);
    expect(p2!.withdrawn).toBeUndefined();
  });

  it("non-withdrawn players do not have withdrawn flag", () => {
    const result = calculateWamGroupStandings({
      players: [
        { id: "p1", name: "A", rating: 2000, startingRank: 1 },
        { id: "p2", name: "B", rating: 1900, startingRank: 2 },
      ],
      rounds: [
        {
          roundNumber: 1,
          pairings: [
            { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" as GameResult },
          ],
        },
      ],
      tiebreakTypes: [],
      pointsForBye: 1,
    });

    for (const row of result.rows) {
      expect(row.withdrawn).toBeUndefined();
    }
  });

  it("Buchholz tiebreak uses withdrawn player's score", () => {
    const result = calculateWamGroupStandings({
      players: [
        { id: "p1", name: "A", rating: 2000, startingRank: 1, withdrawn: true },
        { id: "p2", name: "B", rating: 1900, startingRank: 2 },
        { id: "p3", name: "C", rating: 1800, startingRank: 3 },
        { id: "p4", name: "D", rating: 1700, startingRank: 4 },
      ],
      rounds: [
        {
          roundNumber: 1,
          pairings: [
            { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" as GameResult },
            { whitePlayerId: "p3", blackPlayerId: "p4", result: "WHITE_WIN" as GameResult },
          ],
        },
        {
          roundNumber: 2,
          pairings: [
            // p1 withdrawn, p2 vs p3
            { whitePlayerId: "p2", blackPlayerId: "p3", result: "DRAW" as GameResult },
            { whitePlayerId: "p4", blackPlayerId: null, result: "BYE" as GameResult },
          ],
        },
      ],
      tiebreakTypes: ["POINTS", "SONNEBORN_BERGER"],
      pointsForBye: 1,
    });

    // p1 should still be ranked with score 1 from round 1
    const p1 = result.rows.find((r) => r.playerId === "p1");
    expect(p1!.score).toBe(1);
    // All 4 players should be present
    expect(result.rows).toHaveLength(4);
  });

  // A withdrawn player keeps what was scored before the withdrawal; a group
  // schedule's bye / forfeit after their last game credits nothing
  // (src/lib/tiebreak/withdrawal.ts).
  it("withdrawn player does NOT accrue BYE points awarded after withdrawal", () => {
    const result = calculateWamGroupStandings({
      players: [
        { id: "p1", name: "A", rating: 2000, startingRank: 1, withdrawn: true },
        { id: "p2", name: "B", rating: 1900, startingRank: 2 },
        { id: "p3", name: "C", rating: 1800, startingRank: 3 },
      ],
      rounds: [
        {
          roundNumber: 1,
          // p1 wins a real game before withdrawing — keep these points
          pairings: [
            { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" as GameResult },
            { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" as GameResult },
          ],
        },
        {
          roundNumber: 2,
          // p1 is now withdrawn; the pairing-engine assigns them a BYE.
          // That BYE point must NOT be credited.
          pairings: [
            { whitePlayerId: "p2", blackPlayerId: "p3", result: "DRAW" as GameResult },
            { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" as GameResult },
          ],
        },
      ],
      tiebreakTypes: ["POINTS"],
      pointsForBye: 1,
    });

    // p1: 1 (real win, R1) + 0 (BYE suppressed because withdrawn) = 1
    const p1 = result.rows.find((r) => r.playerId === "p1");
    expect(p1!.score).toBe(1);

    // Active players unaffected
    const p3 = result.rows.find((r) => r.playerId === "p3");
    // p3: 1 (BYE in R1, active) + 0.5 (draw in R2) = 1.5
    expect(p3!.score).toBe(1.5);
  });

  it("withdrawn player does NOT accrue HALF_POINT_BYE or ZERO_POINT_BYE points", () => {
    const result = calculateWamGroupStandings({
      players: [
        { id: "p1", name: "A", rating: 2000, startingRank: 1, withdrawn: true },
        { id: "p2", name: "B", rating: 1900, startingRank: 2, withdrawn: true },
        { id: "p3", name: "C", rating: 1800, startingRank: 3 },
      ],
      rounds: [
        {
          roundNumber: 1,
          pairings: [
            { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" as GameResult },
            { whitePlayerId: "p1", blackPlayerId: null, result: "HALF_POINT_BYE" as GameResult },
            { whitePlayerId: "p2", blackPlayerId: null, result: "ZERO_POINT_BYE" as GameResult },
          ],
        },
      ],
      tiebreakTypes: ["POINTS"],
      pointsForBye: 1,
    });

    // Withdrawn p1 should get 0 (HALF_POINT_BYE suppressed)
    const p1 = result.rows.find((r) => r.playerId === "p1");
    expect(p1!.score).toBe(0);

    // Withdrawn p2 already 0 from zero-point bye — still 0
    const p2 = result.rows.find((r) => r.playerId === "p2");
    expect(p2!.score).toBe(0);

    // Active p3 gets full bye point
    const p3 = result.rows.find((r) => r.playerId === "p3");
    expect(p3!.score).toBe(1);
  });

  it("a forfeit win marks the withdrawn player as present: it counts, a later scheduled bye does not (FINDING-22)", () => {
    // p1 was at the board in round 1 (the opponent did not show: forfeit win),
    // then withdrew; the group schedule still gives p1 the bye of round 2.
    const result = calculateWamGroupStandings({
      players: [
        { id: "p1", name: "A", rating: 2000, startingRank: 1, withdrawn: true },
        { id: "p2", name: "B", rating: 1900, startingRank: 2 },
      ],
      rounds: [
        {
          roundNumber: 1,
          pairings: [
            { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN_FORFEIT" as GameResult },
          ],
        },
        {
          roundNumber: 2,
          pairings: [{ whitePlayerId: "p1", blackPlayerId: null, result: "BYE" as GameResult }],
        },
      ],
      tiebreakTypes: ["POINTS"],
      pointsForBye: 1,
    });

    const p1 = result.rows.find((r) => r.playerId === "p1");
    expect(p1!.score).toBe(1);
    const p2 = result.rows.find((r) => r.playerId === "p2");
    expect(p2!.score).toBe(0);
  });

  it("real game-result points are preserved for withdrawn players (no regression)", () => {
    // p1 plays real games R1+R2 (won and drew), then withdraws before R3.
    // Their actual chess points must be preserved.
    const result = calculateWamGroupStandings({
      players: [
        { id: "p1", name: "A", rating: 2000, startingRank: 1, withdrawn: true },
        { id: "p2", name: "B", rating: 1900, startingRank: 2 },
        { id: "p3", name: "C", rating: 1800, startingRank: 3 },
      ],
      rounds: [
        {
          roundNumber: 1,
          pairings: [
            { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" as GameResult },
            { whitePlayerId: "p3", blackPlayerId: null, result: "BYE" as GameResult },
          ],
        },
        {
          roundNumber: 2,
          pairings: [
            { whitePlayerId: "p1", blackPlayerId: "p3", result: "DRAW" as GameResult },
            { whitePlayerId: "p2", blackPlayerId: null, result: "BYE" as GameResult },
          ],
        },
      ],
      tiebreakTypes: ["POINTS"],
      pointsForBye: 1,
    });

    // p1: 1 (win R1) + 0.5 (draw R2) = 1.5 — preserved
    const p1 = result.rows.find((r) => r.playerId === "p1");
    expect(p1!.score).toBe(1.5);
  });
});
