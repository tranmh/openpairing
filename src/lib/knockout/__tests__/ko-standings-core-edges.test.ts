import { describe, it, expect } from "vitest";
import {
  buildKoEliminationOutcome,
  buildTeamKoEliminationOutcome,
  type KoStandingsRound,
  type TeamKoStandingsRound,
} from "../ko-standings-core";

// ─── Batch 06 audit: chain-grouping edge pins ────────────
//
// ko-standings-core.test.ts covers the happy chain paths. These tests pin
// the documented degenerate-input contracts that had no assertion anywhere:
// orphan sub-rounds are DROPPED (not counted as bracket rounds), the
// koRoundIndex fallback when the parent link is missing, the legacy
// "playerB wins unresolved ties" rendering, tail-resolution precedence over
// a conflicting parent entry, and legacy rounds with null koRoundIndex.

function round(
  overrides: Partial<KoStandingsRound> & { roundNumber: number },
): KoStandingsRound {
  return {
    koRoundIndex: null,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    pairings: [],
    ...overrides,
  };
}

function game(
  slot: number,
  white: string,
  black: string,
  result: string,
  matchNumber = 1,
) {
  return {
    koBracketSlot: slot,
    koMatchNumber: matchNumber,
    whitePlayerId: white,
    blackPlayerId: black,
    result,
  };
}

function teamRound(
  overrides: Partial<TeamKoStandingsRound> & { roundNumber: number },
): TeamKoStandingsRound {
  return {
    koRoundIndex: null,
    koTiebreakStage: null,
    koParentRoundNumber: null,
    koManualResolutions: null,
    teamPairings: [],
    ...overrides,
  };
}

describe("buildKoEliminationOutcome — chain-grouping edges", () => {
  it("drops an orphan tiebreak sub-round (broken parent link, no matching koRoundIndex)", () => {
    const rounds: KoStandingsRound[] = [
      round({
        roundNumber: 1,
        koRoundIndex: 0,
        pairings: [game(1, "p1", "p2", "WHITE_WIN")],
      }),
      // Orphan: parent link points at a missing round and koRoundIndex is
      // null → attributable to no chain. Corrupting the bracket-round count
      // would be worse than ignoring it (docstring contract).
      round({
        roundNumber: 2,
        koRoundIndex: null,
        koTiebreakStage: "RAPID",
        koParentRoundNumber: 99,
        pairings: [game(1, "p2", "p1", "WHITE_WIN")], // must NOT flip slot 1
      }),
    ];

    const { roundResults, lastWinnerId } = buildKoEliminationOutcome(rounds);
    // Exactly ONE bracket round; the orphan's games did not feed slot 1.
    expect(roundResults).toEqual([{ roundIndex: 0, losers: ["p2"] }]);
    expect(lastWinnerId).toBe("p1");
  });

  it("attaches a child via the koRoundIndex fallback when the parent link is missing", () => {
    const rounds: KoStandingsRound[] = [
      round({
        roundNumber: 1,
        koRoundIndex: 0,
        pairings: [
          game(1, "p1", "p2", "WHITE_WIN"),
          game(2, "p3", "p4", "DRAW"),
        ],
      }),
      // Child with koParentRoundNumber null (legacy / partially-written row)
      // but a matching koRoundIndex → still folds into round 0.
      round({
        roundNumber: 2,
        koRoundIndex: 0,
        koTiebreakStage: "RAPID",
        koParentRoundNumber: null,
        pairings: [game(2, "p4", "p3", "BLACK_WIN", 1)], // p3 wins tiebreak
      }),
      round({
        roundNumber: 3,
        koRoundIndex: 1,
        pairings: [game(1, "p1", "p3", "WHITE_WIN")],
      }),
    ];

    const { roundResults, lastWinnerId } = buildKoEliminationOutcome(rounds);
    expect(roundResults).toHaveLength(2);
    expect(roundResults[0].losers).toEqual(expect.arrayContaining(["p2", "p4"]));
    expect(roundResults[0].losers).toHaveLength(2);
    expect(roundResults[1].losers).toEqual(["p3"]);
    expect(lastWinnerId).toBe("p1");
  });

  it("renders an unresolved tie with the legacy playerB-wins fallback (game-1 black advances provisionally)", () => {
    // Documented in decideMatch: while the arbiter has not resolved the tie
    // the standings stay stable by treating game-1 black as the winner.
    const rounds: KoStandingsRound[] = [
      round({
        roundNumber: 1,
        koRoundIndex: 0,
        pairings: [
          game(1, "p1", "p2", "WHITE_WIN"),
          game(2, "p3", "p4", "DRAW"), // tied, no resolution anywhere
        ],
      }),
    ];

    const { roundResults } = buildKoEliminationOutcome(rounds);
    // p3 (game-1 white) is rendered as the loser; p4 as provisional winner.
    expect(roundResults).toEqual([
      { roundIndex: 0, losers: expect.arrayContaining(["p2", "p3"]) },
    ]);
    expect(roundResults[0].losers).toHaveLength(2);
  });

  it("applies the tail (deepest child) resolution over a conflicting parent-round entry", () => {
    // Parent stored p3, tail stored p4 — the tail is where the rounds route
    // reads resolutions from during advancement, so it must win here too.
    const rounds: KoStandingsRound[] = [
      round({
        roundNumber: 1,
        koRoundIndex: 0,
        koManualResolutions: [{ slotNumber: 2, winnerId: "p3" }],
        pairings: [
          game(1, "p1", "p2", "WHITE_WIN"),
          game(2, "p3", "p4", "DRAW"),
        ],
      }),
      round({
        roundNumber: 2,
        koRoundIndex: 0,
        koTiebreakStage: "RAPID",
        koParentRoundNumber: 1,
        koManualResolutions: [{ slotNumber: 2, winnerId: "p4" }],
        pairings: [
          game(2, "p3", "p4", "DRAW", 1),
          game(2, "p4", "p3", "DRAW", 2), // chain still tied overall
        ],
      }),
    ];

    const { roundResults } = buildKoEliminationOutcome(rounds);
    // Tail resolution (p4 wins) applied first turns the match decisive, so
    // the parent's conflicting p3 entry can never re-resolve it.
    expect(roundResults[0].losers).toEqual(expect.arrayContaining(["p2", "p3"]));
    expect(roundResults[0].losers).toHaveLength(2);
  });

  it("orders legacy rounds with null koRoundIndex by roundNumber", () => {
    const rounds: KoStandingsRound[] = [
      // Later round listed first; both carry null koRoundIndex (legacy rows
      // created before the column existed).
      round({
        roundNumber: 2,
        koRoundIndex: null,
        pairings: [game(1, "p1", "p3", "WHITE_WIN")],
      }),
      round({
        roundNumber: 1,
        koRoundIndex: null,
        pairings: [
          game(1, "p1", "p2", "WHITE_WIN"),
          game(2, "p3", "p4", "WHITE_WIN"),
        ],
      }),
    ];

    const { roundResults, lastWinnerId } = buildKoEliminationOutcome(rounds);
    expect(roundResults).toHaveLength(2);
    expect(roundResults[0].losers).toEqual(expect.arrayContaining(["p2", "p4"]));
    expect(roundResults[1].losers).toEqual(["p3"]);
    expect(lastWinnerId).toBe("p1");
  });
});

