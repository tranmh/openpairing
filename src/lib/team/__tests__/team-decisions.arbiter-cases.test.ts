/**
 * The team rules decided after the arbiter-view campaign (decision record D3):
 *
 * 1. A 0–0 team match (every board a double forfeit / not played — neither
 *    team turned up) is lost by both teams: 0 match points under every
 *    scoring, a loss (0) for both in the Swiss team engine. A drawn match
 *    needs board points (2–2, ½–½ stay draws).
 * 2. A manual team order lists every team exactly once; the pure sort puts an
 *    unlisted team last, never first.
 * 3. The seating order of the match list counts a team bye as the engine and
 *    the standings do (`teamByeEngineScore`), not always as a win.
 * 4. The same player on two boards is named.
 * 5. KNOCKOUT_TEAM has no third-place match and no tiebreak games.
 * 7. The engine's team rating averages the players the lineup can seat
 *    (withdrawn players skipped, the next one moves up).
 *
 * Expected values are worked out by hand from those rules.
 */
import { describe, expect, it } from "vitest";
import {
  computeTeamScore,
  teamMatchOutcome,
  teamRatingMembers,
  teamRoundsToPastGames,
  teamsToPairingInput,
} from "@/lib/pairing/converter";
import { cumulativeTeamDisplayScores } from "@/lib/pairing/board-order";
import { teamPairingInputToTrf } from "@/lib/pairing/trf-writer";
import { isTeamUnrated } from "@/lib/pairing/round-generation/unrated-lottery";
import { buildTeamContext } from "@/lib/tiebreak/team-context";
import { teamByeEngineScore } from "@/lib/team/bye-points";
import { duplicateLineupPlayer } from "@/lib/team/check-order";
import { manualTeamOrderProblem, sortTeams, type TeamForSort } from "@/lib/team/sort";
import { supportsDoubleElimination, teamOptionPatch } from "@/lib/team/system-options";
import type { TeamData, TeamRoundData, TeamTournamentSettings } from "@/lib/tiebreak/team-types";

type Scoring = "GAME_POINTS_1_HALF_0" | "MATCH_POINTS_2_1_0" | "GAME_POINTS_3_1_0";

// ─── 1. a 0–0 match ─────────────────────────────────────────────────────────

describe("teamMatchOutcome — won / drawn / lost from the board points", () => {
  it.each([
    [3, 1, 1],
    [1, 3, 0],
    [2, 2, 0.5],
    [0.5, 0.5, 0.5],
    [0, 0, 0],
    [0.5, 0, 1],
    [0, 0.5, 0],
    [4, 0, 1],
    [0, 4, 0],
    [2.5, 2.5, 0.5],
  ] as const)("%s : %s → %s", (own, opp, expected) => {
    expect(teamMatchOutcome(own, opp)).toBe(expected);
  });

  it("is symmetric: the two sides of a decided match add up to 1, a draw to 1, a 0–0 to 0", () => {
    for (const [h, a] of [[3, 1], [2, 2], [0.5, 0.5], [1, 3]]) {
      expect(teamMatchOutcome(h, a) + teamMatchOutcome(a, h)).toBe(1);
    }
    expect(teamMatchOutcome(0, 0) + teamMatchOutcome(0, 0)).toBe(0);
  });
});

describe("computeTeamScore — a 0–0 is lost by both, a real draw is untouched", () => {
  it.each([
    ["MATCH_POINTS_2_1_0", 0, 0, 0],
    ["GAME_POINTS_3_1_0", 0, 0, 0],
    ["GAME_POINTS_1_HALF_0", 0, 0, 0],
    ["MATCH_POINTS_2_1_0", 2, 2, 1],
    ["GAME_POINTS_3_1_0", 2, 2, 1],
    ["GAME_POINTS_1_HALF_0", 2, 2, 2],
    ["MATCH_POINTS_2_1_0", 0.5, 0.5, 1],
    ["GAME_POINTS_3_1_0", 0.5, 0.5, 1],
    ["MATCH_POINTS_2_1_0", 0.5, 0, 2],
    ["GAME_POINTS_3_1_0", 0.5, 0, 3],
    ["MATCH_POINTS_2_1_0", 0, 0.5, 0],
  ] as const)("%s: %s : %s → %s", (scoring, h, a, expected) => {
    expect(computeTeamScore(h, a, scoring)).toBe(expected);
  });
});

