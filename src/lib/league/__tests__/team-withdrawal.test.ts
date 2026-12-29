/**
 * SVW WTO § 8 (2) S. 4–6 (league WTO port, phase 5): the decision, the
 * forfeit writes and the reinstatement — pure.
 */
import { describe, expect, it } from "vitest";
import type { TeamStrikeMatch } from "@/lib/tiebreak/withdrawal";
import { matchRegularlyFinished, withdrawalTally } from "@/lib/tiebreak/withdrawal";
import {
  decideWithdrawal,
  flaggedBoardUntouched,
  forfeitLossResult,
  planWithdrawalForfeits,
  planWithdrawalReversal,
  withdrawalMatchList,
  withdrawalTreatmentApplies,
  type WithdrawalBoard,
  type WithdrawalMatch,
} from "../team-withdrawal";

const W = "W"; // the withdrawn team

/** A match of W against `opp` in `round`: played at the board, a forfeit, or open. */
function strikeMatch(round: number, opp: string, kind: "played" | "forfeit" | "open" | "boardless-won"): TeamStrikeMatch {
  const played = kind === "played";
  return {
    roundNumber: round,
    homeTeamId: W,
    awayTeamId: opp,
    homeScore: played ? 2 : kind === "forfeit" ? 0 : kind === "boardless-won" ? 4 : 0,
    awayScore: played ? 2 : kind === "forfeit" ? 4 : 0,
    completed: kind !== "open",
    boardPairings:
      kind === "played"
        ? [{ boardNumber: 1, whitePlayerId: "w1", blackPlayerId: "o1", result: "DRAW" }]
        : kind === "forfeit"
          ? [{ boardNumber: 1, whitePlayerId: "w1", blackPlayerId: "o1", result: "BLACK_WIN_FORFEIT" }]
          : [],
  } as unknown as TeamStrikeMatch;
}

/** `n` matches of W: `played` played at the board, `forfeits` lost by forfeit, the rest open. */
function season(n: number, played: number, forfeits = 0): TeamStrikeMatch[] {
  return Array.from({ length: n }, (_, i) =>
    strikeMatch(i + 1, `T${i + 1}`, i < played ? "played" : i < played + forfeits ? "forfeit" : "open"),
  );
}

const decide = (matches: TeamStrikeMatch[], extra: { withdrawnAfterRound?: number | null; plannedMatches?: number } = {}) =>
  decideWithdrawal({ teamId: W, type: "RR_TEAM", thresholdPercent: 50, matches, ...extra });

