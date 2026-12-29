/**
 * The regulation option "a withdrawn team's matches are struck when it came to
 * fewer than X % of them" (SVW WTO § 8 (2); docs/plans/team-leagues-diff-findings.md,
 * F2): `struckWithdrawnTeams` and its effect on the team table.
 */
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { buildTeamContext } from "../team-context";
import { rankTeamStandings } from "../team-ranking";
import { struckWithdrawnTeams, withoutStruckMatches, type TeamStrikeMatch } from "../withdrawal";
import type { TeamData, TeamPairingData, TeamRoundData, TeamTournamentSettings } from "../team-types";
import { plannedMatchesPerTeam } from "../struck-teams";
import { teamBuchholz } from "../team-unplayed-rounds";
import { buildTeamProgressTable, formatTeamProgressCell, teamProgressHasStruck } from "@/lib/reports/progress";
import { buildTeamCrosstableMatrix, formatTeamCrosstableResult, teamCrosstableHasStruck } from "@/lib/reports/crosstable";
import { teamCrosstableRoundsOf } from "@/lib/reports/crosstable-rounds";

const settings: TeamTournamentSettings = {
  pairingsAccordingTo: "MATCH_POINTS_2_1_0",
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 0,
  matchPointsForBye: 0,
  boardCount: 2,
};

const team = (id: string, startingRank: number, withdrawn = false): TeamData => ({
  id,
  name: id,
  shortName: null,
  startingRank,
  averageRating: 0,
  ...(withdrawn ? { withdrawn: true } : {}),
});

/** A played 2-board match: home wins both boards ("W"), or loses both ("L"). */
function played(home: string, away: string, outcome: "W" | "L"): TeamPairingData {
  const result: GameResult = outcome === "W" ? "WHITE_WIN" : "BLACK_WIN";
  return {
    homeTeamId: home,
    awayTeamId: away,
    homeScore: outcome === "W" ? 2 : 0,
    awayScore: outcome === "W" ? 0 : 2,
    boardPairings: [1, 2].map((boardNumber) => ({
      boardNumber,
      whitePlayerId: `${home}${boardNumber}`,
      blackPlayerId: `${away}${boardNumber}`,
      result,
      whiteIsHome: true,
    })),
  };
}

/** The away team did not come: the home players win against empty seats. */
function noShow(home: string, away: string): TeamPairingData {
  return {
    homeTeamId: home,
    awayTeamId: away,
    homeScore: 2,
    awayScore: 0,
    boardPairings: [1, 2].map((boardNumber) => ({
      boardNumber,
      whitePlayerId: `${home}${boardNumber}`,
      blackPlayerId: null,
      result: "WHITE_WIN_FORFEIT" as const,
      whiteIsHome: true,
    })),
  };
}

const done = (tp: TeamPairingData): TeamStrikeMatch => ({ ...tp, completed: true });

describe("struckWithdrawnTeams", () => {
  it("strikes a withdrawn team that came to fewer than the threshold of its matches", () => {
    // W came to 1 of 4 (25 %).
    const matches = [done(played("W", "A", "L")), done(noShow("B", "W")), done(noShow("C", "W")), done(noShow("D", "W"))];
    expect([...struckWithdrawnTeams(["W"], matches, 50)]).toEqual(["W"]);
    expect([...struckWithdrawnTeams(["W"], matches, 25)]).toEqual([]);
  });

  it("at the threshold or above the team is not struck (the withdrawal rule applies)", () => {
    const matches = [done(played("W", "A", "L")), done(played("B", "W", "W")), done(noShow("C", "W")), done(noShow("D", "W"))];
    expect([...struckWithdrawnTeams(["W"], matches, 50)]).toEqual([]);
  });

  it("counts scheduled matches not reached as not come to; byes do not count", () => {
    const later = (tp: TeamPairingData): TeamStrikeMatch => ({ ...tp, completed: false });
    const bye: TeamStrikeMatch = { homeTeamId: "W", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [], completed: true };
    const matches = [done(played("W", "A", "W")), bye, later(played("B", "W", "W")), later(played("C", "W", "W"))];
    // 1 of 3 matches.
    expect([...struckWithdrawnTeams(["W"], matches, 50)]).toEqual(["W"]);
  });

  it("off without a threshold; a team without matches is not struck", () => {
    const matches = [done(noShow("A", "W"))];
    expect(struckWithdrawnTeams(["W"], matches, null).size).toBe(0);
    expect(struckWithdrawnTeams(["W"], matches, 0).size).toBe(0);
    expect(struckWithdrawnTeams(["X"], matches, 50).size).toBe(0);
  });

  it("leaves the struck team's matches and byes out of the rounds", () => {
    const rounds = [{ teamPairings: [played("A", "B", "W"), noShow("C", "W")] }, { teamPairings: [{ homeTeamId: "W", awayTeamId: null, homeScore: 0, awayScore: 0, boardPairings: [] }] }];
    const kept = withoutStruckMatches(rounds, new Set(["W"]));
    expect(kept.map((r) => r.teamPairings.map((tp) => tp.homeTeamId))).toEqual([["A"], []]);
    expect(withoutStruckMatches(rounds, new Set())).toEqual(rounds);
  });
});