describe("teamRoundsToPastGames — the engine sees a 0–0 as a loss for both teams", () => {
  const round = (h: number, a: number) => [{ teamPairings: [{ homeTeamId: "A", awayTeamId: "B", homeScore: h, awayScore: a }] }];

  it("0–0: result 0 for home, blackScore 0 for away (never 1 − 0 = a win)", () => {
    expect(teamRoundsToPastGames(round(0, 0), 1)).toEqual([[{ white: "A", black: "B", result: 0, blackScore: 0 }]]);
  });

  it.each([
    [2, 2, 0.5, 0.5],
    [3, 1, 1, 0],
    [1, 3, 0, 1],
    [0.5, 0.5, 0.5, 0.5],
  ] as const)("%s : %s → %s / %s", (h, a, res, black) => {
    expect(teamRoundsToPastGames(round(h, a), 1)).toEqual([[{ white: "A", black: "B", result: res, blackScore: black }]]);
  });

  it("a bye carries no blackScore and keeps the bye score", () => {
    const [[g]] = teamRoundsToPastGames([{ teamPairings: [{ homeTeamId: "A", awayTeamId: null, homeScore: 4, awayScore: 0 }] }], 0.5);
    expect(g).toEqual({ white: "A", black: "", result: 0.5 });
  });

  it("the TRF the engine reads gives neither team of a 0–0 a win or a draw", () => {
    const history = teamRoundsToPastGames(round(0, 0), 1);
    const trf = teamPairingInputToTrf(
      { players: [{ id: "A", rating: 2000 }, { id: "B", rating: 1900 }], gameHistory: history },
      2,
      new Map([["A", 0], ["B", 0]]),
    );
    const lines = trf.split("\n").filter((l) => l.startsWith("001"));
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      // round-1 entry: opponent, colour, result — the result is a loss ("0") or a forfeit loss ("-")
      const m = line.match(/\s+\d+ [wb] (\S)\s*$/);
      expect(m, line).not.toBeNull();
      expect(["0", "-"]).toContain(m![1]);
    }
  });
});

describe("the standings: a double no-show gives nobody a match point", () => {
  const team = (id: string, rank: number): TeamData => ({ id, name: id, startingRank: rank, members: [] }) as unknown as TeamData;
  const settings = (scoring: Scoring): TeamTournamentSettings =>
    ({ pairingsAccordingTo: scoring, matchPointsForBye: 0, pointsForBye: 1, boardCount: 4, rrMode: "standard", type: "SWISS_TEAM" }) as unknown as TeamTournamentSettings;
  const tp = (h: string, a: string, hs: number, as: number) =>
    ({ homeTeamId: h, awayTeamId: a, homeScore: hs, awayScore: as, boardPairings: [] }) as unknown as TeamRoundData["teamPairings"][number];

  it.each(["MATCH_POINTS_2_1_0", "GAME_POINTS_3_1_0", "GAME_POINTS_1_HALF_0"] as const)(
    "%s: 0–0 → 0 MP and 0 BP each; the opponent record says 0 MP",
    (scoring) => {
      const ctx = buildTeamContext([team("A", 1), team("B", 2)], [{ roundNumber: 1, teamPairings: [tp("A", "B", 0, 0)] }], settings(scoring));
      expect(ctx.teamMatchPoints.get("A")).toBe(0);
      expect(ctx.teamMatchPoints.get("B")).toBe(0);
      expect(ctx.teamGamePoints.get("A")).toBe(0);
      expect(ctx.teamOpponents.get("A")?.[0]?.matchPoints).toBe(0);
      expect(ctx.teamOpponents.get("B")?.[0]?.matchPoints).toBe(0);
    },
  );

  it("2–2 stays a draw: 1 MP each under 2-1-0", () => {
    const ctx = buildTeamContext([team("A", 1), team("B", 2)], [{ roundNumber: 1, teamPairings: [tp("A", "B", 2, 2)] }], settings("MATCH_POINTS_2_1_0"));
    expect([ctx.teamMatchPoints.get("A"), ctx.teamMatchPoints.get("B")]).toEqual([1, 1]);
  });

  it("two rounds: a draw then a 0–0 → 1 MP each (only the draw counts)", () => {
    const ctx = buildTeamContext(
      [team("A", 1), team("B", 2)],
      [
        { roundNumber: 1, teamPairings: [tp("A", "B", 2, 2)] },
        { roundNumber: 2, teamPairings: [tp("B", "A", 0, 0)] },
      ],
      settings("MATCH_POINTS_2_1_0"),
    );
    expect([ctx.teamMatchPoints.get("A"), ctx.teamMatchPoints.get("B")]).toEqual([1, 1]);
  });
});