describe("buildTeamKoEliminationOutcome — chain-grouping edges", () => {
  it("honors a resolution stored on a still-tied tiebreak child (tail) round", () => {
    const rounds: TeamKoStandingsRound[] = [
      teamRound({
        roundNumber: 1,
        koRoundIndex: 0,
        teamPairings: [
          { koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 3, awayScore: 1 },
          { koBracketSlot: 2, koMatchNumber: 1, homeTeamId: "t3", awayTeamId: "t4", homeScore: 2, awayScore: 2 },
        ],
      }),
      // Hypothetical team tiebreak sub-round, ALSO tied — arbiter stored the
      // pick on this (tail) round, mirroring the individual flow.
      teamRound({
        roundNumber: 2,
        koRoundIndex: 0,
        koTiebreakStage: "BLITZ",
        koParentRoundNumber: 1,
        koManualResolutions: [{ slotNumber: 2, winnerId: "t3" }],
        teamPairings: [
          { koBracketSlot: 2, koMatchNumber: 1, homeTeamId: "t4", awayTeamId: "t3", homeScore: 2, awayScore: 2 },
        ],
      }),
      teamRound({
        roundNumber: 3,
        koRoundIndex: 1,
        teamPairings: [
          { koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "t1", awayTeamId: "t3", homeScore: 3, awayScore: 1 },
        ],
      }),
    ];

    const { roundResults, lastWinnerId } = buildTeamKoEliminationOutcome(rounds);
    expect(roundResults).toHaveLength(2);
    expect(roundResults[0].losers).toEqual(expect.arrayContaining(["t2", "t4"]));
    expect(roundResults[0].losers).toHaveLength(2);
    expect(roundResults[1].losers).toEqual(["t3"]);
    expect(lastWinnerId).toBe("t1");
  });

  it("renders an unresolved tied team match with the legacy away-team-wins fallback", () => {
    const rounds: TeamKoStandingsRound[] = [
      teamRound({
        roundNumber: 1,
        koRoundIndex: 0,
        teamPairings: [
          { koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 2, awayScore: 2 },
        ],
      }),
    ];

    const { roundResults } = buildTeamKoEliminationOutcome(rounds);
    // Home team (playerA of the aggregate) is rendered as the provisional
    // loser — same decideMatch fallback as the individual side.
    expect(roundResults).toEqual([{ roundIndex: 0, losers: ["t1"] }]);
  });
});
