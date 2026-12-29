import { describe, it, expect } from "vitest";
import {
  creditCutoffsMatter,
  creditsUnplayed,
  isScheduledRound,
  teamCreditCutoffsMatter,
  teamUnplayedCreditCutoffs,
  unplayedCreditCutoffs,
  type CreditRound,
  type TeamCreditRound,
} from "../withdrawal";

/**
 * What a withdrawn player keeps of their byes / forfeits (Altbach FINDING-22):
 * everything before the withdrawal; in a schedule written in one go, nothing
 * after their last appearance at the board.
 */

const g = (whitePlayerId: string, blackPlayerId: string | null, result: string) => ({ whitePlayerId, blackPlayerId, result });

describe("isScheduledRound", () => {
  it("round-robin and WAM group rounds are scheduled; Swiss and knockout are not", () => {
    expect(isScheduledRound({}, { type: "ROUND_ROBIN", rrMode: null })).toBe(true);
    expect(isScheduledRound({}, { type: "RR_TEAM", rrMode: null })).toBe(true);
    expect(isScheduledRound({}, { type: "WAM", rrMode: null })).toBe(true);
    expect(isScheduledRound({ wamPhase: "GROUP" }, { type: "WAM", rrMode: null })).toBe(true);
    expect(isScheduledRound({ wamPhase: "KO" }, { type: "WAM", rrMode: null })).toBe(false);
    for (const type of ["SWISS", "KNOCKOUT", "SWISS_TEAM", "KNOCKOUT_TEAM"]) {
      expect(isScheduledRound({}, { type, rrMode: null }), type).toBe(false);
    }
    expect(isScheduledRound({}, { type: undefined, rrMode: null })).toBe(false);
  });

  it("the round's own system wins, then its stage's, then the type", () => {
    expect(isScheduledRound({ pairingSystem: "ROUND_ROBIN" }, { type: "SWISS", rrMode: null })).toBe(true);
    expect(isScheduledRound({ pairingSystem: "KNOCKOUT", stagePairingSystem: "ROUND_ROBIN" }, { type: "ROUND_ROBIN", rrMode: null })).toBe(false);
    expect(isScheduledRound({ stagePairingSystem: "SWISS" }, { type: "ROUND_ROBIN", rrMode: null })).toBe(false);
  });

  it("a round-robin round in manual mode, or a round made by hand, is paired one at a time (A18)", () => {
    for (const type of ["ROUND_ROBIN", "RR_TEAM"]) {
      expect(isScheduledRound({}, { type, rrMode: "manual" }), type).toBe(false);
      expect(isScheduledRound({ handMade: true }, { type, rrMode: "standard" }), type).toBe(false);
      for (const rrMode of ["standard", "scheveningen", "simultaneous", null, undefined]) {
        expect(isScheduledRound({ handMade: false }, { type, rrMode }), `${type} ${rrMode}`).toBe(true);
      }
    }
    // A round-robin stage pairs in the tournament's mode (a stage has none).
    expect(isScheduledRound({ stagePairingSystem: "RR_TEAM" }, { type: "SWISS_TEAM", rrMode: "manual" })).toBe(false);
    expect(isScheduledRound({ stagePairingSystem: "RR_TEAM" }, { type: "SWISS_TEAM", rrMode: "standard" })).toBe(true);
    // WAM ignores rrMode (a field it hides); a WAM round made by hand is paired one at a time.
    expect(isScheduledRound({ wamPhase: "GROUP" }, { type: "WAM", rrMode: "manual" })).toBe(true);
    expect(isScheduledRound({ wamPhase: "GROUP", handMade: true }, { type: "WAM", rrMode: null })).toBe(false);
  });
});

describe("unplayedCreditCutoffs", () => {
  it("rounds paired one at a time: every row of the player counts", () => {
    const rounds: CreditRound[] = [
      { roundNumber: 1, pairings: [g("w", null, "ZERO_POINT_BYE")] },
      { roundNumber: 2, pairings: [g("w", null, "HALF_POINT_BYE")] },
      { roundNumber: 3, pairings: [g("a", "w", "WHITE_WIN_FORFEIT")] },
    ];
    expect(unplayedCreditCutoffs(["w"], rounds).get("w")).toBe(3);
  });

  it("a schedule: the last round with a game or a forfeit win", () => {
    const rounds: CreditRound[] = [
      { roundNumber: 1, scheduled: true, pairings: [g("w", "a", "DRAW")] },
      { roundNumber: 2, scheduled: true, pairings: [g("b", "w", "BLACK_WIN_FORFEIT")] },
      { roundNumber: 3, scheduled: true, pairings: [g("w", null, "BYE")] },
      { roundNumber: 4, scheduled: true, pairings: [g("w", "c", "BLACK_WIN_FORFEIT")] },
    ];
    expect(unplayedCreditCutoffs(["w"], rounds).get("w")).toBe(2);
  });

  it("only withdrawn ids get a cutoff; none at all → 0", () => {
    const cutoffs = unplayedCreditCutoffs(["w", "x"], [{ roundNumber: 1, scheduled: true, pairings: [g("w", null, "BYE")] }]);
    expect(cutoffs.get("w")).toBe(0);
    expect(cutoffs.get("x")).toBe(0);
    expect(cutoffs.has("a")).toBe(false);
  });
});