describe("decideWithdrawal (§ 8 (2) S. 4 / S. 6)", () => {
  it("0 % regularly finished: struck", () => {
    expect(decide(season(8, 0))).toMatchObject({ treatment: "STRUCK", finished: 0, total: 8 });
  });

  it("49 % (fewer than half): struck", () => {
    // 49 of 100 planned matches.
    const d = decide(season(100, 49));
    expect(d).toMatchObject({ treatment: "STRUCK", finished: 49, total: 100 });
  });

  it("exactly 50 %: the remaining matches lost by forfeit ('mindestens 50%')", () => {
    expect(decide(season(8, 4))).toMatchObject({ treatment: "FORFEIT_REST", finished: 4, total: 8 });
  });

  it("100 %: forfeit rest (nothing left to write)", () => {
    expect(decide(season(4, 4))).toMatchObject({ treatment: "FORFEIT_REST", finished: 4, total: 4 });
  });

  it("an odd number of matches: 4 of 9 is below half, 5 of 9 is not", () => {
    expect(decide(season(9, 4))!.treatment).toBe("STRUCK");
    expect(decide(season(9, 5))!.treatment).toBe("FORFEIT_REST");
  });

  it("matches won or lost by forfeit are not 'regulär beendet'", () => {
    // 3 played, 3 lost by forfeit at every board, 1 open: 3 of 7 → struck
    // (counted as appearances, the forfeits would have made it 6 of 7).
    const d = decide(season(7, 3, 3))!;
    expect(d).toMatchObject({ treatment: "STRUCK", finished: 3, total: 7 });
    expect(matchRegularlyFinished(season(1, 0, 1)[0])).toBe(false);
    // A match without boards decided by its score (a result reported without
    // boards) counts; a 0–0 without boards (a double no-show) does not.
    expect(matchRegularlyFinished(strikeMatch(1, "T1", "boardless-won"))).toBe(true);
    expect(matchRegularlyFinished({ ...strikeMatch(1, "T1", "boardless-won"), homeScore: 0 })).toBe(false);
  });

  it("a forfeit flagged by an earlier treatment is not counted as finished", () => {
    const m = { ...strikeMatch(1, "T1", "played"), withdrawalForfeit: true } as TeamStrikeMatch;
    expect(matchRegularlyFinished(m)).toBe(false);
  });

  it("counts only up to the round the director named", () => {
    const matches = season(8, 6);
    expect(decide(matches, { withdrawnAfterRound: 3 })).toMatchObject({ treatment: "STRUCK", finished: 3 });
    expect(decide(matches, { withdrawnAfterRound: 4 })).toMatchObject({ treatment: "FORFEIT_REST", finished: 4 });
  });

  it("the planned matches are the denominator of a schedule not written in one go", () => {
    expect(withdrawalTally(W, season(4, 4), { plannedMatches: 9 })).toMatchObject({ existing: 4, total: 9, finished: 4 });
    expect(decide(season(4, 4), { plannedMatches: 9 })!.treatment).toBe("STRUCK");
  });

  it("null: rule off, not a round robin, or no match yet", () => {
    expect(decideWithdrawal({ teamId: W, type: "RR_TEAM", thresholdPercent: null, matches: season(4, 1) })).toBeNull();
    expect(decideWithdrawal({ teamId: W, type: "SWISS_TEAM", thresholdPercent: 50, matches: season(4, 1) })).toBeNull();
    expect(decideWithdrawal({ teamId: W, type: "KNOCKOUT_TEAM", thresholdPercent: 50, matches: season(4, 1) })).toBeNull();
    expect(decideWithdrawal({ teamId: W, type: "RR_TEAM", thresholdPercent: 50, matches: [] })).toBeNull();
  });

  it("applies to the team round robin only", () => {
    expect(withdrawalTreatmentApplies("RR_TEAM")).toBe(true);
    for (const t of ["SWISS_TEAM", "KNOCKOUT_TEAM", "ROUND_ROBIN", "SWISS", "WAM", "KNOCKOUT"]) {
      expect(withdrawalTreatmentApplies(t)).toBe(false);
    }
  });
});

function board(id: string, over: Partial<WithdrawalBoard> = {}): WithdrawalBoard {
  return { id, result: "NOT_PLAYED", officialResult: null, blackPlayerId: "o", withdrawnIsWhite: true, withdrawalForfeit: false, ...over };
}

function match(id: string, over: Partial<WithdrawalMatch> = {}): WithdrawalMatch {
  return {
    id,
    roundId: `r-${id}`,
    roundNumber: 3,
    roundStatus: "PAIRED",
    withdrawnIsHome: true,
    opponentId: "O",
    homeScore: 0,
    awayScore: 0,
    reportStatus: "OPEN",
    approvedById: null,
    withdrawalForfeit: false,
    boards: [],
    ...over,
  };
}

