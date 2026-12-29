import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma, TournamentType } from "@/generated/prisma/client";
import type { ConversionPlan } from "@/lib/tournament-conversion";
import { STAGE_SYSTEM_BY_TOURNAMENT_TYPE, TOURNAMENT_TYPES, isTeamTournament } from "@/lib/tournament-types";
import { RECOMMENDED_TIEBREAKS_BY_TYPE } from "@/lib/tiebreak/types";
import { recorder } from "@/app/api/tournaments/[id]/__tests__/helpers/tx-recorder";

vi.mock("@/lib/tournament-conversion-apply", async (orig) => ({
  ...(await orig<typeof import("@/lib/tournament-conversion-apply")>()),
  applyAppendStageConversion: vi.fn(async () => ({ tournament: { id: "t1", via: "append" }, stageId: "s0", nextStageId: "s1" })),
  applyAdoptStageConversion: vi.fn(async () => ({ id: "t1", via: "adopt" })),
  applyInPlaceConversion: vi.fn(async () => ({ id: "t1", via: "in-place" })),
}));

import {
  applyAdoptStageConversion,
  applyAppendStageConversion,
  applyInPlaceConversion,
} from "@/lib/tournament-conversion-apply";
import {
  applyConversionPlan,
  applyRecommendedTiebreakConfig,
  conversionContextFor,
  conversionPlanChanged,
  conversionRoundsUnchanged,
  conversionSource,
  conversionSummary,
  runningOnlineGamesBlock,
  type ConversionTournament,
} from "../convert-after-rounds";

type AcceptedPlan = Extract<ConversionPlan, { ok: true }>;

const tournament = (over: Partial<ConversionTournament> = {}): ConversionTournament => ({
  type: "SWISS",
  rounds: 7,
  fideMode: "NONE",
  roundsList: [],
  players: [
    { active: true, group: null },
    { active: true, group: null },
    { active: false, group: null },
  ],
  teams: [{ active: true }, { active: false }],
  stages: [],
  _count: { stages: 1 },
  ...over,
});

const plan = (over: Partial<AcceptedPlan> = {}): AcceptedPlan => ({
  ok: true,
  mode: "in-place",
  data: { type: "ROUND_ROBIN" },
  discardPendingRounds: false,
  keptRounds: [1, 2],
  deletedRounds: [3],
  handMadeKept: [],
  totalRounds: 5,
  stage: null,
  blocks: [],
  ...over,
} as AcceptedPlan);

describe("conversionSource", () => {
  it.each(TOURNAMENT_TYPES)("%s without a stage mismatch: from its own type, its entrants counted", (type) => {
    const t = tournament({
      type,
      stages: [{ pairingSystem: STAGE_SYSTEM_BY_TOURNAMENT_TYPE[type], isPlayoff: false, config: {} }],
    });
    expect(conversionSource(t)).toEqual({
      mismatch: null,
      pairedAs: null,
      from: type,
      activeEntrants: isTeamTournament(type) ? 1 : 2,
    });
  });

  it("a single implicit stage pairing another system: the plan starts from it", () => {
    const t = tournament({
      type: "SWISS",
      stages: [{ pairingSystem: "ROUND_ROBIN", isPlayoff: false, config: {} }],
    });
    expect(conversionSource(t)).toEqual({ mismatch: "ROUND_ROBIN", pairedAs: "ROUND_ROBIN", from: "ROUND_ROBIN", activeEntrants: 2 });
  });

  it("no stages listed: no mismatch", () => {
    expect(conversionSource(tournament({ stages: undefined })).from).toBe("SWISS");
  });
});