describe("the team table with struck matches", () => {
  // W withdrew after not coming to two matches (rounds 1 and 2).
  const teams = [team("A", 1), team("B", 2), team("C", 3), team("W", 4, true)];
  const rounds: TeamRoundData[] = [
    { roundNumber: 1, scheduled: true, teamPairings: [noShow("A", "W"), played("B", "C", "W")] },
    { roundNumber: 2, scheduled: true, teamPairings: [noShow("C", "W"), played("A", "B", "L")] },
  ];

  it("off: the opponents keep their forfeit wins", () => {
    const ctx = buildTeamContext(teams, rounds, settings);
    expect(ctx.teamMatchPoints.get("A")).toBe(2);
    expect(ctx.teamMatchPoints.get("C")).toBe(2);
  });

  it("on: the matches against the struck team leave the table, it shows 0", () => {
    const struck = struckWithdrawnTeams(["W"], rounds.flatMap((r) => r.teamPairings.map(done)), 50);
    const ctx = buildTeamContext(teams, rounds, settings, undefined, { struckTeamIds: struck });
    const table = rankTeamStandings(ctx, teams, [{ tiebreakType: "TEAM_GAME_POINTS" }]).rows;
    expect(table.map((r) => [r.teamId, r.matchPoints, r.gamePoints])).toEqual([
      ["B", 4, 4],
      ["A", 0, 0],
      ["C", 0, 0],
      ["W", 0, 0],
    ]);
  });
});

describe("struckWithdrawnTeams: the table's round and the planned matches (review finding 7)", () => {
  const at = (roundNumber: number, tp: TeamPairingData, completed = true): TeamStrikeMatch => ({ ...tp, completed, roundNumber });
  // W came to rounds 1–5 of 7, then withdrew (no-shows in 6 and 7).
  const season = [
    at(1, played("W", "A", "L")),
    at(2, played("B", "W", "W")),
    at(3, played("W", "C", "W")),
    at(4, played("D", "W", "L")),
    at(5, played("W", "E", "L")),
    at(6, noShow("F", "W")),
    at(7, noShow("G", "W")),
  ];

  it("the full table strikes at 75 %; the table after round 2 does not (W still came after it)", () => {
    expect([...struckWithdrawnTeams(["W"], season, 75)]).toEqual(["W"]);
    expect([...struckWithdrawnTeams(["W"], season, 75, { upToRound: 2 })]).toEqual([]);
    expect([...struckWithdrawnTeams(["W"], season, 75, { upToRound: 4 })]).toEqual([]);
    // Without a stored withdrawal round, its last appearance (round 5) dates it.
    expect([...struckWithdrawnTeams(["W"], season, 75, { upToRound: 5 })]).toEqual(["W"]);
  });

  it("exactly the threshold keeps the team (3 of 6 at 50 %)", () => {
    const six = [at(1, played("W", "A", "W")), at(2, played("W", "B", "W")), at(3, played("W", "C", "W")), at(4, noShow("D", "W")), at(5, noShow("E", "W")), at(6, noShow("F", "W"))];
    expect(struckWithdrawnTeams(["W"], six, 50).size).toBe(0);
    expect(struckWithdrawnTeams(["W"], six, 51).size).toBe(1);
  });

  it("a schedule not written in one go: the planned matches are the denominator", () => {
    // A manual round robin / team Swiss: only rounds 1 and 2 exist; W came to 1.
    const twoRounds = [at(1, played("W", "A", "W")), at(2, noShow("B", "W"))];
    expect(struckWithdrawnTeams(["W"], twoRounds, 50).size).toBe(0);
    expect([...struckWithdrawnTeams(["W"], twoRounds, 50, { plannedMatches: 5 })]).toEqual(["W"]);
  });

  it("plannedMatchesPerTeam: a single and a double round robin, a team Swiss", () => {
    expect(plannedMatchesPerTeam({ type: "RR_TEAM", rounds: 3, replays: 1 }, 4)).toBe(3);
    expect(plannedMatchesPerTeam({ type: "RR_TEAM", rounds: 6, replays: 2 }, 4)).toBe(6);
    expect(plannedMatchesPerTeam({ type: "RR_TEAM", rounds: 5, replays: 1 }, 5)).toBe(4);
    expect(plannedMatchesPerTeam({ type: "SWISS_TEAM", rounds: 7, replays: 1 }, 20)).toBe(7);
    expect(plannedMatchesPerTeam({ type: "KNOCKOUT_TEAM", rounds: 3, replays: 1 }, 8)).toBeUndefined();
  });

  it("a double round robin with the return leg played: 4 of 6 at 75 % is struck, 5 of 6 is not", () => {
    const legs = (cameTo: number) =>
      [1, 2, 3, 4, 5, 6].map((r) => at(r, r <= cameTo ? played("W", `O${r % 3}`, "W") : noShow(`O${r % 3}`, "W")));
    expect(struckWithdrawnTeams(["W"], legs(4), 75).size).toBe(1);
    expect(struckWithdrawnTeams(["W"], legs(5), 75).size).toBe(0);
  });
});