describe("creditCutoffsMatter / creditsUnplayed", () => {
  it("matters only for a bye / forfeit of a withdrawn player in a scheduled round", () => {
    const ids = new Set(["w"]);
    expect(creditCutoffsMatter(ids, [{ roundNumber: 1, pairings: [g("w", null, "BYE")] }])).toBe(false);
    expect(creditCutoffsMatter(ids, [{ roundNumber: 1, scheduled: true, pairings: [g("w", "a", "DRAW")] }])).toBe(false);
    expect(creditCutoffsMatter(ids, [{ roundNumber: 1, scheduled: true, pairings: [g("a", "w", "WHITE_WIN_FORFEIT")] }])).toBe(true);
    expect(creditCutoffsMatter(new Set(), [{ roundNumber: 1, scheduled: true, pairings: [g("w", null, "BYE")] }])).toBe(false);
  });

  it("an active player (no cutoff) and a played game always credit", () => {
    expect(creditsUnplayed("BYE", 5, undefined)).toBe(true);
    expect(creditsUnplayed("WHITE_WIN", 5, 0)).toBe(true);
    expect(creditsUnplayed("BYE", 2, 2)).toBe(true);
    expect(creditsUnplayed("BYE", 3, 2)).toBe(false);
    expect(creditsUnplayed("BLACK_WIN_FORFEIT", 3, 2)).toBe(false);
  });
});

/**
 * The same rule for a withdrawn team (open issues A14): a team "appeared" in a
 * match when a board of it was played at the board or one of its boards was
 * won by forfeit (its player was there); a bye, or a match it did not come
 * to, is unplayed.
 */
