/**
 * Arbiter cases: changing who sits on a board of a team round before its
 * result is in (`validateLineupUpdates`, `editLineupTx`), and the result
 * classification of the audit / backup gate (`classifyChanges`).
 *
 * The rule: a board takes a new pair only while it has no result; the new
 * white player must be on the roster of the team that has white on that
 * board (the side recorded when it was seated), the new black player on the
 * other team's; after the change nobody sits on two boards of the match.
 */
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import {
  classifyChanges,
  lineupResultBoard,
  validateLineupUpdates,
  type LineupTeamPairing,
  type LineupUpdate,
} from "@/lib/results/validate";
import { editLineupTx } from "../lineup";
import { addMatch, addRound, fakeTx, world } from "@/lib/results/__tests__/arbiter-fake-tx";

type Board = LineupTeamPairing["boardPairings"][number];

/** Home H-1..H-6, away A-1..A-6 on the rosters; four boards, board 1 white home, alternating. */
function match(over: Partial<Record<number, Partial<Board>>> = {}, rosters = { home: 6, away: 6 }): LineupTeamPairing {
  const boards: Board[] = [1, 2, 3, 4].map((n) => {
    const homeWhite = n % 2 === 1;
    return {
      id: `b${n}`,
      boardNumber: n,
      result: "NOT_PLAYED" as GameResult,
      whitePlayerId: homeWhite ? `H-${n}` : `A-${n}`,
      blackPlayerId: homeWhite ? `A-${n}` : `H-${n}`,
      whiteIsHome: homeWhite,
      ...over[n],
    };
  });
  return {
    boardPairings: boards,
    homeTeam: { members: Array.from({ length: rosters.home }, (_, i) => ({ playerId: `H-${i + 1}` })) },
    awayTeam: { members: Array.from({ length: rosters.away }, (_, i) => ({ playerId: `A-${i + 1}` })) },
  };
}

const up = (boardPairingId: string, whitePlayerId: string, blackPlayerId: string): LineupUpdate => ({
  boardPairingId,
  whitePlayerId,
  blackPlayerId,
});

describe("validateLineupUpdates", () => {
  it.each<[string, LineupUpdate[], unknown]>([
    ["a reserve (board 5 on the roster) replaces home board 1", [up("b1", "H-5", "A-1")], null],
    ["a reserve replaces the away player on board 2 (away has white)", [up("b2", "A-5", "H-2")], null],
    ["both reserves on board 3", [up("b3", "H-5", "A-5")], null],
    ["board 1 and board 3 swap their home players", [up("b1", "H-3", "A-1"), up("b3", "H-1", "A-3")], null],
    ["colours turned on a home-white board: white must stay home", [up("b1", "A-1", "H-1")], { code: "playerNotInHomeTeam", params: { playerId: "A-1" } }],
    ["colours turned on an away-white board: white must stay away", [up("b2", "H-2", "A-2")], { code: "playerNotInAwayTeam", params: { playerId: "H-2" } }],
    ["a player of a third team on white", [up("b1", "X-1", "A-1")], { code: "playerNotInHomeTeam", params: { playerId: "X-1" } }],
    ["a player of a third team on black", [up("b1", "H-1", "X-1")], { code: "playerNotInAwayTeam", params: { playerId: "X-1" } }],
    ["the same home player on both colours", [up("b1", "H-1", "H-1")], { code: "playerNotInAwayTeam", params: { playerId: "H-1" } }],
    ["board 2's home player moved to board 4 without a replacement on board 2", [up("b4", "A-4", "H-2")], { code: "duplicatePlayerOnBoards" }],
    ["one reserve on two boards", [up("b1", "H-5", "A-1"), up("b3", "H-5", "A-3")], { code: "duplicatePlayerOnBoards" }],
    ["a board that is not in the round", [up("zz", "H-1", "A-1")], { code: "boardPairingNotInRound", params: { boardPairingId: "zz" } }],
  ])("%s", (_label, updates, expected) => {
    expect(validateLineupUpdates([match()], updates)).toEqual(expected);
  });

  it.each<GameResult>(["WHITE_WIN", "DRAW", "DOUBLE_FORFEIT", "BLACK_WIN_FORFEIT", "WHITE_WIN_FORFEIT"])(
    "a board with a result (%s) keeps its pair",
    (result) => {
      expect(validateLineupUpdates([match({ 2: { result } })], [up("b2", "A-5", "H-2")])).toEqual({
        code: "cannotChangeLineupAfterResult",
      });
    },
  );

  it("a board one side could not staff (forfeit win written at pairing) cannot be re-seated", () => {
    const tp = match({ 4: { whitePlayerId: "H-4", blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: true } });
    expect(validateLineupUpdates([tp], [up("b4", "H-4", "A-4")])).toEqual({ code: "cannotChangeLineupAfterResult" });
  });

  it("the recorded side wins over the rosters: board 1 recorded away-white after a roster move", () => {
    // A-1 was seated as white for the away team, then moved to the home roster.
    const tp = match({ 1: { whitePlayerId: "A-1", blackPlayerId: "H-1", whiteIsHome: false } });
    tp.homeTeam = { members: [...tp.homeTeam.members, { playerId: "A-1" }] };
    expect(validateLineupUpdates([tp], [up("b1", "A-5", "H-1")])).toBeNull();
    expect(validateLineupUpdates([tp], [up("b1", "H-5", "A-5")])).toEqual({ code: "playerNotInAwayTeam", params: { playerId: "H-5" } });
  });

  it("without a recorded side the rosters decide which team has white", () => {
    const tp = match({ 2: { whiteIsHome: null } });
    expect(validateLineupUpdates([tp], [up("b2", "A-6", "H-6")])).toBeNull();
    expect(validateLineupUpdates([tp], [up("b2", "H-6", "A-6")])).toEqual({ code: "playerNotInAwayTeam", params: { playerId: "H-6" } });
  });

  it("a bye match has no away roster: nobody can sit on black", () => {
    const tp: LineupTeamPairing = { ...match(), awayTeam: null };
    expect(validateLineupUpdates([tp], [up("b1", "H-1", "A-1")])).toEqual({ code: "playerNotInAwayTeam", params: { playerId: "A-1" } });
  });

  it("the same board twice in one request: the state written (the last update) is checked for duplicates", () => {
    // The writer applies both updates in order; board 1 ends with H-3, who
    // also sits on board 3.
    const updates = [up("b1", "H-5", "A-1"), up("b1", "H-3", "A-1")];
    expect(validateLineupUpdates([match()], updates)).toEqual({ code: "duplicatePlayerOnBoards" });
  });

  it("the same board twice, the last update clean: accepted", () => {
    expect(validateLineupUpdates([match()], [up("b1", "H-3", "A-1"), up("b1", "H-5", "A-1")])).toBeNull();
  });
});