describe("struck matches in a team Swiss: no requested bye for the opponent (review finding 8)", () => {
  // Round 1: A met W (struck), B beat C. Round 2: A beat B, C met W (struck).
  const teams = [team("A", 1), team("B", 2), team("C", 3), team("W", 4, true)];
  const rounds: TeamRoundData[] = [
    { roundNumber: 1, teamPairings: [noShow("A", "W"), played("B", "C", "W")] },
    { roundNumber: 2, teamPairings: [played("A", "B", "W"), noShow("C", "W")] },
  ];
  it("the opponent's struck round adds no dummy to its Buchholz", () => {
    const ctx = buildTeamContext(teams, rounds, settings, undefined, { struckTeamIds: new Set(["W"]) });
    // A: one real opponent (B, 2 MP); no dummy for round 1.
    expect(teamBuchholz(ctx, "A")).toBe(2);
    // C: one real opponent (B); round 2 is no unplayed round.
    expect(teamBuchholz(ctx, "C")).toBe(2);
    expect(ctx.struckRounds?.get("A")).toEqual(new Set([1]));
  });
});

describe("every surface reads the struck set (review finding 3)", () => {
  // W came to round 1 only (1 of 3): struck at 50 %.
  const teams = [team("A", 1), team("B", 2), team("C", 3), team("W", 4, true)];
  const rounds: TeamRoundData[] = [
    { roundNumber: 1, scheduled: true, teamPairings: [played("W", "A", "W"), played("B", "C", "W")] },
    { roundNumber: 2, scheduled: true, teamPairings: [noShow("B", "W"), played("A", "C", "W")] },
    { roundNumber: 3, scheduled: true, teamPairings: [noShow("C", "W"), played("A", "B", "L")] },
  ];
  const struck = struckWithdrawnTeams(["W"], rounds.flatMap((r) => r.teamPairings.map((tp) => ({ ...tp, completed: true }))), 50);

  it("the progress table's totals equal the standings' with the option on; the struck cells are marked", () => {
    expect([...struck]).toEqual(["W"]);
    const ctx = buildTeamContext(teams, rounds, settings, undefined, { struckTeamIds: struck });
    const standings = rankTeamStandings(ctx, teams, [{ tiebreakType: "TEAM_GAME_POINTS" }]).rows;
    const progress = buildTeamProgressTable(
      standings.map((r) => ({ teamId: r.teamId, name: r.name, rank: r.rank, matchPoints: r.matchPoints, gamePoints: r.gamePoints, withdrawn: r.withdrawn })),
      rounds,
      { ...settings, struckTeamIds: struck },
    );
    for (const row of progress.rows) {
      const last = row.cells[row.cells.length - 1];
      expect([row.teamId, last.cumulativeMatchPoints, last.cumulativeGamePoints]).toEqual([row.teamId, row.matchPoints, row.gamePoints]);
    }
    const a = progress.rows.find((r) => r.teamId === "A")!;
    expect(a.cells.map((c) => [c.struck ?? false, c.matchPoints])).toEqual([[true, 0], [false, 2], [false, 0]]);
    expect(formatTeamProgressCell(a.cells[0])).toMatch(/^\(.*\)$/);
    expect(teamProgressHasStruck(progress)).toBe(true);
  });

  it("the crosstable marks the struck matches, on both sides", () => {
    const rows = buildTeamCrosstableMatrix(
      teams.map((t) => ({ teamId: t.id, name: t.name, rank: t.startingRank, matchPoints: 0, gamePoints: 0 })),
      teamCrosstableRoundsOf(rounds, struck),
    );
    const cell = (from: string, to: number) => rows.find((r) => r.teamId === from)!.cells[to]!.results;
    expect(cell("A", 3)).toEqual([{ homeScore: 0, awayScore: 2, roundNumber: 1, struck: true }]);
    expect(cell("W", 0)).toEqual([{ homeScore: 2, awayScore: 0, roundNumber: 1, struck: true }]);
    expect(cell("A", 2)[0].struck).toBeUndefined();
    expect(teamCrosstableHasStruck(rows)).toBe(true);
    expect(formatTeamCrosstableResult(cell("A", 3)[0], String)).toBe("(0-2)");
  });
});