// ─── 2. manual team order ───────────────────────────────────────────────────

describe("manualTeamOrderProblem — every team exactly once", () => {
  const ids = ["a", "b", "c"];
  it("a complete order in any arrangement is fine", () => {
    expect(manualTeamOrderProblem(["c", "a", "b"], ids)).toBeNull();
    expect(manualTeamOrderProblem(["a", "b", "c"], ids)).toBeNull();
  });
  it("a team left out → missing, naming every left-out team in tournament order", () => {
    expect(manualTeamOrderProblem(["b"], ids)).toEqual({ code: "manualTeamOrderMissingTeams", teamIds: ["a", "c"] });
  });
  it("an empty order → every team missing", () => {
    expect(manualTeamOrderProblem([], ids)).toEqual({ code: "manualTeamOrderMissingTeams", teamIds: ids });
  });
  it("a team twice → duplicate (before missing)", () => {
    expect(manualTeamOrderProblem(["a", "a"], ids)).toEqual({ code: "manualTeamOrderDuplicate", teamId: "a" });
  });
  it("an unknown id → unknown team", () => {
    expect(manualTeamOrderProblem(["a", "b", "c", "x"], ids)).toEqual({ code: "manualTeamOrderUnknownTeam", teamId: "x" });
  });
  it("a tournament without teams accepts only the empty order", () => {
    expect(manualTeamOrderProblem([], [])).toBeNull();
    expect(manualTeamOrderProblem(["a"], [])).toEqual({ code: "manualTeamOrderUnknownTeam", teamId: "a" });
  });
});

describe("sortTeams manual — an unlisted team goes last, in its previous order", () => {
  const t = (id: string): TeamForSort => ({ id, name: id.toUpperCase(), members: [] });
  const sorted = (teams: string[], order: string[]) =>
    sortTeams(teams.map(t), "manual", "NATIONAL_RATING", order).map((x) => x.id);

  it("one newcomer is the last seed, never seed 1", () => {
    expect(sorted(["a", "b", "new"], ["b", "a"])).toEqual(["b", "a", "new"]);
    expect(sorted(["new", "a", "b"], ["b", "a"])).toEqual(["b", "a", "new"]);
  });
  it("two newcomers keep their relative order behind the listed teams", () => {
    expect(sorted(["n2", "a", "n1", "b"], ["b", "a"])).toEqual(["b", "a", "n2", "n1"]);
  });
  it("a duplicated id counts at its first place", () => {
    expect(sorted(["a", "b", "c"], ["c", "a", "c", "b"])).toEqual(["c", "a", "b"]);
  });
  it("an id that is no team is ignored", () => {
    expect(sorted(["a", "b"], ["zz", "b", "a"])).toEqual(["b", "a"]);
  });
  it("without an order the input order stays", () => {
    expect(sortTeams([t("b"), t("a")], "manual", "NATIONAL_RATING").map((x) => x.id)).toEqual(["b", "a"]);
  });
});

// ─── 3. the seating order counts a bye as the engine does ───────────────────

