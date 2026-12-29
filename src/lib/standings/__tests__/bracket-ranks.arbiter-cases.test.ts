import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Arbiter-view cases for the bracket ranking put on a score table
 * (`standings/bracket-ranks.ts`): the champion first even with fewer points,
 * semi-final losers sharing 3rd, an entrant the bracket never saw last.
 * The ranks come from the module doc ("a row the bracket does not know goes
 * last, behind every ranked one; rows of one rank keep their order").
 */

vi.mock("@/lib/db", () => ({
  db: { tournament: { findUnique: vi.fn() }, stage: { findUnique: vi.fn() } },
}));
vi.mock("@/lib/knockout/ko-calculator", () => ({
  calculateKoStandings: vi.fn(),
  calculateTeamKoStandings: vi.fn(),
}));
const rankStage = vi.fn();
vi.mock("@/lib/stages/registry", () => ({ getStageEngine: vi.fn(() => ({ rankStage })) }));
vi.mock("@/lib/stages/active-stage", () => ({ loadStageContext: vi.fn(async () => ({ ctx: true })) }));

import { db } from "@/lib/db";
import { calculateKoStandings, calculateTeamKoStandings } from "@/lib/knockout/ko-calculator";
import { getStageEngine } from "@/lib/stages/registry";
import { loadStageContext } from "@/lib/stages/active-stage";
import { loadBracketRanks, rankRowsByBracket, rankStandingsByBracket } from "../bracket-ranks";

const ko = (entries: [string, number][]) => ({
  entries: entries.map(([playerId, rank]) => ({ playerId, rank, playerName: playerId, eliminatedInRound: null })),
  isComplete: false,
});

beforeEach(() => vi.clearAllMocks());

type Row = { rank: number; id: string; score: number };
const rows = (...spec: [string, number][]): Row[] => spec.map(([id, score], i) => ({ id, score, rank: i + 1 }));
const view = (out: Row[]) => out.map((r) => [r.id, r.rank]);

describe("rankRowsByBracket — the score rows in bracket order", () => {
  it("the champion with fewer points than the runner-up is listed first", () => {
    const out = rankRowsByBracket(rows(["runnerUp", 4], ["champion", 3.5]), (r) => r.id, new Map([["champion", 1], ["runnerUp", 2]]));
    expect(view(out)).toEqual([
      ["champion", 1],
      ["runnerUp", 2],
    ]);
  });

  it("8 players, no third-place match: 1, 2, 3, 3, 5, 5, 5, 5", () => {
    const ranks = new Map([
      ["a", 1], ["b", 2], ["c", 3], ["d", 3], ["e", 5], ["f", 5], ["g", 5], ["h", 5],
    ]);
    const score = rows(["h", 0], ["g", 0], ["f", 0], ["e", 0], ["d", 1], ["c", 1], ["b", 2], ["a", 3]);
    const out = rankRowsByBracket(score, (r) => r.id, ranks);
    expect(out.map((r) => r.rank)).toEqual([1, 2, 3, 3, 5, 5, 5, 5]);
    // Rows of one rank keep the score order (h before g …).
    expect(out.slice(4).map((r) => r.id)).toEqual(["h", "g", "f", "e"]);
    expect(out.slice(2, 4).map((r) => r.id)).toEqual(["d", "c"]);
  });

  it("a played third-place match splits 3 and 4", () => {
    const out = rankRowsByBracket(
      rows(["a", 3], ["b", 2], ["d", 2], ["c", 1]),
      (r) => r.id,
      new Map([["a", 1], ["b", 2], ["c", 3], ["d", 4]]),
    );
    expect(view(out)).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 3],
      ["d", 4],
    ]);
  });

  it("before any result every bracket entrant shares rank 1", () => {
    const out = rankRowsByBracket(rows(["a", 0], ["b", 0], ["c", 0]), (r) => r.id, new Map([["a", 1], ["b", 1], ["c", 1]]));
    expect(out.map((r) => r.rank)).toEqual([1, 1, 1]);
    expect(out.map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("a late entrant the bracket never saw goes last, rank = ranked rows + 1", () => {
    const out = rankRowsByBracket(
      rows(["late", 0], ["a", 1], ["b", 0]),
      (r) => r.id,
      new Map([["a", 1], ["b", 2]]),
    );
    expect(view(out)).toEqual([
      ["a", 1],
      ["b", 2],
      ["late", 3],
    ]);
  });

  it("two unknown rows share the rank after the bracket", () => {
    const out = rankRowsByBracket(rows(["x", 0], ["a", 1], ["y", 0]), (r) => r.id, new Map([["a", 1]]));
    expect(view(out)).toEqual([
      ["a", 1],
      ["x", 2],
      ["y", 2],
    ]);
  });

  it("an empty bracket map: every row is 'unknown' and shares rank 1, in score order", () => {
    const out = rankRowsByBracket(rows(["a", 2], ["b", 1]), (r) => r.id, new Map());
    expect(view(out)).toEqual([
      ["a", 1],
      ["b", 1],
    ]);
  });

  it("an empty table stays empty", () => {
    expect(rankRowsByBracket([], (r: Row) => r.id, new Map([["a", 1]]))).toEqual([]);
  });

  it("an unknown row is never placed ahead of a ranked row, even when the bracket ranks are sparse", () => {
    // Only two of the bracket's entrants are on this table (a stage-scoped
    // table) — their ranks 1 and 5 leave a gap. The row the bracket does not
    // know must still go last, behind every ranked one.
    const out = rankRowsByBracket(
      rows(["a", 3], ["unknown", 0], ["e", 0]),
      (r) => r.id,
      new Map([["a", 1], ["e", 5]]),
    );
    expect(out.map((r) => r.id)).toEqual(["a", "e", "unknown"]);
    expect(out[2].rank).toBeGreaterThan(5);
  });

  it("the input rows are never mutated, and extra row columns survive", () => {
    const input = [
      { rank: 1, id: "b", score: 2, withdrawn: true },
      { rank: 2, id: "a", score: 1 },
    ];
    const out = rankRowsByBracket(input, (r) => r.id, new Map([["a", 1], ["b", 2]]));
    expect(input.map((r) => r.rank)).toEqual([1, 2]);
    expect(out[1]).toEqual({ rank: 2, id: "b", score: 2, withdrawn: true });
  });
});

describe("loadBracketRanks — which systems carry a bracket", () => {
  it.each([null, undefined, "", "SOMETHING_ELSE"])("an unknown system (%s) keeps the score ranking", async (system) => {
    expect(await loadBracketRanks("t1", system as string)).toBeNull();
  });

  it("KNOCKOUT with no option forwards an empty option object", async () => {
    vi.mocked(calculateKoStandings).mockResolvedValue(ko([["p1", 1]]));
    await loadBracketRanks("t1", "KNOCKOUT");
    expect(calculateKoStandings).toHaveBeenCalledWith("t1", {});
  });

  it("KNOCKOUT_TEAM forwards the stage and round", async () => {
    vi.mocked(calculateTeamKoStandings).mockResolvedValue(ko([["T1", 1], ["T2", 2]]));
    const ranks = await loadBracketRanks("t1", "KNOCKOUT_TEAM", { stageId: "ko", upToRound: 6 });
    expect(calculateTeamKoStandings).toHaveBeenCalledWith("t1", { stageId: "ko", upToRound: 6 });
    expect(ranks?.get("T2")).toBe(2);
  });

  it("a knockout without any entrant: an empty map, not null (the table keeps its rows, all unknown)", async () => {
    vi.mocked(calculateKoStandings).mockResolvedValue(ko([]));
    const ranks = await loadBracketRanks("t1", "KNOCKOUT");
    expect(ranks).toEqual(new Map());
  });

  it("PLACEMENT_BRACKET without a stage id: null, no query (it exists only as a pipeline stage)", async () => {
    expect(await loadBracketRanks("t1", "PLACEMENT_BRACKET")).toBeNull();
    expect(db.tournament.findUnique).not.toHaveBeenCalled();
  });

  it("PLACEMENT_BRACKET with a stage that no longer exists: null", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue({ id: "t1" } as never);
    vi.mocked(db.stage.findUnique).mockResolvedValue(null);
    expect(await loadBracketRanks("t1", "PLACEMENT_BRACKET", { stageId: "gone" })).toBeNull();
    expect(rankStage).not.toHaveBeenCalled();
  });

  it("PLACEMENT_BRACKET of a deleted tournament: null", async () => {
    vi.mocked(db.tournament.findUnique).mockResolvedValue(null);
    vi.mocked(db.stage.findUnique).mockResolvedValue({ id: "s", pairingSystem: "PLACEMENT_BRACKET" } as never);
    expect(await loadBracketRanks("t1", "PLACEMENT_BRACKET", { stageId: "s" })).toBeNull();
  });

  it("PLACEMENT_BRACKET: ranks every place 1..n from the stage engine, with the loaded context", async () => {
    const tournament = { id: "t1" };
    const stage = { id: "pl", pairingSystem: "PLACEMENT_BRACKET" };
    vi.mocked(db.tournament.findUnique).mockResolvedValue(tournament as never);
    vi.mocked(db.stage.findUnique).mockResolvedValue(stage as never);
    rankStage.mockResolvedValue([
      { playerId: "p1", teamId: null, rank: 1 },
      { playerId: "p2", teamId: null, rank: 2 },
      { playerId: "p3", teamId: null, rank: 3 },
      { playerId: "p4", teamId: null, rank: 4 },
    ]);
    const ranks = await loadBracketRanks("t1", "PLACEMENT_BRACKET", { stageId: "pl" });
    expect([...ranks!.values()]).toEqual([1, 2, 3, 4]);
    expect(getStageEngine).toHaveBeenCalledWith("PLACEMENT_BRACKET");
    expect(loadStageContext).toHaveBeenCalledWith(tournament, stage);
    expect(rankStage).toHaveBeenCalledWith({ ctx: true });
  });
});