describe("planWithdrawalForfeits (§ 8 (2) S. 6: -:+ / +:-)", () => {
  it("every open board a forfeit win for the opponent, by colour", () => {
    expect(forfeitLossResult(true)).toBe("BLACK_WIN_FORFEIT");
    expect(forfeitLossResult(false)).toBe("WHITE_WIN_FORFEIT");
    const writes = planWithdrawalForfeits(
      [match("m", { boards: [board("b1"), board("b2", { withdrawnIsWhite: false })] })],
      { boardCount: 2, lineupDivision: false },
    );
    expect(writes).toEqual([
      {
        kind: "boards",
        matchId: "m",
        roundId: "r-m",
        roundNumber: 3,
        boards: [
          { boardPairingId: "b1", column: "result", value: "BLACK_WIN_FORFEIT" },
          { boardPairingId: "b2", column: "result", value: "WHITE_WIN_FORFEIT" },
        ],
      },
    ]);
  });

  it("a game played in a match not finished keeps its result; the forfeit is its official score", () => {
    const writes = planWithdrawalForfeits(
      [match("m", { boards: [board("b1", { result: "WHITE_WIN" }), board("b2")] })],
      { boardCount: 2, lineupDivision: false },
    );
    expect(writes[0]).toMatchObject({
      boards: [
        { boardPairingId: "b1", column: "officialResult", value: "BLACK_WIN_FORFEIT" },
        { boardPairingId: "b2", column: "result", value: "BLACK_WIN_FORFEIT" },
      ],
    });
  });

  it("keeps the director's official score and the opponent's one-seat forfeit win", () => {
    const writes = planWithdrawalForfeits(
      [
        match("m", {
          boards: [
            board("b1", { officialResult: "DRAW", result: "WHITE_WIN" }),
            board("b2", { blackPlayerId: null, withdrawnIsWhite: false, result: "WHITE_WIN_FORFEIT" }),
            board("b3", { blackPlayerId: null, withdrawnIsWhite: true, result: "WHITE_WIN_FORFEIT" }),
            // An open board: the match is not decided.
            board("b4"),
          ],
        }),
      ],
      { boardCount: 4, lineupDivision: false },
    );
    expect(writes[0]).toMatchObject({
      boards: [
        { boardPairingId: "b3", column: "result", value: "BLACK_WIN_FORFEIT" },
        { boardPairingId: "b4", column: "result", value: "BLACK_WIN_FORFEIT" },
      ],
    });
  });

  it("decided matches, byes and matches written already are left alone", () => {
    const played = [board("p", { result: "DRAW" })];
    expect(
      planWithdrawalForfeits(
        [
          match("decided", { boards: played }),
          match("completed", { roundStatus: "COMPLETED", boards: played }),
          match("approved", { reportStatus: "APPROVED" }),
          match("bye", { opponentId: null }),
          match("again", { withdrawalForfeit: true }),
        ],
        { boardCount: 4, lineupDivision: false },
      ),
    ).toEqual([]);
  });

  it("a round completed over a struck match does not decide it (the treatment flipped)", () => {
    const writes = planWithdrawalForfeits([match("m", { roundStatus: "COMPLETED", boards: [board("b")] })], { boardCount: 1, lineupDivision: false });
    expect(writes).toHaveLength(1);
  });

  it("a lineup division builds the boards from the opponent's lineup; without one the score alone", () => {
    const writes = planWithdrawalForfeits(
      [
        match("built", { lineups: { withdrawn: false, opponent: true } }),
        match("scored", { lineups: { withdrawn: false, opponent: false } }),
        match("away", { withdrawnIsHome: false, lineups: { withdrawn: false, opponent: false } }),
      ],
      { boardCount: 8, lineupDivision: true },
    );
    expect(writes).toEqual([
      { kind: "build", matchId: "built", roundId: "r-built", roundNumber: 3 },
      { kind: "score", matchId: "scored", roundId: "r-scored", roundNumber: 3, homeScore: 0, awayScore: 8 },
      { kind: "score", matchId: "away", roundId: "r-away", roundNumber: 3, homeScore: 8, awayScore: 0 },
    ]);
  });

  it("names the matches", () => {
    expect(withdrawalMatchList([{ matchId: "a", roundNumber: 2 }, { matchId: "b", roundNumber: 5 }], new Map([["a", "A – W"], ["b", "W – C"]]))).toBe(
      "2: A – W, 5: W – C",
    );
  });
});

