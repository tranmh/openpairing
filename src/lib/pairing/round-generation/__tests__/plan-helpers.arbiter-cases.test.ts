/**
 * Arbiter cases for the plain-JSON generation plan and its small builders
 * (plan.ts, team-entrants.ts, bracket-decided.ts, ko-continuation.ts,
 * round-already-created.ts): team matches with forfeited boards, bracket
 * rounds of byes only (created COMPLETED so the bracket can go on), the
 * decided bracket, the KO_MANUAL_LAYOUT explanation, the concurrent
 * generation.
 */
import { describe, expect, test, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import type { RoundGenerationContext } from "../context";
import { planBracketDecided } from "../bracket-decided";
import { koManualLayoutBlock } from "../ko-continuation";
import {
  isByeOnlyBracketRound,
  makePlan,
  plannedMatch,
  plannedRound,
  type PlannedBoard,
} from "../plan";
import { RoundAlreadyCreatedError, isRoundAlreadyCreated } from "../round-already-created";
import { bracketTeamByeMatch, eligibleTeamEntrants, teamByeMatch, type TeamEntrant } from "../team-entrants";

const board = (n: number, w: string, b: string | null, result: PlannedBoard["result"] = "NOT_PLAYED"): PlannedBoard => ({
  boardNumber: n,
  whitePlayerId: w,
  blackPlayerId: b,
  result,
  whiteIsHome: n % 2 === 1,
});

describe("plannedMatch — a team match as planned", () => {
  test("a complete match writes no score (0:0 is the default of an unplayed match)", () => {
    const m = plannedMatch("A", "B", { boards: [board(1, "a1", "b1"), board(2, "b2", "a2")], homeScore: 0, awayScore: 0 });
    expect("homeScore" in m).toBe(false);
    expect("awayScore" in m).toBe(false);
    expect(m.boards).toHaveLength(2);
  });

  test("the away team is short one board: the forfeit already counts 1:0 for home", () => {
    const m = plannedMatch("A", "B", { boards: [board(1, "a1", "b1"), board(2, "a2", "b2", "WHITE_WIN_FORFEIT")], homeScore: 1, awayScore: 0 });
    expect(m).toMatchObject({ homeScore: 1, awayScore: 0 });
  });

  test("only the away side scored by forfeit: both scores are written (0 included)", () => {
    const m = plannedMatch("A", "B", { boards: [], homeScore: 0, awayScore: 2 });
    expect(m).toMatchObject({ homeScore: 0, awayScore: 2 });
  });

  test("both short on one board each: 1:1 written", () => {
    expect(plannedMatch("A", "B", { boards: [], homeScore: 1, awayScore: 1 })).toMatchObject({ homeScore: 1, awayScore: 1 });
  });

  test("the bracket fields of a knockout match are kept", () => {
    const m = plannedMatch("A", "B", { boards: [], homeScore: 0, awayScore: 0 }, { koBracketSlot: 3, koMatchNumber: 2, isManual: false });
    expect(m).toMatchObject({ koBracketSlot: 3, koMatchNumber: 2, isManual: false });
  });

  test("the boards are copied: changing the built boards later does not change the plan", () => {
    const built = { boards: [board(1, "a1", "b1")], homeScore: 0, awayScore: 0 };
    const m = plannedMatch("A", "B", built);
    built.boards[0].whitePlayerId = "zz";
    expect(m.boards[0].whitePlayerId).toBe("a1");
  });
});

describe("isByeOnlyBracketRound — a knockout round nobody can play", () => {
  const bye = (w: string) => ({ boardNumber: 1, whitePlayerId: w, blackPlayerId: null, result: "BYE" as const });
  const game = (w: string, b: string) => ({ boardNumber: 1, whitePlayerId: w, blackPlayerId: b, result: "NOT_PLAYED" as const });

  test("every remaining opponent withdrew: all byes in the winner bracket → bye-only", () => {
    expect(isByeOnlyBracketRound(plannedRound(3, { koBracketType: "WINNER" }, [bye("p1"), bye("p5")]))).toBe(true);
  });

  test("a single walkover in the final → bye-only", () => {
    expect(isByeOnlyBracketRound(plannedRound(4, { koBracketType: "WINNER", koRoundIndex: 2 }, [bye("p1")]))).toBe(true);
  });

  test("loser bracket of double elimination: all byes → bye-only", () => {
    expect(isByeOnlyBracketRound(plannedRound(5, { koBracketType: "LOSER" }, [bye("p3"), bye("p4")]))).toBe(true);
  });

  test("one game among the byes → a round to play", () => {
    expect(isByeOnlyBracketRound(plannedRound(3, { koBracketType: "WINNER" }, [bye("p1"), game("p2", "p3")]))).toBe(false);
  });

  test("a Swiss round of one bye (no bracket type) is never bye-only", () => {
    expect(isByeOnlyBracketRound(plannedRound(3, {}, [bye("p1")]))).toBe(false);
  });

  test("an empty bracket round made by hand is not bye-only (the arbiter fills it)", () => {
    expect(isByeOnlyBracketRound(plannedRound(3, { koBracketType: "WINNER", koRoundIndex: 1 }))).toBe(false);
  });

  test("team knockout: a team bye and a real match → not bye-only", () => {
    const r = plannedRound(2, { koBracketType: "WINNER" }, [], [
      { homeTeamId: "A", awayTeamId: null, boards: [] },
      { homeTeamId: "B", awayTeamId: "C", boards: [] },
    ]);
    expect(isByeOnlyBracketRound(r)).toBe(false);
  });

  test("a bracket type of null counts as no bracket", () => {
    expect(isByeOnlyBracketRound(plannedRound(3, { koBracketType: null as unknown as string }, [bye("p1")]))).toBe(false);
  });
});

describe("makePlan / plannedRound", () => {
  test("defaults: outcome rounds, empty data, version 1", () => {
    const r = makePlan("swiss", "engine", 4, []);
    expect(r).toEqual({ ok: true, plan: { version: 1, generator: "swiss", variant: "engine", nextRoundNumber: 4, outcome: "rounds", rounds: [], data: {} } });
  });

  test("plannedRound defaults to no fields and no rows", () => {
    expect(plannedRound(1)).toEqual({ roundNumber: 1, fields: {}, pairings: [], teamMatches: [] });
  });
});

describe("planBracketDecided — the bracket has a winner", () => {
  const ctx = (nextStage: object | null) =>
    ({ nextRoundNumber: 6, nextStageAfterActive: nextStage }) as unknown as RoundGenerationContext;

  test("last stage: the tournament is completed, no round is created", () => {
    const r = planBracketDecided(ctx(null));
    expect(r).toEqual({
      ok: true,
      plan: { version: 1, generator: "complete-bracket", variant: "decided", nextRoundNumber: 6, outcome: "completeTournament", rounds: [], data: {} },
    });
  });

  test("a later stage follows (e.g. a placement bracket): only the stage is completed", () => {
    const r = planBracketDecided(ctx({ id: "S2" }));
    expect(r.ok && r.plan.outcome).toBe("completeStage");
    expect(r.ok && r.plan.rounds).toEqual([]);
  });
});

describe("koManualLayoutBlock — advancement cannot continue from the hand-made round", () => {
  test("three matches by hand: kind slots, found 3, count 0", () => {
    const block = koManualLayoutBlock({ kind: "slots", roundNumber: 2, found: 3 });
    expect(block).toEqual({
      code: "KO_MANUAL_LAYOUT",
      error: { ns: "tournamentApi", key: "koManualLayoutNotAdvanceable", params: { roundNumber: 2 } },
      params: { roundNumber: 2, kind: "slots", found: 3, count: 0 },
      extra: { layoutIssue: { kind: "slots", roundNumber: 2, found: 3 } },
    });
  });

  test("two survivors left out: kind missing, count 2", () => {
    expect(koManualLayoutBlock({ kind: "missing", roundNumber: 3, participantIds: ["p4", "p7"] }).params).toEqual({
      roundNumber: 3,
      kind: "missing",
      found: 0,
      count: 2,
    });
  });

  test("an eliminated player carried on: kind eliminated, count 1", () => {
    expect(koManualLayoutBlock({ kind: "eliminated", roundNumber: 4, participantIds: ["p2"] }).params).toMatchObject({
      kind: "eliminated",
      count: 1,
    });
  });
});

describe("isRoundAlreadyCreated — two generations of the same round", () => {
  test("a reused placeholder found PAIRED", () => {
    expect(isRoundAlreadyCreated(new RoundAlreadyCreatedError())).toBe(true);
  });

  test("the second insert on the unique round number (Prisma P2002)", () => {
    expect(isRoundAlreadyCreated({ code: "P2002", meta: { target: ["tournamentId", "roundNumber"] } })).toBe(true);
  });

  test.each([
    ["a missing record (P2025)", { code: "P2025" }],
    ["a foreign key failure (P2003)", { code: "P2003" }],
    ["a plain error", new Error("boom")],
    ["null", null],
    ["a string", "P2002"],
  ])("%s is not a concurrent generation", (_label, err) => {
    expect(isRoundAlreadyCreated(err)).toBe(false);
  });

  test("the error names itself", () => {
    expect(new RoundAlreadyCreatedError().name).toBe("RoundAlreadyCreatedError");
  });
});

describe("team byes", () => {
  const member = (id: string, boardNumber: number, active = true) => ({
    boardNumber,
    player: { id, active, ratingNational: 0, ratingInternational: 0, ratingNationalAtStart: null, ratingInternationalAtStart: null },
  });
  const team = (id: string, members: ReturnType<typeof member>[], active = true) => ({ id, active, members }) as unknown as TeamEntrant;

  test("a 6-board Swiss team bye at 1 point per board scores 6 board points", () => {
    const m = teamByeMatch("A", [1, 2, 3, 4, 5, 6].map((b) => ({ playerId: `a${b}`, boardNumber: b })), { boardCount: 6, pointsForBye: 1 }, "BYE");
    expect(m.homeScore).toBe(6);
    expect(m.awayScore).toBe(0);
    expect(m.boards.map((b) => b.boardNumber)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(m.boards.every((b) => b.whiteIsHome && b.blackPlayerId === null && b.result === "BYE")).toBe(true);
  });

  test("a half-point bye per board on 4 boards: 2 board points", () => {
    expect(teamByeMatch("A", [], { boardCount: 4, pointsForBye: 0.5 }, "HALF_POINT_BYE").homeScore).toBe(2);
  });

  test("withdrawn board-1 player: the reserves move up to boards 1..n", () => {
    const m = teamByeMatch(
      "A",
      [
        { playerId: "a1", boardNumber: 1, active: false },
        { playerId: "a2", boardNumber: 2 },
        { playerId: "a3", boardNumber: 3 },
      ],
      { boardCount: 2, pointsForBye: 1 },
      "BYE",
    );
    expect(m.boards.map((b) => [b.boardNumber, b.whitePlayerId])).toEqual([
      [1, "a2"],
      [2, "a3"],
    ]);
  });

  test("a zero-point bye scores nothing", () => {
    expect(teamByeMatch("A", [], { boardCount: 8, pointsForBye: 0 }, "ZERO_POINT_BYE").homeScore).toBe(0);
  });

  test("a bracket bye scores the bye's match points and seats nobody", () => {
    expect(bracketTeamByeMatch("A", { matchPointsForBye: 2 }, { koBracketSlot: 4, koMatchNumber: 1 })).toEqual({
      homeTeamId: "A",
      awayTeamId: null,
      homeScore: 2,
      koBracketSlot: 4,
      koMatchNumber: 1,
      boards: [],
    });
  });

  test("eligible teams keep their order; a team whose only active member sits beyond the boards is still eligible", () => {
    const teams = [team("B", [member("b1", 9)]), team("A", [member("a1", 1, false), member("a2", 2)])];
    expect(eligibleTeamEntrants(teams).map((t) => t.id)).toEqual(["B", "A"]);
  });

  test("a team without members is not eligible", () => {
    expect(eligibleTeamEntrants([team("A", [])])).toEqual([]);
  });
});
