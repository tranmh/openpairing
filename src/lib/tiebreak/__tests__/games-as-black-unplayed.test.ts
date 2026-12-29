import { describe, it, expect } from "vitest";
import { buildContext } from "../context";
import { calculateGamesAsBlack } from "../simple";
import type { PlayerData, RoundData, TournamentSettings } from "../types";

/**
 * RISK-002 (test audit, batch 01): MOST_GAMES_AS_BLACK counts unplayed games.
 *
 * calculateGamesAsBlack counts every pairing where the player sits on the
 * black side, regardless of result — including forfeits (and NOT_PLAYED
 * rows). Per the FIDE Tie-Break Regulations (approved 2023), "Number of Games
 * Played with Black" counts unplayed games as played with NEITHER colour, so
 * forfeited games must not count. The sibling GREATER_NUMBER_OF_VICTORIES
 * already excludes forfeits via isNonForfeitWin.
 *
 * Fixed: calculateGamesAsBlack counts only games played at the board
 * (simple.ts).
 */

const SETTINGS: TournamentSettings = {
  pairingsAccordingTo: "GAME_POINTS_1_HALF_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
};

function makePlayer(id: string, rank: number): PlayerData {
  return {
    id,
    name: id,
    ratingNational: 2000 - rank * 100,
    ratingInternational: 0,
    ratingNationalAtStart: null,
    ratingInternationalAtStart: null,
    startingRank: rank,
    rankCorrection: null,
    pointsAdd: null,
    dwzIndex: null,
    birthDate: null,
  };
}

describe("MOST_GAMES_AS_BLACK vs unplayed games (RISK-002)", () => {
  const players = [
    makePlayer("p1", 1),
    makePlayer("p2", 2),
    makePlayer("p3", 3),
  ];
  const rounds: RoundData[] = [
    {
      roundNumber: 1,
      pairings: [
        // real game with black → counts
        { whitePlayerId: "p2", blackPlayerId: "p1", result: "DRAW" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        // p1 forfeited as black — unplayed, must NOT count as a game with black
        { whitePlayerId: "p3", blackPlayerId: "p1", result: "WHITE_WIN_FORFEIT" },
      ],
    },
  ];

  it("forfeited games do not count as games played with black", () => {
    const ctx = buildContext(players, rounds, SETTINGS);
    // FIDE 2023 tie-break regulations: unplayed games count with neither
    // colour → only the R1 draw counts (the old code returned 2).
    expect(calculateGamesAsBlack(ctx, "p1")).toBe(1);
  });

  it("control: over-the-board games with black count normally", () => {
    const played: RoundData[] = [rounds[0]];
    const ctx = buildContext(players, played, SETTINGS);
    expect(calculateGamesAsBlack(ctx, "p1")).toBe(1);
    expect(calculateGamesAsBlack(ctx, "p2")).toBe(0);
  });
});