describe("cumulativeTeamDisplayScores — a bye is worth the engine's bye score", () => {
  const byeRound = (homeId: string | null, awayId: string | null) => ({
    teamPairings: [{ homeTeamId: homeId, awayTeamId: awayId, homeScore: 4, awayScore: 0 }],
  });

  it.each([
    [0, 0],
    [0.5, 0.5],
    [1, 1],
  ])("home-side bye with byeScore %s → %s", (byeScore, expected) => {
    expect(cumulativeTeamDisplayScores([byeRound("A", null)], ["A"], byeScore).get("A")).toBe(expected);
  });

  it("away-side bye counts the same", () => {
    expect(cumulativeTeamDisplayScores([byeRound(null, "A")], ["A"], 0.5).get("A")).toBe(0.5);
  });

  it("no byeScore given: a bye is a won match (the old callers)", () => {
    expect(cumulativeTeamDisplayScores([byeRound("A", null)], ["A"]).get("A")).toBe(1);
  });

  it.each([
    ["MATCH_POINTS_2_1_0", 0, 0],
    ["MATCH_POINTS_2_1_0", 1, 0.5],
    ["MATCH_POINTS_2_1_0", 2, 1],
    ["GAME_POINTS_3_1_0", 1, 0.5],
    ["GAME_POINTS_3_1_0", 3, 1],
    ["GAME_POINTS_1_HALF_0", 4, 1],
    ["GAME_POINTS_1_HALF_0", 2, 0.5],
    ["GAME_POINTS_1_HALF_0", 0, 0],
  ] as const)("%s, matchPointsForBye %s: the bye seats the team on %s", (scoring, mp, expected) => {
    const byeScore = teamByeEngineScore({ pairingsAccordingTo: scoring, matchPointsForBye: mp, boardCount: 4 });
    expect(cumulativeTeamDisplayScores([byeRound("A", null)], ["A"], byeScore).get("A")).toBe(expected);
  });

  it("a 0–0 adds nothing to either team; a 2–2 adds ½ to both", () => {
    const rounds = [
      { teamPairings: [{ homeTeamId: "A", awayTeamId: "B", homeScore: 0, awayScore: 0 }] },
      { teamPairings: [{ homeTeamId: "C", awayTeamId: "D", homeScore: 2, awayScore: 2 }] },
    ];
    const s = cumulativeTeamDisplayScores(rounds, ["A", "B", "C", "D"], 1);
    expect([...s.values()]).toEqual([0, 0, 0.5, 0.5]);
  });
});

// ─── 4. the same player on two boards ───────────────────────────────────────

describe("duplicateLineupPlayer", () => {
  const m = (playerId: string, boardNumber: number) => ({ playerId, boardNumber });
  it("no duplicate → null", () => {
    expect(duplicateLineupPlayer([m("a", 1), m("b", 2)])).toBeNull();
    expect(duplicateLineupPlayer([])).toBeNull();
  });
  it("names the player and its boards, ascending", () => {
    expect(duplicateLineupPlayer([m("a", 3), m("b", 2), m("a", 1)])).toEqual({ playerId: "a", boards: [1, 3] });
  });
  it("three boards", () => {
    expect(duplicateLineupPlayer([m("a", 4), m("a", 2), m("a", 1)])).toEqual({ playerId: "a", boards: [1, 2, 4] });
  });
  it("two duplicated players → the first one listed", () => {
    expect(duplicateLineupPlayer([m("b", 1), m("a", 2), m("a", 3), m("b", 4)])).toEqual({ playerId: "b", boards: [1, 4] });
  });
  it("the same board twice for one player is still a duplicate", () => {
    expect(duplicateLineupPlayer([m("a", 1), m("a", 1)])).toEqual({ playerId: "a", boards: [1, 1] });
  });
});

// ─── 5. team knockout: third-place match and tiebreaks kept (D3.5) ──────────