describe("conversionContextFor", () => {
  it("builds the planner context from the tournament, the source, the options and the rounds", () => {
    const t = tournament({ fideMode: "ACTIVE", rounds: 9, _count: { stages: 1 } });
    const source = conversionSource(t);
    const contextFor = conversionContextFor(t, source, { totalRounds: 11, cutSize: 8 }, [4, 4]);
    expect(
      contextFor([{ roundNumber: 1, status: "COMPLETED", pairingSystem: null, madeByHand: false } as never]),
    ).toMatchObject({
      activePlayerCount: 2,
      fideMode: "ACTIVE",
      stageCount: 1,
      currentRounds: 9,
      totalRounds: 11,
      cutSize: 8,
      wamGroupSizes: [4, 4],
      pairedAs: null,
    });
  });
});

describe("conversionSummary", () => {
  it("lists what the arbiter accepts", () => {
    const stage = { pairingSystem: "KNOCKOUT" as const, cutSize: 8, perGroup: null, rounds: 3 };
    expect(conversionSummary(plan({ mode: "append-stage", stage }), "KNOCKOUT")).toEqual({
      mode: "append-stage",
      targetType: "KNOCKOUT",
      keptRounds: [1, 2],
      deletedRounds: [3],
      totalRounds: 5,
      stage,
    });
  });
});

function fakeTx(rounds: unknown[] = []) {
  return {
    round: { findMany: vi.fn(async () => rounds) },
    tiebreakConfig: { deleteMany: vi.fn(async () => ({ count: 0 })), createMany: vi.fn(async () => ({ count: 0 })) },
  };
}
const asTx = (tx: ReturnType<typeof fakeTx>) => tx as unknown as Prisma.TransactionClient;

describe("conversionPlanChanged", () => {
  it("re-plans from the started rounds under the lock and compares fingerprints", async () => {
    const rows = [{ roundNumber: 1 }];
    const tx = fakeTx(rows);
    const replan = vi.fn(() => plan());
    expect(await conversionPlanChanged(asTx(tx), { tournamentId: "t1", plan: plan(), replan })).toBe(false);
    expect(replan).toHaveBeenCalledWith(rows);
    expect(tx.round.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tournamentId: "t1", status: { not: "PENDING" } }, orderBy: { roundNumber: "asc" } }),
    );
    expect(
      await conversionPlanChanged(asTx(tx), { tournamentId: "t1", plan: plan(), replan: () => plan({ keptRounds: [1] }) }),
    ).toBe(true);
  });
});

describe("conversionRoundsUnchanged", () => {
  it.each([
    ["the kept rounds, completed", "in-place", [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "COMPLETED" }], true],
    ["a round more", "in-place", [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "COMPLETED" }, { roundNumber: 3, status: "PAIRED" }], false],
    ["a kept round not completed", "in-place", [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }], false],
    ["adopting keeps any status", "adopt-stage", [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "PAIRED" }], true],
    ["another round number", "in-place", [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 4, status: "COMPLETED" }], false],
  ] as const)("%s → %s", async (_label, mode, rounds, expected) => {
    expect(
      await conversionRoundsUnchanged(asTx(fakeTx([...rounds])), { tournamentId: "t1", plan: plan({ mode }) }),
    ).toBe(expected);
  });
});

describe("runningOnlineGamesBlock", () => {
  it("counts the tournament's ACTIVE / PAUSED games: none → null, some → ONLINE_GAMES_RUNNING with the count", async () => {
    const count = vi.fn(async () => 0);
    const client = { onlineGame: { count } };
    expect(await runningOnlineGamesBlock(client, "t1")).toBeNull();
    expect(count).toHaveBeenCalledWith({ where: { tournamentId: "t1", status: { in: ["ACTIVE", "PAUSED"] } } });
    count.mockResolvedValueOnce(2);
    expect(await runningOnlineGamesBlock(client, "t1")).toEqual({
      code: "ONLINE_GAMES_RUNNING",
      error: { ns: "tournamentApi", key: "deleteRoundOnlineGamesRunning", params: { count: 2 } },
      params: { count: 2 },
    });
  });
});

