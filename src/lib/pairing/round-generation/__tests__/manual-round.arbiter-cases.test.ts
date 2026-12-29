/**
 * Arbiter cases for the round made by hand (`POST /rounds?manual=1`,
 * docs/plans/arbiter-flexibility.md, Phase 2; manual.ts) for all seven
 * tournament types: when automatic pairing cannot go on, the arbiter creates
 * the round and pairs it in the editor.
 *
 * - SWISS: one bye row per active player in starting order, the announced
 *   byes of a placeholder as requested byes after them.
 * - ROUND_ROBIN, WAM, SWISS_TEAM, RR_TEAM: an empty round (WAM: group phase).
 * - KNOCKOUT, KNOCKOUT_TEAM: an empty bracket round with the next
 *   koRoundIndex of its side; the first one fixes the bracket length
 *   log2(next power of two of the field); team double elimination refused.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { StagePairingSystem } from "@/generated/prisma/client";

const playerFindMany = vi.fn();
const playerCount = vi.fn();
const teamCount = vi.fn();
const roundFindFirst = vi.fn();
const excludedFindMany = vi.fn();
const slotFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    player: { findMany: (...a: unknown[]) => playerFindMany(...a), count: (...a: unknown[]) => playerCount(...a) },
    team: { count: (...a: unknown[]) => teamCount(...a) },
    round: { findFirst: (...a: unknown[]) => roundFindFirst(...a) },
    excludedRound: { findMany: (...a: unknown[]) => excludedFindMany(...a) },
    stageSlot: { findMany: (...a: unknown[]) => slotFindMany(...a) },
  },
}));

import type { RoundGenerationContext } from "../context";
import { parseBracketSide, planManualRound } from "../manual";
import type { GenerationPlan, PlanResult } from "../plan";

const key = (ns: string) => (k: string) => `${ns}.${k}`;
const T = {
  tc: key("common"),
  tp: key("pairing"),
  tsd: key("sortingDisplay"),
  tApi: key("tournamentApi"),
  tE: key("apiError"),
  tStages: key("stagesApi"),
  tBlocks: key("blocks"),
};

function ctx(system: StagePairingSystem, over: Omit<Partial<RoundGenerationContext>, "tournament"> & { tournament?: object } = {}): RoundGenerationContext {
  const { tournament, ...rest } = over;
  return {
    id: "T1",
    stageSystem: system,
    nextRoundNumber: 3,
    byeResult: "BYE",
    isMultiStage: false,
    activeStage: { id: "S1" },
    manualBracketSide: null,
    t: T,
    tournament: { pointsForRequestedBye: 0.5, koBracketFormat: "SINGLE_ELIMINATION", koTotalRounds: null, ...tournament },
    ...rest,
  } as unknown as RoundGenerationContext;
}

function okPlan(result: PlanResult): GenerationPlan {
  if (!result.ok) throw new Error("expected a plan");
  return result.plan;
}

async function refusal(result: PlanResult): Promise<{ status: number; body: Record<string, unknown> }> {
  if (result.ok) throw new Error("expected a refusal");
  return { status: result.response.status, body: await result.response.json() };
}

const players = (spec: string) =>
  // "p1 p2- p3": a trailing '-' marks a withdrawn player.
  spec.split(" ").map((s) => ({ id: s.replace("-", ""), active: !s.endsWith("-") }));

beforeEach(() => {
  vi.clearAllMocks();
  roundFindFirst.mockResolvedValue(null);
  excludedFindMany.mockResolvedValue([]);
  slotFindMany.mockResolvedValue([]);
});

describe("SWISS — every active player in a bye row of their own", () => {
  test("five players, one withdrawn: four rows, boards 1..4 in starting order", async () => {
    playerFindMany.mockResolvedValue(players("p1 p2 p3- p4 p5"));
    const p = okPlan(await planManualRound(ctx("SWISS")));
    expect(p.generator).toBe("manual");
    expect(p.rounds[0].roundNumber).toBe(3);
    expect(p.rounds[0].pairings).toEqual([
      { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: null, result: "BYE", isManual: true },
      { boardNumber: 2, whitePlayerId: "p2", blackPlayerId: null, result: "BYE", isManual: true },
      { boardNumber: 3, whitePlayerId: "p4", blackPlayerId: null, result: "BYE", isManual: true },
      { boardNumber: 4, whitePlayerId: "p5", blackPlayerId: null, result: "BYE", isManual: true },
    ]);
    expect(p.data).toMatchObject({ placeholderRoundId: null, team: false, audit: { mode: "swiss-manual" } });
  });

  test("players are read in starting order", async () => {
    playerFindMany.mockResolvedValue(players("p1 p2"));
    await planManualRound(ctx("SWISS"));
    expect(playerFindMany.mock.calls[0][0]).toMatchObject({ where: { tournamentId: "T1" }, orderBy: { startingRank: "asc" } });
  });

  test("the bye result of the seeded rows is the tournament's bye (a half-point bye tournament)", async () => {
    playerFindMany.mockResolvedValue(players("p1 p2"));
    const p = okPlan(await planManualRound(ctx("SWISS", { byeResult: "HALF_POINT_BYE" })));
    expect(p.rounds[0].pairings.map((r) => r.result)).toEqual(["HALF_POINT_BYE", "HALF_POINT_BYE"]);
  });

  test("a placeholder with an approved bye request: the player gets the requested bye after the seeded rows", async () => {
    playerFindMany.mockResolvedValue(players("p1 p2 p3"));
    roundFindFirst.mockResolvedValue({ id: "R3" });
    excludedFindMany.mockResolvedValue([{ playerId: "p2" }]);
    const p = okPlan(await planManualRound(ctx("SWISS")));
    expect(p.rounds[0].pairings).toEqual([
      { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: null, result: "BYE", isManual: true },
      { boardNumber: 2, whitePlayerId: "p3", blackPlayerId: null, result: "BYE", isManual: true },
      { boardNumber: 3, whitePlayerId: "p2", blackPlayerId: null, result: "HALF_POINT_BYE" },
    ]);
    expect(p.data.placeholderRoundId).toBe("R3");
    expect(excludedFindMany.mock.calls[0][0]).toMatchObject({ where: { roundId: "R3", status: { in: ["AUTO", "APPROVED"] } } });
  });

  test.each([
    [0, "ZERO_POINT_BYE"],
    [0.5, "HALF_POINT_BYE"],
    [1, "BYE"],
  ] as const)("points for a requested bye %s → %s", async (points, result) => {
    playerFindMany.mockResolvedValue(players("p1 p2"));
    roundFindFirst.mockResolvedValue({ id: "R3" });
    excludedFindMany.mockResolvedValue([{ playerId: "p1" }]);
    const p = okPlan(await planManualRound(ctx("SWISS", { tournament: { pointsForRequestedBye: points } })));
    expect(p.rounds[0].pairings.at(-1)).toMatchObject({ whitePlayerId: "p1", result });
  });

  // D4 Q6 (FIDE C.04.2 Art. 3.2: a participant who withdrew is no longer
  // paired): no requested-bye row for a withdrawn player.
  test("a withdrawn player who had announced the bye gets no row", async () => {
    playerFindMany.mockResolvedValue(players("p1 p2-"));
    roundFindFirst.mockResolvedValue({ id: "R3" });
    excludedFindMany.mockResolvedValue([{ playerId: "p2" }]);
    const p = okPlan(await planManualRound(ctx("SWISS")));
    expect(p.rounds[0].pairings.map((r) => [r.whitePlayerId, r.result])).toEqual([["p1", "BYE"]]);
  });

  test("no placeholder: the exclusions are not read at all", async () => {
    playerFindMany.mockResolvedValue(players("p1"));
    await planManualRound(ctx("SWISS"));
    expect(excludedFindMany).not.toHaveBeenCalled();
  });

  test("a single remaining active player is allowed: one bye row", async () => {
    playerFindMany.mockResolvedValue(players("p1- p2 p3-"));
    const p = okPlan(await planManualRound(ctx("SWISS")));
    expect(p.rounds[0].pairings).toHaveLength(1);
    expect(p.rounds[0].pairings[0].whitePlayerId).toBe("p2");
  });

  test("everybody withdrawn: NOT_ENOUGH_PARTICIPANTS (409), offering the player list", async () => {
    playerFindMany.mockResolvedValue(players("p1- p2-"));
    const { status, body } = await refusal(await planManualRound(ctx("SWISS")));
    expect(status).toBe(409);
    expect(body.code).toBe("NOT_ENOUGH_PARTICIPANTS");
    expect(body.error).toBe("tournamentApi.minOneActivePlayerRequired");
    expect((body.block as { workarounds: { id: string }[] }).workarounds.map((w) => w.id)).toEqual(["openPlayers"]);
  });

  test("an empty tournament: refused the same way", async () => {
    playerFindMany.mockResolvedValue([]);
    expect((await refusal(await planManualRound(ctx("SWISS")))).body.code).toBe("NOT_ENOUGH_PARTICIPANTS");
  });

  test("a cut-seeded pipeline stage: only the players its transition brought in", async () => {
    playerFindMany.mockResolvedValue(players("p1 p2 p3 p4"));
    slotFindMany.mockResolvedValue([{ playerId: "p2" }, { playerId: "p4" }]);
    const p = okPlan(await planManualRound(ctx("SWISS", { isMultiStage: true })));
    expect(p.rounds[0].pairings.map((r) => r.whitePlayerId)).toEqual(["p2", "p4"]);
    expect(slotFindMany.mock.calls[0][0]).toMatchObject({ where: { stageId: "S1" } });
  });

  test("a pipeline roster member who withdrew is left out", async () => {
    playerFindMany.mockResolvedValue(players("p1 p2- p3"));
    slotFindMany.mockResolvedValue([{ playerId: "p2" }, { playerId: "p3" }]);
    const p = okPlan(await planManualRound(ctx("SWISS", { isMultiStage: true })));
    expect(p.rounds[0].pairings.map((r) => r.whitePlayerId)).toEqual(["p3"]);
  });

  test("a single-stage tournament never reads stage slots", async () => {
    playerFindMany.mockResolvedValue(players("p1"));
    await planManualRound(ctx("SWISS"));
    expect(slotFindMany).not.toHaveBeenCalled();
  });
});

describe("ROUND_ROBIN, WAM, SWISS_TEAM, RR_TEAM — an empty round", () => {
  test.each([
    ["ROUND_ROBIN", "round-robin-manual", false, {}],
    ["WAM", "wam-manual", false, { wamPhase: "GROUP" }],
    ["SWISS_TEAM", "swiss-team-manual", true, {}],
    ["RR_TEAM", "rr-team-manual", true, {}],
  ] as const)("%s: no rows, audit mode %s, team %s", async (system, mode, team, fields) => {
    const p = okPlan(await planManualRound(ctx(system, { nextRoundNumber: 8 })));
    expect(p.variant).toBe("empty");
    expect(p.nextRoundNumber).toBe(8);
    expect(p.rounds).toEqual([{ roundNumber: 8, fields, pairings: [], teamMatches: [] }]);
    expect(p.data).toEqual({ placeholderRoundId: null, team, audit: { mode } });
    expect(playerFindMany).not.toHaveBeenCalled();
  });

  test("a PENDING placeholder of the round number is reused", async () => {
    roundFindFirst.mockResolvedValue({ id: "R8" });
    const p = okPlan(await planManualRound(ctx("RR_TEAM", { nextRoundNumber: 8 })));
    expect(p.data.placeholderRoundId).toBe("R8");
    expect(roundFindFirst.mock.calls[0][0]).toMatchObject({ where: { tournamentId: "T1", roundNumber: 8, status: "PENDING" } });
  });
});

describe("KNOCKOUT — an empty bracket round", () => {
  test.each([
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 2],
    [4, 2],
    [5, 3],
    [8, 3],
    [9, 4],
    [16, 4],
    [17, 5],
    [500, 9],
  ])("first bracket round with %i active players: the bracket has %i rounds", async (field, rounds) => {
    playerCount.mockResolvedValue(field);
    const p = okPlan(await planManualRound(ctx("KNOCKOUT", { nextRoundNumber: 1 })));
    expect(p.data.koTotalRounds).toBe(rounds);
    expect(p.rounds[0].fields).toEqual({ koBracketType: "WINNER", koRoundIndex: 0 });
  });

  test("the field is counted among the active players only", async () => {
    playerCount.mockResolvedValue(4);
    await planManualRound(ctx("KNOCKOUT", { nextRoundNumber: 1 }));
    expect(playerCount.mock.calls[0][0]).toEqual({ where: { tournamentId: "T1", active: true } });
  });

  test("after bracket round index 1: the next index is 2, the stored length is kept", async () => {
    roundFindFirst.mockImplementation(async (args: { where: { status?: unknown } }) =>
      args.where.status === "PENDING" ? null : { koRoundIndex: 1 },
    );
    const p = okPlan(await planManualRound(ctx("KNOCKOUT", { tournament: { koTotalRounds: 3 } })));
    expect(p.rounds[0].fields).toEqual({ koBracketType: "WINNER", koRoundIndex: 2 });
    expect(p.data.koTotalRounds).toBeNull();
    expect(playerCount).not.toHaveBeenCalled();
    expect(p.data.audit).toEqual({ mode: "knockout-manual", bracket: "WINNER", koRoundIndex: 2 });
  });

  test("the previous bracket round is looked up among classical rounds of the active stage (no tiebreak sub-round)", async () => {
    await planManualRound(ctx("KNOCKOUT", { tournament: { koTotalRounds: 3 } }));
    expect(roundFindFirst.mock.calls[0][0]).toMatchObject({
      where: { tournamentId: "T1", stageId: "S1", koBracketType: "WINNER", koTiebreakStage: null, status: { not: "PENDING" } },
      orderBy: { koRoundIndex: "desc" },
    });
  });

  test("a previous round without a stored index counts as index 0", async () => {
    roundFindFirst.mockImplementation(async (args: { where: { status?: unknown } }) =>
      args.where.status === "PENDING" ? null : { koRoundIndex: null },
    );
    const p = okPlan(await planManualRound(ctx("KNOCKOUT", { tournament: { koTotalRounds: 3 } })));
    expect(p.rounds[0].fields.koRoundIndex).toBe(1);
  });

  test("double elimination without a side: 400 KO_BRACKET_SIDE_REQUIRED", async () => {
    const { status, body } = await refusal(
      await planManualRound(ctx("KNOCKOUT", { tournament: { koBracketFormat: "DOUBLE_ELIMINATION", koTotalRounds: 3 } })),
    );
    expect(status).toBe(400);
    expect(body).toEqual({ error: "tournamentApi.koBracketSideRequired", code: "KO_BRACKET_SIDE_REQUIRED" });
  });

  test("double elimination, loser side: a LOSER round with the loser bracket's next index", async () => {
    roundFindFirst.mockImplementation(async (args: { where: { status?: unknown; koBracketType?: string } }) =>
      args.where.status === "PENDING" ? null : args.where.koBracketType === "LOSER" ? { koRoundIndex: 0 } : { koRoundIndex: 3 },
    );
    const p = okPlan(
      await planManualRound(
        ctx("KNOCKOUT", { manualBracketSide: "LOSER", tournament: { koBracketFormat: "DOUBLE_ELIMINATION", koTotalRounds: 3 } }),
      ),
    );
    expect(p.rounds[0].fields).toEqual({ koBracketType: "LOSER", koRoundIndex: 1 });
  });

  test("single elimination ignores a requested loser side (there is no loser bracket)", async () => {
    playerCount.mockResolvedValue(8);
    const p = okPlan(await planManualRound(ctx("KNOCKOUT", { manualBracketSide: "LOSER" })));
    expect(p.rounds[0].fields.koBracketType).toBe("WINNER");
  });
});

describe("KNOCKOUT_TEAM — an empty bracket round", () => {
  test("six active teams: three bracket rounds, counted from the teams", async () => {
    teamCount.mockResolvedValue(6);
    const p = okPlan(await planManualRound(ctx("KNOCKOUT_TEAM", { nextRoundNumber: 1 })));
    expect(p.data).toMatchObject({ koTotalRounds: 3, team: true, audit: { mode: "knockout-team-manual" } });
    expect(teamCount.mock.calls[0][0]).toEqual({ where: { tournamentId: "T1", active: true } });
    expect(playerCount).not.toHaveBeenCalled();
  });

  test("double elimination stored for a team knockout: KO_TEAM_DOUBLE_ELIMINATION, even with a side", async () => {
    const { status, body } = await refusal(
      await planManualRound(
        ctx("KNOCKOUT_TEAM", { manualBracketSide: "WINNER", tournament: { koBracketFormat: "DOUBLE_ELIMINATION" } }),
      ),
    );
    expect(status).toBe(409);
    expect(body.code).toBe("KO_TEAM_DOUBLE_ELIMINATION");
    expect(body.error).toBe("tournamentApi.doubleEliminationTeamNotImplemented");
  });
});

describe("a placement bracket (pipeline stage)", () => {
  test("has no hand-made round: 400", async () => {
    const result = await planManualRound(ctx("PLACEMENT_BRACKET"));
    const { status, body } = await refusal(result);
    expect(status).toBe(400);
    expect(body).toEqual({ error: "tournamentApi.manualRoundNotSupported" });
  });
});

describe("parseBracketSide", () => {
  test.each([
    ["WINNER", "WINNER"],
    ["LOSER", "LOSER"],
    ["winner", null],
    ["", null],
    [null, null],
    ["GRAND_FINAL", null],
  ] as const)("%j → %j", (value, expected) => {
    expect(parseBracketSide(value)).toBe(expected);
  });
});