describe("teamOptionPatch keeps the team knockout's third-place match (D3.5)", () => {
  it("KNOCKOUT_TEAM with a stored third-place match → kept (it is played now)", () => {
    const stored = { koBracketFormat: "SINGLE_ELIMINATION", koThirdPlaceMatch: true };
    expect(teamOptionPatch("KNOCKOUT_TEAM", stored)).toEqual({});
  });
  it("KNOCKOUT_TEAM with double elimination and a third-place match → only the format moves", () => {
    const stored = { koBracketFormat: "DOUBLE_ELIMINATION", koThirdPlaceMatch: true };
    expect(teamOptionPatch("KNOCKOUT_TEAM", stored)).toEqual({ koBracketFormat: "SINGLE_ELIMINATION" });
  });
  it("individual KNOCKOUT and RR_TEAM: nothing to move", () => {
    const stored = { koThirdPlaceMatch: true, rrMode: "standard" };
    expect(teamOptionPatch("KNOCKOUT", stored)).toEqual({});
    expect(teamOptionPatch("RR_TEAM", stored)).toEqual({});
  });
  it("the double-elimination rule is unchanged", () => {
    expect(supportsDoubleElimination("KNOCKOUT_TEAM")).toBe(false);
    expect(supportsDoubleElimination("KNOCKOUT")).toBe(true);
  });
});

// ─── 7. the engine's team rating: the players the lineup seats ──────────────

describe("teamsToPairingInput / teamRatingMembers — withdrawn players skipped", () => {
  const m = (board: number, rating: number, active?: boolean) => ({
    boardNumber: board,
    player: { ratingNational: rating, ratingInternational: 0, ...(active === undefined ? {} : { active }) },
  });
  const rate = (members: ReturnType<typeof m>[], boards: number) =>
    teamsToPairingInput([{ id: "T", members }], boards, "NATIONAL_RATING")[0].rating;

  it("all active: boards 1..n averaged, the reserve ignored", () => {
    expect(rate([m(1, 2000), m(2, 1800), m(3, 1000)], 2)).toBe(1900);
  });
  it("board 1 withdrawn: boards 2 and 3 (the reserve moves up)", () => {
    expect(rate([m(1, 2400, false), m(2, 1800), m(3, 1600)], 2)).toBe(1700);
  });
  it("a withdrawn player in the middle: the next one moves up", () => {
    expect(rate([m(1, 2000), m(2, 2200, false), m(3, 1400), m(4, 1000)], 2)).toBe(1700);
  });
  it("more withdrawn than reserves: the team is rated by who can sit", () => {
    expect(rate([m(1, 2000, false), m(2, 1800), m(3, 1600, false)], 2)).toBe(1800);
  });
  it("everybody withdrawn → 0, not NaN", () => {
    expect(rate([m(1, 2000, false), m(2, 1800, false)], 2)).toBe(0);
  });
  it("active: true is active; a missing flag is active", () => {
    expect(rate([m(1, 2000, true), m(2, 1800)], 2)).toBe(1900);
  });
  it("members out of board order are taken in board order", () => {
    expect(rate([m(3, 1000), m(1, 2000), m(2, 1800)], 2)).toBe(1900);
  });
  it("boardCount 0 → no member → 0", () => {
    expect(rate([m(1, 2000)], 0)).toBe(0);
  });
  it("teamRatingMembers returns the seated members in board order, the input untouched", () => {
    const members = [m(2, 1800), m(1, 2000, false), m(3, 1600)];
    const copy = JSON.parse(JSON.stringify(members));
    expect(teamRatingMembers(members, 2).map((x) => x.boardNumber)).toEqual([2, 3]);
    expect(members).toEqual(copy);
  });
  it("the unrated-lottery check reads the same members", () => {
    const r = (rating: number, active?: boolean) => ({
      ratingNational: rating,
      ratingInternational: 0,
      ratingNationalAtStart: null,
      ratingInternationalAtStart: null,
      ...(active === undefined ? {} : { active }),
    });
    // board 1 rated but withdrawn, boards 2..3 unrated → unrated team
    expect(isTeamUnrated([{ boardNumber: 1, player: r(2000, false) }, { boardNumber: 2, player: r(0) }, { boardNumber: 3, player: r(0) }], 2, "NATIONAL_RATING")).toBe(true);
    // board 1 unrated but withdrawn, the reserve rated → rated
    expect(isTeamUnrated([{ boardNumber: 1, player: r(0, false) }, { boardNumber: 2, player: r(1500) }], 1, "NATIONAL_RATING")).toBe(false);
  });
});