describe("applyConversionPlan", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["append-stage", applyAppendStageConversion, { t: { id: "t1", via: "append" }, stages: { stageId: "s0", nextStageId: "s1" } }],
    ["adopt-stage", applyAdoptStageConversion, { t: { id: "t1", via: "adopt" }, stages: null }],
    ["in-place", applyInPlaceConversion, { t: { id: "t1", via: "in-place" }, stages: null }],
  ] as const)("%s dispatches to its writer", async (mode, writer, expected) => {
    const result = await applyConversionPlan(asTx(fakeTx()), {
      tournamentId: "t1",
      from: "SWISS",
      plan: plan({ mode }),
      stageName: "KO",
    });
    expect(result).toEqual(expected);
    expect(writer).toHaveBeenCalledTimes(1);
  });
});

describe("applyConversionPlan — through the real in-place writer (recording tx)", () => {
  beforeEach(() => recorder.reset());

  it("SWISS → ROUND_ROBIN after two of three rounds: rounds settled, tournament, stage — in that order", async () => {
    const actual = await vi.importActual<typeof import("@/lib/tournament-conversion-apply")>(
      "@/lib/tournament-conversion-apply",
    );
    vi.mocked(applyInPlaceConversion).mockImplementationOnce(actual.applyInPlaceConversion);
    recorder.on("tx.tournament.update", (args) => ({
      id: "t1",
      rounds: 5,
      ...(args as { data: Record<string, unknown> }).data,
    }));
    recorder.on("tx.stage.findMany", () => [{ id: "s0", isPlayoff: false }]);
    recorder.on("tx.stage.update", () => ({ id: "s0" }));
    const db = recorder.db as unknown as { $transaction: <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T> };
    const result = await db.$transaction((tx) =>
      applyConversionPlan(tx, { tournamentId: "t1", from: "SWISS", plan: plan(), stageName: "" }),
    );
    expect(result).toEqual({ t: { id: "t1", rounds: 5, type: "ROUND_ROBIN", status: "IN_PROGRESS", completedAt: null }, stages: null });
    expect(recorder.log).toEqual([
      "db.$transaction:begin",
      'tx.round.deleteMany {"where":{"roundNumber":{"in":[3]},"tournamentId":"t1"}}',
      'tx.round.updateMany {"data":{"pairingSystem":"SWISS"},"where":{"pairingSystem":null,"roundNumber":{"in":[1,2]},"tournamentId":"t1"}}',
      // Leaving COMPLETED (a finished tournament converted) clears completedAt.
      'tx.tournament.update {"data":{"completedAt":null,"status":"IN_PROGRESS","type":"ROUND_ROBIN"},"where":{"id":"t1"}}',
      'tx.stage.findMany {"orderBy":{"index":"asc"},"where":{"tournamentId":"t1"}}',
      'tx.stageGroup.deleteMany {"where":{"stageId":"s0"}}',
      'tx.stage.update {"data":{"config":{},"pairingSystem":"ROUND_ROBIN","rounds":5},"where":{"id":"s0"}}',
      'tx.stage.update {"data":{"status":"ACTIVE"},"where":{"id":"s0"}}',
      "db.$transaction:commit",
    ]);
  });
});

describe("applyRecommendedTiebreakConfig", () => {
  it.each(TOURNAMENT_TYPES)("%s: replaces the configured tiebreaks with the recommended ones", async (to: TournamentType) => {
    const tx = fakeTx();
    const written = await applyRecommendedTiebreakConfig(asTx(tx), { id: "t1", to });
    const expected = RECOMMENDED_TIEBREAKS_BY_TYPE[to];
    expect(written).toEqual(expected);
    expect(tx.tiebreakConfig.deleteMany).toHaveBeenCalledWith({ where: { tournamentId: "t1" } });
    expect(tx.tiebreakConfig.createMany).toHaveBeenCalledWith({
      data: expected.map((tiebreakType, i) => ({ tournamentId: "t1", tiebreakType, priority: i + 1 })),
    });
    expect(tx.tiebreakConfig.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.tiebreakConfig.createMany.mock.invocationCallOrder[0],
    );
  });
});
