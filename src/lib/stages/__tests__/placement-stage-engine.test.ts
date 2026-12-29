import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * `PlacementBracketStageEngine` — the registry entry that replaces the
 * NOT_IMPLEMENTED placeholder from `engines/unwired.ts`.
 *
 * It must answer the same three questions as the knockout engine, consistently:
 * `isComplete` = "is every place decided", `rankStage` = the placement order
 * (the bracket's whole point: it decides ALL places 1..N, not just the podium),
 * `generateNextRound` = still owned by the rounds route.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import { generatePlacementRound1, generatePlacementNextRound } from "@/lib/knockout";
import type { PlacementRound } from "@/lib/knockout";
import { getStageEngine } from "@/lib/stages/registry";
import type { StageContext } from "@/lib/stages/types";

const EIGHT = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];

interface Row {
  id: string;
  roundNumber: number;
  status: string;
  koRoundIndex: number | null;
  koManualResolutions: unknown;
  pairings: Array<{
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
  }>;
}

function rowFor(plan: PlacementRound, roundNumber: number, status = "COMPLETED"): Row {
  return {
    id: `r${roundNumber}`,
    roundNumber,
    status,
    koRoundIndex: plan.roundIndex,
    koManualResolutions: null,
    pairings: plan.matches
      .filter((m) => m.kind !== "EMPTY")
      .map((m) => ({
        koBracketSlot: m.slotNumber,
        koMatchNumber: 1,
        whitePlayerId: m.playerAId ?? m.playerBId!,
        blackPlayerId: m.kind === "BYE" ? null : m.playerBId,
        result: m.kind === "BYE" ? "BYE" : "WHITE_WIN",
      })),
  };
}

function playedRows(count: number): Row[] {
  const rows: Row[] = [];
  let plan = generatePlacementRound1(EIGHT);
  for (let r = 0; r < count; r++) {
    rows.push(rowFor(plan, r + 1));
    if (r < count - 1) {
      plan = generatePlacementNextRound(
        plan,
        rows[r].pairings
          .filter((p) => p.blackPlayerId !== null)
          .map((p) => ({ slotNumber: p.koBracketSlot!, winnerId: p.whitePlayerId })),
      );
    }
  }
  return rows;
}

function ctx(rows: Row[], opts: { roster?: string[] } = {}): StageContext {
  const roster = opts.roster ?? EIGHT;
  return {
    tournament: { id: "t1", status: "IN_PROGRESS" } as never,
    stage: {
      id: "s-placement",
      index: 1,
      rounds: 0,
      status: "ACTIVE",
      config: { pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" },
    } as never,
    slots: roster.map((playerId, i) => ({
      seed: i + 1,
      playerId,
      teamId: null,
    })) as never,
    groups: [],
    db: {
      round: {
        findMany: vi.fn().mockResolvedValue(rows),
      },
    } as never,
  };
}

const engine = getStageEngine("PLACEMENT_BRACKET");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("PlacementBracketStageEngine", () => {
  test("is registered for PLACEMENT_BRACKET", () => {
    expect(engine.system).toBe("PLACEMENT_BRACKET");
  });

  test("isComplete is false before the bracket is finished", async () => {
    expect(await engine.isComplete(ctx([]))).toBe(false);
    expect(await engine.isComplete(ctx(playedRows(2)))).toBe(false);
  });

  test("isComplete is true once every place is decided", async () => {
    expect(await engine.isComplete(ctx(playedRows(3)))).toBe(true);
  });

  test("rankStage decides every place 1..N once the bracket is done", async () => {
    const ranking = await engine.rankStage(ctx(playedRows(3)));
    expect(ranking.map((r) => [r.playerId, r.rank])).toEqual([
      ["p1", 1],
      ["p2", 2],
      ["p4", 3],
      ["p3", 4],
      ["p8", 5],
      ["p7", 6],
      ["p5", 7],
      ["p6", 8],
    ]);
    // Placement has no score column — the place IS the result.
    expect(ranking.every((r) => r.score === 0 && r.tiebreaks.length === 0)).toBe(true);
  });

  test("rankStage mid-bracket reports the place range each entrant is still in", async () => {
    const ranking = await engine.rankStage(ctx(playedRows(2)));
    const byPlayer = new Map(ranking.map((r) => [r.playerId, r.rank]));
    // After two rounds the eight are in four pairs: 1–2, 3–4, 5–6, 7–8.
    expect(byPlayer.get("p1")).toBe(1);
    expect(byPlayer.get("p2")).toBe(1);
    expect(byPlayer.get("p4")).toBe(3);
    expect(byPlayer.get("p5")).toBe(7);
    expect(ranking).toHaveLength(8);
  });

  test("only this stage's placement rounds are read", async () => {
    const c = ctx(playedRows(1));
    await engine.isComplete(c);
    const findMany = (c.db as unknown as { round: { findMany: ReturnType<typeof vi.fn> } }).round
      .findMany;
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tournamentId: "t1",
          stageId: "s-placement",
          koBracketType: "PLACEMENT",
        }),
      }),
    );
  });

  test("generateNextRound is still the rounds route's job", async () => {
    await expect(engine.generateNextRound(ctx([]))).rejects.toMatchObject({
      code: "NOT_IMPLEMENTED",
    });
  });

  test("a team roster is refused with a typed error", async () => {
    const c = ctx([]);
    (c as { slots: unknown }).slots = [{ seed: 1, playerId: null, teamId: "team-a" }];
    await expect(engine.rankStage(c)).rejects.toMatchObject({
      code: "TEAM_PLACEMENT_UNSUPPORTED",
    });
  });
});
