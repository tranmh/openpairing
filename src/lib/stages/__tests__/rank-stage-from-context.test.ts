import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `rankStageFromContext` — the ranking step shared by GET .../qualifiers and
 * POST .../close. It must rank from the context the caller already loaded:
 * one engine lookup through the stage's own system, one `rankStage` call on
 * that very object, and no reads of its own (the close-qualifiers
 * characterization test pins the same calls at the route level).
 */

const rankStage = vi.fn();
const getStageEngine = vi.fn(
  (system: string): { system: string; rankStage: (ctx: unknown) => unknown } => ({ system, rankStage }),
);
vi.mock("../registry", () => ({
  getStageEngine: (system: string) => getStageEngine(system),
}));

import { rankStageFromContext } from "../transition";
import type { StageContext, StageRanking } from "../types";

/** A db client that fails the test on any access: ranking must not load. */
const forbiddenDb = new Proxy(
  {},
  {
    get: (_t, prop) => {
      if (prop === "then") return undefined;
      throw new Error(`unexpected db access: ${String(prop)}`);
    },
  },
);

function ctxFor(pairingSystem: string): StageContext {
  return {
    tournament: { id: "t1" },
    stage: { id: "stage-0", pairingSystem },
    slots: [],
    groups: [],
    db: forbiddenDb,
  } as unknown as StageContext;
}

const RANKING: StageRanking = [
  { playerId: "p1", rank: 1, score: 3, tiebreaks: [] },
  { playerId: "p2", rank: 2, score: 2, tiebreaks: [] },
];

beforeEach(() => {
  vi.clearAllMocks();
  rankStage.mockResolvedValue(RANKING);
});

describe("rankStageFromContext", () => {
  test.each(["SWISS", "ROUND_ROBIN", "KNOCKOUT", "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM", "PLACEMENT_BRACKET"])(
    "%s: one engine lookup through ctx.stage.pairingSystem, one rankStage on the same ctx",
    async (system) => {
      const ctx = ctxFor(system);
      const ranking = await rankStageFromContext(ctx);
      expect(ranking).toBe(RANKING);
      expect(getStageEngine).toHaveBeenCalledTimes(1);
      expect(getStageEngine).toHaveBeenCalledWith(system);
      expect(rankStage).toHaveBeenCalledTimes(1);
      expect(rankStage.mock.calls[0][0]).toBe(ctx);
    },
  );

  test("the engine is looked up before rankStage runs", async () => {
    const order: string[] = [];
    getStageEngine.mockImplementationOnce((system: string) => {
      order.push("getStageEngine");
      return {
        system,
        rankStage: (ctx: unknown) => {
          order.push("rankStage");
          return rankStage(ctx);
        },
      };
    });
    await rankStageFromContext(ctxFor("SWISS"));
    expect(order).toEqual(["getStageEngine", "rankStage"]);
  });

  test("an engine failure propagates unchanged (the routes map StageErrors themselves)", async () => {
    const err = new Error("no entrants");
    rankStage.mockRejectedValue(err);
    await expect(rankStageFromContext(ctxFor("SWISS"))).rejects.toBe(err);
  });

  test("a synchronous throw of the engine lookup becomes a rejection", async () => {
    const err = new Error("unknown system");
    getStageEngine.mockImplementationOnce(() => {
      throw err;
    });
    const result = rankStageFromContext(ctxFor("SWISS"));
    await expect(result).rejects.toBe(err);
    expect(rankStage).not.toHaveBeenCalled();
  });
});
