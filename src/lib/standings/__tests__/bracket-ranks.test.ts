import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: { tournament: { findUnique: vi.fn() }, stage: { findUnique: vi.fn() } },
}));
vi.mock("@/lib/knockout/ko-calculator", () => ({
  calculateKoStandings: vi.fn(),
  calculateTeamKoStandings: vi.fn(),
}));
const rankStage = vi.fn();
vi.mock("@/lib/stages/registry", () => ({ getStageEngine: vi.fn(() => ({ rankStage })) }));
vi.mock("@/lib/stages/active-stage", () => ({ loadStageContext: vi.fn(async () => ({})) }));

import { db } from "@/lib/db";
import { calculateKoStandings, calculateTeamKoStandings } from "@/lib/knockout/ko-calculator";
import { loadBracketRanks, rankRowsByBracket, rankStandingsByBracket } from "../bracket-ranks";

const ko = (entries: [string, number][]) => ({
  entries: entries.map(([playerId, rank]) => ({ playerId, rank, playerName: playerId, eliminatedInRound: null })),
  isComplete: true,
});

beforeEach(() => vi.clearAllMocks());

describe("loadBracketRanks (F-A8)", () => {
  it.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"])("%s: no bracket, the score ranking stays", async (system) => {
    expect(await loadBracketRanks("t1", system)).toBeNull();
    expect(calculateKoStandings).not.toHaveBeenCalled();
  });

  it("KNOCKOUT: the knockout standings, scoped to the stage and the round asked for", async () => {
    vi.mocked(calculateKoStandings).mockResolvedValue(ko([["p1", 1], ["p2", 2]]));
    const ranks = await loadBracketRanks("t1", "KNOCKOUT", { stageId: "s1", upToRound: 4 });
    expect([...ranks!]).toEqual([["p1", 1], ["p2", 2]]);
    expect(calculateKoStandings).toHaveBeenCalledWith("t1", { stageId: "s1", upToRound: 4 });
  });

  it("KNOCKOUT_TEAM: the team knockout standings", async () => {
    vi.mocked(calculateTeamKoStandings).mockResolvedValue(ko([["T1", 1]]));
    expect([...(await loadBracketRanks("t1", "KNOCKOUT_TEAM"))!]).toEqual([["T1", 1]]);
    expect(calculateKoStandings).not.toHaveBeenCalled();
  });

  it("PLACEMENT_BRACKET stage: its engine's ranking", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ id: "t1" } as never);
    vi.mocked(db.stage.findUnique).mockResolvedValue({ id: "s2", pairingSystem: "PLACEMENT_BRACKET" } as never);
    rankStage.mockResolvedValue([{ playerId: "p3", rank: 1 }, { playerId: "p4", rank: 2 }]);
    expect([...(await loadBracketRanks("t1", "PLACEMENT_BRACKET", { stageId: "s2" }))!]).toEqual([["p3", 1], ["p4", 2]]);
  });
});

describe("rankRowsByBracket (F-A8)", () => {
  const rows = [
    { rank: 1, playerId: "runnerUp", score: 5 },
    { rank: 2, playerId: "champion", score: 4.5 },
    { rank: 3, playerId: "semiA", score: 3 },
    { rank: 3, playerId: "neverPlayed", score: 0 },
    { rank: 5, playerId: "semiB", score: 2 },
  ];

  it("ranks and orders the score rows by the bracket; rows of one rank keep the score order", () => {
    const ranks = new Map([["champion", 1], ["runnerUp", 2], ["semiB", 3], ["semiA", 3]]);
    expect(rankRowsByBracket(rows, (r) => r.playerId, ranks).map((r) => [r.playerId, r.rank, r.score])).toEqual([
      ["champion", 1, 4.5],
      ["runnerUp", 2, 5],
      ["semiA", 3, 3],
      ["semiB", 3, 2],
      ["neverPlayed", 5, 0],
    ]);
  });

  it("does not touch the rows it gets", () => {
    rankRowsByBracket(rows, (r) => r.playerId, new Map([["champion", 1]]));
    expect(rows[1].rank).toBe(2);
  });
});

describe("rankStandingsByBracket (F-B6: the reports page, Excel, the public crosstable)", () => {
  const standings = {
    rows: [
      { rank: 1, playerId: "runnerUp", score: 5 },
      { rank: 2, playerId: "champion", score: 4.5 },
    ],
    tiebreakColumns: ["BH"],
  };

  it.each(["SWISS", "ROUND_ROBIN", "WAM", "SWISS_TEAM", "RR_TEAM"])("%s: the score table itself, no bracket query", async (system) => {
    expect(await rankStandingsByBracket(standings, "t1", system)).toBe(standings);
    expect(calculateKoStandings).not.toHaveBeenCalled();
    expect(calculateTeamKoStandings).not.toHaveBeenCalled();
  });

  it("KNOCKOUT: the score table's rows ranked by the bracket, up to the round asked for", async () => {
    vi.mocked(calculateKoStandings).mockResolvedValue(ko([["champion", 1], ["runnerUp", 2]]));
    const ranked = await rankStandingsByBracket(standings, "t1", "KNOCKOUT", { upToRound: 3 });
    expect(ranked.rows.map((r) => [r.playerId, r.rank])).toEqual([["champion", 1], ["runnerUp", 2]]);
    expect(ranked.tiebreakColumns).toEqual(["BH"]);
    expect(calculateKoStandings).toHaveBeenCalledWith("t1", { upToRound: 3 });
  });

  it("KNOCKOUT_TEAM: team rows matched by their team id", async () => {
    vi.mocked(calculateTeamKoStandings).mockResolvedValue(ko([["T2", 1], ["T1", 2]]));
    const teams = { rows: [{ rank: 1, teamId: "T1" }, { rank: 2, teamId: "T2" }] };
    const ranked = await rankStandingsByBracket(teams, "t1", "KNOCKOUT_TEAM");
    expect(ranked.rows.map((r) => [r.teamId, r.rank])).toEqual([["T2", 1], ["T1", 2]]);
  });
});