describe("rankStandingsByBracket — the reports / public tables of a bracket", () => {
  it("a KNOCKOUT_TEAM table is matched by team id, never by a player id", async () => {
    vi.mocked(calculateTeamKoStandings).mockResolvedValue(ko([["T1", 2], ["T2", 1]]));
    const table = { rows: [{ rank: 1, teamId: "T1" }, { rank: 2, teamId: "T2" }] };
    const out = await rankStandingsByBracket(table, "t1", "KNOCKOUT_TEAM");
    expect(out.rows).toEqual([{ rank: 1, teamId: "T2" }, { rank: 2, teamId: "T1" }]);
  });

  it("a KNOCKOUT table keeps every other column of the result (tiebreak columns, dropped tiebreaks)", async () => {
    vi.mocked(calculateKoStandings).mockResolvedValue(ko([["p2", 1], ["p1", 2]]));
    const table = {
      rows: [{ rank: 1, playerId: "p1" }, { rank: 2, playerId: "p2" }],
      tiebreakColumns: [{ type: "BUCHHOLZ" }],
      droppedTiebreaks: ["PERFORMANCE"],
    };
    const out = await rankStandingsByBracket(table, "t1", "KNOCKOUT");
    expect(out.tiebreakColumns).toBe(table.tiebreakColumns);
    expect(out.droppedTiebreaks).toBe(table.droppedTiebreaks);
    expect(out.rows.map((r) => r.playerId)).toEqual(["p2", "p1"]);
  });

  it("an empty knockout table stays empty", async () => {
    vi.mocked(calculateKoStandings).mockResolvedValue(ko([["p1", 1]]));
    const out = await rankStandingsByBracket({ rows: [] as { rank: number; playerId: string }[] }, "t1", "KNOCKOUT");
    expect(out.rows).toEqual([]);
  });

  it("a placement stage without stage id is not reordered", async () => {
    const table = { rows: [{ rank: 1, playerId: "p1" }] };
    expect(await rankStandingsByBracket(table, "t1", "PLACEMENT_BRACKET")).toBe(table);
  });
});