describe("planWithdrawalReversal (reinstating)", () => {
  const flaggedResult = board("b1", { result: "BLACK_WIN_FORFEIT", withdrawalForfeit: true });
  const flaggedOfficial = board("b2", { result: "WHITE_WIN", officialResult: "BLACK_WIN_FORFEIT", withdrawalForfeit: true });

  it("resets exactly the flagged boards while untouched and reopens the report written by rule", () => {
    const r = planWithdrawalReversal([
      match("m", { withdrawalForfeit: true, reportStatus: "APPROVED", boards: [flaggedResult, flaggedOfficial, board("b3", { result: "DRAW" })] }),
      match("untouched"),
    ]);
    expect(r.any).toBe(true);
    expect(r.changedRounds).toEqual([]);
    expect(r.matches).toEqual([
      {
        matchId: "m",
        roundId: "r-m",
        roundNumber: 3,
        deleteBoards: false,
        resets: [
          { boardPairingId: "b1", column: "result", value: "NOT_PLAYED" },
          { boardPairingId: "b2", column: "officialResult", value: null },
        ],
        changed: [],
        resetScore: false,
        reopenReport: true,
      },
    ]);
  });

  it("a board changed since keeps its result and is named; the report stays", () => {
    expect(flaggedBoardUntouched(flaggedResult)).toBe(true);
    const changedBoard = { ...flaggedResult, officialResult: "DRAW" };
    expect(flaggedBoardUntouched(changedBoard)).toBe(false);
    const r = planWithdrawalReversal([match("m", { withdrawalForfeit: true, reportStatus: "APPROVED", roundNumber: 4, boards: [changedBoard] })]);
    expect(r.changedRounds).toEqual([4]);
    expect(r.matches[0]).toMatchObject({ resets: [], changed: ["b1"], reopenReport: false });
  });

  it("a one-seat board of the withdrawn team goes back to its generated forfeit win", () => {
    const r = planWithdrawalReversal([
      match("m", { withdrawalForfeit: true, boards: [board("b", { blackPlayerId: null, result: "BLACK_WIN_FORFEIT", withdrawalForfeit: true })] }),
    ]);
    expect(r.matches[0].resets).toEqual([{ boardPairingId: "b", column: "result", value: "WHITE_WIN_FORFEIT" }]);
  });

  it("boards built from the opponent's lineup are deleted; a score-only match goes back to 0–0", () => {
    const built = board("x", { blackPlayerId: null, withdrawnIsWhite: false, result: "WHITE_WIN_FORFEIT", withdrawalForfeit: true });
    const r = planWithdrawalReversal([
      match("built", { withdrawalForfeit: true, lineups: { withdrawn: false, opponent: true }, boards: [built] }),
      match("scored", { withdrawalForfeit: true, homeScore: 0, awayScore: 8 }),
      match("rescored", { withdrawalForfeit: true, homeScore: 4, awayScore: 4, roundNumber: 6 }),
    ]);
    expect(r.matches.map((m) => [m.matchId, m.deleteBoards, m.resetScore])).toEqual([
      ["built", true, false],
      ["scored", false, true],
      ["rescored", false, false],
    ]);
    expect(r.changedRounds).toEqual([6]);
  });

  it("nothing flagged: nothing to undo", () => {
    expect(planWithdrawalReversal([match("m", { boards: [board("b", { result: "DRAW" })] })])).toEqual({ matches: [], changedRounds: [], any: false });
  });
});

describe("§ 15 (6) applies to the forfeits a withdrawal writes", () => {
  it("boards written lost by forfeit, and a match scored without boards, count as Nichtantreten", async () => {
    const { forfeitDeductibleBoardPoints } = await import("@/lib/tiebreak/league-options");
    const rounds = [
      {
        teamPairings: [
          {
            homeTeamId: W,
            awayTeamId: "O",
            homeScore: 0,
            awayScore: 2,
            withdrawalForfeit: true,
            boardPairings: [
              { whitePlayerId: "w1", blackPlayerId: "o1", result: "BLACK_WIN_FORFEIT" as const, whiteIsHome: true },
              { whitePlayerId: "o2", blackPlayerId: "w2", result: "WHITE_WIN_FORFEIT" as const, whiteIsHome: false },
            ],
          },
          // A lineup division without lineups: scored by its score alone.
          { homeTeamId: "P", awayTeamId: W, homeScore: 2, awayScore: 0, withdrawalForfeit: true, boardPairings: [] },
        ],
      },
    ];
    // Two boards: the floor keeps 1.5 of the 2 won; 0.5 deducted per match.
    expect(Object.fromEntries(forfeitDeductibleBoardPoints(rounds, 2))).toEqual({ O: 0.5, P: 0.5 });
  });
});

describe("the DWZ export leaves a withdrawal's forfeits out", () => {
  it("skips the forfeits written, keeps a game played at the board", async () => {
    const { dwzRatedGames } = await import("@/lib/dwz/rated-games");
    const games = dwzRatedGames([
      {
        roundNumber: 3,
        pairings: [],
        teamPairings: [
          {
            boardPairings: [
              { whitePlayerId: "w1", blackPlayerId: "o1", result: "BLACK_WIN_FORFEIT", withdrawalForfeit: true },
              { whitePlayerId: "o2", blackPlayerId: "w2", result: "DRAW", withdrawalForfeit: true },
              { whitePlayerId: "x", blackPlayerId: "y", result: "WHITE_WIN_FORFEIT" },
            ],
          },
        ],
      },
    ]);
    expect(games.map((g) => g.whitePlayerId)).toEqual(["o2", "x"]);
  });
});