describe("teamUnplayedCreditCutoffs / teamCreditCutoffsMatter", () => {
  // White sits for the home team on every board of these matches.
  const b = (result: string) => ({ result, blackPlayerId: "x", whiteIsHome: true });
  const m = (home: string, away: string | null, homeScore: number, awayScore: number, results: string[]) => ({
    homeTeamId: home,
    awayTeamId: away,
    homeScore,
    awayScore,
    boardPairings: results.map(b),
  });

  it("rounds paired one at a time: every row of the team counts", () => {
    const rounds: TeamCreditRound[] = [
      { roundNumber: 1, teamPairings: [m("w", null, 2, 0, ["BYE", "BYE"])] },
      { roundNumber: 2, teamPairings: [m("a", "w", 2, 0, ["WHITE_WIN_FORFEIT", "WHITE_WIN_FORFEIT"])] },
    ];
    expect(teamUnplayedCreditCutoffs(["w"], rounds).get("w")).toBe(2);
  });

  it("a schedule: the last round with a board played or won by forfeit by the team", () => {
    const rounds: TeamCreditRound[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [m("w", "a", 1, 1, ["DRAW", "DRAW"])] },
      // No board played; w's player won board 2 by forfeit: w was there.
      { roundNumber: 2, scheduled: true, teamPairings: [m("b", "w", 1, 1, ["WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT"])] },
      { roundNumber: 3, scheduled: true, teamPairings: [m("w", null, 2, 0, ["BYE", "BYE"])] },
      // Forfeit draws only: neither team won a board, w did not come.
      { roundNumber: 4, scheduled: true, teamPairings: [m("w", "c", 1, 1, ["DRAW_FORFEIT", "DRAW_FORFEIT"])] },
      { roundNumber: 5, scheduled: true, teamPairings: [m("d", "w", 2, 0, ["WHITE_WIN_FORFEIT", "WHITE_WIN_FORFEIT"])] },
    ];
    expect(teamUnplayedCreditCutoffs(["w"], rounds).get("w")).toBe(2);
  });

  it("a forfeit win on a board the other team could not staff (no opposing player) is no appearance", () => {
    const seat = (result: string, blackPlayerId: string | null, whiteIsHome = true) => ({ result, blackPlayerId, whiteIsHome });
    const rounds: TeamCreditRound[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [m("w", "a", 2, 2, ["DRAW", "DRAW", "DRAW", "DRAW"])] },
      {
        roundNumber: 2,
        scheduled: true,
        teamPairings: [
          {
            homeTeamId: "w",
            awayTeamId: "b",
            homeScore: 1,
            awayScore: 3,
            boardPairings: [
              seat("BLACK_WIN_FORFEIT", "b1"),
              seat("BLACK_WIN_FORFEIT", "b2"),
              seat("BLACK_WIN_FORFEIT", "b3"),
              seat("WHITE_WIN_FORFEIT", null),
            ],
          },
        ],
      },
      // Away side: w's player is black (white sits for the home team b) and wins by forfeit.
      {
        roundNumber: 3,
        scheduled: true,
        teamPairings: [{ homeTeamId: "c", awayTeamId: "w", homeScore: 0, awayScore: 1, boardPairings: [seat("BLACK_WIN_FORFEIT", "w9")] }],
      },
    ];
    expect(teamUnplayedCreditCutoffs(["w"], rounds.slice(0, 2)).get("w")).toBe(1);
    expect(teamUnplayedCreditCutoffs(["w"], rounds).get("w")).toBe(3);
    // The side decides, not the score: c's forfeit win by white would be c's.
    const cWins: TeamCreditRound = {
      roundNumber: 3,
      scheduled: true,
      teamPairings: [{ homeTeamId: "c", awayTeamId: "w", homeScore: 1, awayScore: 0, boardPairings: [seat("WHITE_WIN_FORFEIT", "w9")] }],
    };
    expect(teamUnplayedCreditCutoffs(["w"], [rounds[0], rounds[1], cWins]).get("w")).toBe(1);
  });

  it("a match recorded without boards (a score only) counts as an appearance", () => {
    const rounds: TeamCreditRound[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [m("w", "a", 0, 4, [])] },
      { roundNumber: 2, scheduled: true, teamPairings: [m("w", null, 2, 0, [])] },
    ];
    expect(teamUnplayedCreditCutoffs(["w"], rounds).get("w")).toBe(1);
  });

  it("a 0-0 match without boards (no board either side could staff) is no appearance", () => {
    const rounds: TeamCreditRound[] = [
      { roundNumber: 1, scheduled: true, teamPairings: [m("w", "a", 2, 2, ["DRAW", "DRAW", "DRAW", "DRAW"])] },
      { roundNumber: 2, scheduled: true, teamPairings: [m("w", null, 4, 0, [])] },
      { roundNumber: 3, scheduled: true, teamPairings: [m("w", "b", 0, 0, [])] },
    ];
    expect(teamUnplayedCreditCutoffs(["w"], rounds).get("w")).toBe(1);
  });

  it("only withdrawn ids get a cutoff; none at all → 0", () => {
    const cutoffs = teamUnplayedCreditCutoffs(["w"], [{ roundNumber: 1, scheduled: true, teamPairings: [m("w", null, 2, 0, [])] }]);
    expect(cutoffs.get("w")).toBe(0);
    expect(cutoffs.has("a")).toBe(false);
  });

  it("matters only for a bye or a match not come to of a withdrawn team in a scheduled round", () => {
    const ids = new Set(["w"]);
    expect(teamCreditCutoffsMatter(ids, [{ roundNumber: 1, teamPairings: [m("w", null, 2, 0, [])] }])).toBe(false);
    expect(teamCreditCutoffsMatter(ids, [{ roundNumber: 1, scheduled: true, teamPairings: [m("w", "a", 1, 1, ["DRAW", "DRAW"])] }])).toBe(false);
    expect(teamCreditCutoffsMatter(ids, [{ roundNumber: 1, scheduled: true, teamPairings: [m("w", null, 2, 0, [])] }])).toBe(true);
    expect(
      teamCreditCutoffsMatter(ids, [{ roundNumber: 1, scheduled: true, teamPairings: [m("a", "w", 2, 0, ["WHITE_WIN_FORFEIT", "WHITE_WIN_FORFEIT"])] }]),
    ).toBe(true);
    expect(teamCreditCutoffsMatter(new Set(), [{ roundNumber: 1, scheduled: true, teamPairings: [m("w", null, 2, 0, [])] }])).toBe(false);
  });
});