describe("lineupResultBoard — the board the LINEUP_AFTER_RESULT block names", () => {
  it.each<[string, Partial<Record<number, Partial<Board>>>, LineupUpdate[], number | null]>([
    ["the only played board", { 3: { result: "DRAW" } }, [up("b3", "H-5", "A-3")], 3],
    ["first in request order, not in board order", { 1: { result: "DRAW" }, 4: { result: "DRAW" } }, [up("b4", "A-4", "H-5"), up("b1", "H-5", "A-1")], 4],
    ["no board number recorded", { 2: { result: "DRAW", boardNumber: undefined } }, [up("b2", "A-5", "H-2")], null],
    ["no played board updated", { 2: { result: "DRAW" } }, [up("b1", "H-5", "A-1")], null],
  ])("%s", (_l, over, updates, expected) => {
    expect(lineupResultBoard([match(over)], updates)).toBe(expected);
  });
});

describe("editLineupTx on a team round", () => {
  function round(status: "PAIRED" | "IN_PROGRESS" | "COMPLETED" = "PAIRED") {
    const w = world("SWISS_TEAM");
    const r = addRound(w, 4, { status });
    addMatch(w, r, "m1", "H", "A", 4);
    w.members.H.push("H-5");
    return { w, r };
  }

  it("a reserve comes in on board 3: written", async () => {
    const { w, r } = round();
    expect(await editLineupTx(fakeTx(w), { roundId: r.id, roundNumber: 4, boardPlayerUpdates: [up("m1-b3", "H-5", "A-3")] })).toEqual({ ok: true });
    expect(w.boards.find((b) => b.id === "m1-b3")).toMatchObject({ whitePlayerId: "H-5", blackPlayerId: "A-3" });
  });

  it("a board whose result came in meanwhile: the explained block names it and points at result entry", async () => {
    const { w, r } = round("IN_PROGRESS");
    w.boards.find((b) => b.id === "m1-b3")!.result = "DRAW";
    const out = await editLineupTx(fakeTx(w), { roundId: r.id, roundNumber: 4, boardPlayerUpdates: [up("m1-b3", "H-5", "A-3")] });
    expect(out).toEqual({
      ok: false,
      code: "BLOCKED",
      block: {
        code: "LINEUP_AFTER_RESULT",
        error: { ns: "tournamentApi", key: "cannotChangeLineupAfterResult" },
        params: { board: 3 },
        workaroundParams: { enterResults: { roundNumber: 4 } },
      },
    });
    expect(w.boards.find((b) => b.id === "m1-b3")!.whitePlayerId).toBe("H-3");
  });

  it("a completed round refuses any lineup change", async () => {
    const { w, r } = round("COMPLETED");
    expect(await editLineupTx(fakeTx(w), { roundId: r.id, roundNumber: 4, boardPlayerUpdates: [up("m1-b1", "H-5", "A-1")] })).toEqual({
      ok: false,
      code: "ROUND_COMPLETED",
    });
  });

  it("a duplicate is the plain 400, nothing written", async () => {
    const { w, r } = round();
    const out = await editLineupTx(fakeTx(w), { roundId: r.id, roundNumber: 4, boardPlayerUpdates: [up("m1-b1", "H-3", "A-1")] });
    expect(out).toEqual({ ok: false, code: "INVALID", error: { code: "duplicatePlayerOnBoards" } });
    expect(w.log).not.toContain("boardPairing.update");
  });
});

describe("classifyChanges — what counts as overriding an entered result", () => {
  it.each<[GameResult | undefined, GameResult, boolean]>([
    [undefined, "WHITE_WIN", false],
    ["NOT_PLAYED", "DRAW", false],
    ["NOT_PLAYED", "NOT_PLAYED", false],
    ["DRAW", "DRAW", false],
    ["WHITE_WIN", "WHITE_WIN_FORFEIT", true],
    ["WHITE_WIN", "NOT_PLAYED", true],
    ["DOUBLE_FORFEIT", "DRAW_FORFEIT", true],
    ["BLACK_WIN_FORFEIT", "BLACK_WIN", true],
    ["HALF_POINT_BYE", "DRAW", true],
  ])("%s → %s: override %s", (from, to, override) => {
    const before = new Map<string, GameResult>(from ? [["g", from]] : []);
    const out = classifyChanges(before, [{ id: "g", result: to }]);
    expect(out.overrideCount).toBe(override ? 1 : 0);
    expect(out.changes).toEqual([{ id: "g", from: from ?? null, to }]);
  });
});
