import { describe, it, expect } from "vitest";
import {
  buildKoEliminationOutcome,
  buildTeamKoEliminationOutcome,
  type KoStandingsRound,
  type TeamKoStandingsRound,
} from "../ko-standings-core";
import { calculateKoRanking } from "../ranking";

// ─── Fixture helpers ────────────────────────────────────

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

function teamGame(
  slot: number,
  home: string,
  away: string,
  homeScore: number,
  awayScore: number,
  matchNumber = 1,
) {
  return {
    koBracketSlot: slot,
    koMatchNumber: matchNumber,
    homeTeamId: home,
    awayTeamId: away,
    homeScore,
    awayScore,
  };
}

function ranksById(entries: { playerId: string; rank: number }[]) {
  const map = new Map<string, number[]>();
  for (const e of entries) {
    const list = map.get(e.playerId) ?? [];
    list.push(e.rank);
    map.set(e.playerId, list);
  }
  return map;
}

// ─── Individual KO ──────────────────────────────────────

describe("buildKoEliminationOutcome", () => {
  it("4-player FIDE_FULL: a RAPID tiebreak sub-round is part of its parent bracket round, not a round of its own", () => {
    // R1 (bracket round 0): slot 1 decisive (p1 beats p2),
    //                       slot 2 tied (p3 draws p4).
    // R2: RAPID tiebreak sub-round for slot 2 — p3 wins it.
    // R3 (bracket round 1): final — p1 beats p3.
    const rounds: KoStandingsRound[] = [
      round({
        roundNumber: 1,
        koRoundIndex: 0,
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
        pairings: [
          game(2, "p3", "p4", "DRAW", 1),
          game(2, "p4", "p3", "BLACK_WIN", 2), // p3 wins the tiebreak
        ],
      }),
      round({
        roundNumber: 3,
        koRoundIndex: 1,
        pairings: [game(1, "p1", "p3", "WHITE_WIN")],
      }),
    ];

    const { roundResults, lastWinnerId } = buildKoEliminationOutcome(rounds);

    // Exactly 2 bracket rounds — NOT 3.
    expect(roundResults).toHaveLength(2);
    expect(roundResults[0]).toEqual({ roundIndex: 0, losers: expect.arrayContaining(["p2", "p4"]) });
    expect(roundResults[0].losers).toHaveLength(2);
    expect(roundResults[1]).toEqual({ roundIndex: 1, losers: ["p3"] });
    expect(lastWinnerId).toBe("p1");

    const ranking = calculateKoRanking(roundResults, lastWinnerId);
    const ranks = ranksById(ranking);

    // Champion rank 1, finalist rank 2.
    expect(ranks.get("p1")).toEqual([1]);
    expect(ranks.get("p3")).toEqual([2]); // tiebreak winner appears exactly once
    // Both semifinal losers rank 3 — rank 5 is impossible in a 4-player field.
    expect(ranks.get("p2")).toEqual([3]);
    expect(ranks.get("p4")).toEqual([3]); // tiebreak loser eliminated in ROUND 1, rank 3
    expect(ranking).toHaveLength(4);
  });

  it("8-player bracket: mid-bracket (semifinal) tiebreak does not shift quarterfinal losers to worse ranks", () => {
    // QF (round 0): 4 decisive matches. p1,p3,p5,p7 advance.
    // SF (round 1): slot 1 decisive (p1 beats p3); slot 2 tied (p5/p7),
    //   resolved by a BLITZ tiebreak sub-round won by p7.
    // Final (round 2): p1 beats p7.
    const rounds: KoStandingsRound[] = [
      round({
        roundNumber: 1,
        koRoundIndex: 0,
        pairings: [
          game(1, "p1", "p2", "WHITE_WIN"),
          game(2, "p3", "p4", "WHITE_WIN"),
          game(3, "p5", "p6", "WHITE_WIN"),
          game(4, "p7", "p8", "WHITE_WIN"),
        ],
      }),
      round({
        roundNumber: 2,
        koRoundIndex: 1,
        pairings: [
          game(1, "p1", "p3", "WHITE_WIN"),
          game(2, "p5", "p7", "DRAW"),
        ],
      }),
      round({
        roundNumber: 3,
        koRoundIndex: 1,
        koTiebreakStage: "BLITZ",
        koParentRoundNumber: 2,
        pairings: [
          game(2, "p5", "p7", "BLACK_WIN", 1),
          game(2, "p7", "p5", "DRAW", 2), // p7 wins tiebreak 1.5-0.5
        ],
      }),
      round({
        roundNumber: 4,
        koRoundIndex: 2,
        pairings: [game(1, "p1", "p7", "WHITE_WIN")],
      }),
    ];

    const { roundResults, lastWinnerId } = buildKoEliminationOutcome(rounds);

    expect(roundResults).toHaveLength(3);
    expect(lastWinnerId).toBe("p1");

    const ranking = calculateKoRanking(roundResults, lastWinnerId);
    const ranks = ranksById(ranking);

    expect(ranks.get("p1")).toEqual([1]);
    expect(ranks.get("p7")).toEqual([2]);
    // Semifinal losers: both rank 3 (decisive loser AND tiebreak loser).
    expect(ranks.get("p3")).toEqual([3]);
    expect(ranks.get("p5")).toEqual([3]);
    // Quarterfinal losers: rank 5 — not 9 (impossible in an 8-player field).
    for (const p of ["p2", "p4", "p6", "p8"]) {
      expect(ranks.get(p)).toEqual([5]);
    }
    expect(ranking).toHaveLength(8);
  });

  it("groups correctly even when rounds arrive out of order (rounds sharing koRoundIndex)", () => {
    const rounds: KoStandingsRound[] = [
      round({
        roundNumber: 3,
        koRoundIndex: 1,
        pairings: [game(1, "p1", "p3", "WHITE_WIN")],
      }),
      round({
        roundNumber: 2,
        koRoundIndex: 0,
        koTiebreakStage: "RAPID",
        koParentRoundNumber: 1,
        pairings: [game(2, "p4", "p3", "BLACK_WIN", 1)],
      }),
      round({
        roundNumber: 1,
        koRoundIndex: 0,
        pairings: [
          game(1, "p1", "p2", "WHITE_WIN"),
          game(2, "p3", "p4", "DRAW"),
        ],
      }),
    ];

    const { roundResults, lastWinnerId } = buildKoEliminationOutcome(rounds);
    expect(roundResults).toHaveLength(2);
    expect(roundResults[0].losers).toHaveLength(2);
    expect(roundResults[0].losers).toEqual(expect.arrayContaining(["p2", "p4"]));
    expect(roundResults[1].losers).toEqual(["p3"]);
    expect(lastWinnerId).toBe("p1");
  });

  it("walks multi-stage chains (RAPID → BLITZ) back to the classical parent", () => {
    const rounds: KoStandingsRound[] = [
      round({
        roundNumber: 1,
        koRoundIndex: 0,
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
        pairings: [
          game(2, "p3", "p4", "DRAW", 1),
          game(2, "p4", "p3", "DRAW", 2),
        ],
      }),
      round({
        roundNumber: 3,
        koRoundIndex: 0,
        koTiebreakStage: "BLITZ",
        koParentRoundNumber: 2, // parent is the RAPID round, not the classical one
        pairings: [
          game(2, "p3", "p4", "BLACK_WIN", 1), // p4 wins the blitz
          game(2, "p4", "p3", "WHITE_WIN", 2),
        ],
      }),
      round({
        roundNumber: 4,
        koRoundIndex: 1,
        pairings: [game(1, "p1", "p4", "WHITE_WIN")],
      }),
    ];

    const { roundResults, lastWinnerId } = buildKoEliminationOutcome(rounds);
    expect(roundResults).toHaveLength(2);
    expect(roundResults[0].losers).toEqual(expect.arrayContaining(["p2", "p3"]));
    expect(roundResults[0].losers).toHaveLength(2);
    expect(roundResults[1].losers).toEqual(["p4"]);
    expect(lastWinnerId).toBe("p1");

    const ranking = calculateKoRanking(roundResults, lastWinnerId);
    const ranks = ranksById(ranking);
    expect(ranks.get("p3")).toEqual([3]); // blitz loser eliminated in round 1
    expect(ranks.get("p4")).toEqual([2]); // blitz winner exactly once, as finalist
  });

  it("honors stored manual resolutions when the whole chain ends tied", () => {
    // R1 slot 2 tied, RAPID tiebreak also tied, arbiter picked p4 on the
    // tiebreak (tail) round. p4 then loses the final.
    const rounds: KoStandingsRound[] = [
      round({
        roundNumber: 1,
        koRoundIndex: 0,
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
          game(2, "p4", "p3", "DRAW", 2),
        ],
      }),
      round({
        roundNumber: 3,
        koRoundIndex: 1,
        pairings: [game(1, "p1", "p4", "WHITE_WIN")],
      }),
    ];

    const { roundResults, lastWinnerId } = buildKoEliminationOutcome(rounds);
    expect(roundResults).toHaveLength(2);
    // The manual resolution says p4 advanced, so p3 is the round-1 loser —
    // the legacy code guessed the loser from game-1 colors instead.
    expect(roundResults[0].losers).toEqual(expect.arrayContaining(["p2", "p3"]));
    expect(roundResults[0].losers).toHaveLength(2);
    expect(roundResults[1].losers).toEqual(["p4"]);
    expect(lastWinnerId).toBe("p1");
  });

  it("honors a manual resolution stored on a tied parent round with no tiebreak sub-round (MANUAL policy)", () => {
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
        koRoundIndex: 1,
        pairings: [game(1, "p1", "p3", "WHITE_WIN")],
      }),
    ];

    const { roundResults } = buildKoEliminationOutcome(rounds);
    expect(roundResults[0].losers).toEqual(expect.arrayContaining(["p2", "p4"]));
    expect(roundResults[0].losers).toHaveLength(2);
    expect(roundResults[1].losers).toEqual(["p3"]);
  });

  it("skips bye pairings and rounds out of the ranking input when they produce no losers", () => {
    const rounds: KoStandingsRound[] = [
      round({
        roundNumber: 1,
        koRoundIndex: 0,
        pairings: [
          game(1, "p1", "p2", "WHITE_WIN"),
          // bye: blackPlayerId null — excluded upstream, but stay defensive
          {
            koBracketSlot: 2,
            koMatchNumber: 1,
            whitePlayerId: "p3",
            blackPlayerId: null,
            result: "WHITE_WIN",
          },
        ],
      }),
      round({
        roundNumber: 2,
        koRoundIndex: 1,
        pairings: [game(1, "p1", "p3", "WHITE_WIN")],
      }),
    ];

    const { roundResults, lastWinnerId } = buildKoEliminationOutcome(rounds);
    expect(roundResults).toEqual([
      { roundIndex: 0, losers: ["p2"] },
      { roundIndex: 1, losers: ["p3"] },
    ]);
    expect(lastWinnerId).toBe("p1");
  });

  it("returns empty outcome for no rounds", () => {
    expect(buildKoEliminationOutcome([])).toEqual({
      roundResults: [],
      lastWinnerId: null,
    });
  });
});

// ─── Team KO ────────────────────────────────────────────

describe("buildTeamKoEliminationOutcome", () => {
  it("aggregates multi-game team matches and ranks losers per bracket round", () => {
    const rounds: TeamKoStandingsRound[] = [
      teamRound({
        roundNumber: 1,
        koRoundIndex: 0,
        teamPairings: [
          teamGame(1, "t1", "t2", 3, 1),
          teamGame(2, "t3", "t4", 0.5, 3.5),
        ],
      }),
      teamRound({
        roundNumber: 2,
        koRoundIndex: 1,
        teamPairings: [teamGame(1, "t1", "t4", 2.5, 1.5)],
      }),
    ];

    const { roundResults, lastWinnerId } = buildTeamKoEliminationOutcome(rounds);
    expect(roundResults).toEqual([
      { roundIndex: 0, losers: expect.arrayContaining(["t2", "t3"]) },
      { roundIndex: 1, losers: ["t4"] },
    ]);
    expect(roundResults[0].losers).toHaveLength(2);
    expect(lastWinnerId).toBe("t1");
  });

  it("honors stored manual resolutions for tied team matches instead of guessing the away team won", () => {
    const rounds: TeamKoStandingsRound[] = [
      teamRound({
        roundNumber: 1,
        koRoundIndex: 0,
        koManualResolutions: [{ slotNumber: 2, winnerId: "t3" }],
        teamPairings: [
          teamGame(1, "t1", "t2", 3, 1),
          teamGame(2, "t3", "t4", 2, 2), // tied — arbiter picked t3 (HOME)
        ],
      }),
      teamRound({
        roundNumber: 2,
        koRoundIndex: 1,
        teamPairings: [teamGame(1, "t1", "t3", 3, 1)],
      }),
    ];

    const { roundResults } = buildTeamKoEliminationOutcome(rounds);
    // Legacy code guessed "tie = away wins" → would eliminate t3 here AND
    // advance it, duplicating the team at two ranks.
    expect(roundResults[0].losers).toEqual(expect.arrayContaining(["t2", "t4"]));
    expect(roundResults[0].losers).toHaveLength(2);
    expect(roundResults[1].losers).toEqual(["t3"]);
  });

  it("defensively folds a hypothetical team tiebreak sub-round into its parent bracket round", () => {
    // Team KO does not currently create tiebreak sub-rounds, but if one ever
    // appears it must not count as a standalone bracket round.
    const rounds: TeamKoStandingsRound[] = [
      teamRound({
        roundNumber: 1,
        koRoundIndex: 0,
        teamPairings: [
          teamGame(1, "t1", "t2", 3, 1),
          teamGame(2, "t3", "t4", 2, 2),
        ],
      }),
      teamRound({
        roundNumber: 2,
        koRoundIndex: 0,
        koTiebreakStage: "BLITZ",
        koParentRoundNumber: 1,
        teamPairings: [teamGame(2, "t4", "t3", 1, 3)], // t3 wins the tiebreak
      }),
      teamRound({
        roundNumber: 3,
        koRoundIndex: 1,
        teamPairings: [teamGame(1, "t1", "t3", 3, 1)],
      }),
    ];

    const { roundResults, lastWinnerId } = buildTeamKoEliminationOutcome(rounds);
    expect(roundResults).toHaveLength(2);
    expect(roundResults[0].losers).toEqual(expect.arrayContaining(["t2", "t4"]));
    expect(roundResults[0].losers).toHaveLength(2);
    expect(roundResults[1].losers).toEqual(["t3"]);
    expect(lastWinnerId).toBe("t1");
  });

  it("returns empty outcome for no rounds", () => {
    expect(buildTeamKoEliminationOutcome([])).toEqual({
      roundResults: [],
      lastWinnerId: null,
    });
  });
});
