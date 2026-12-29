import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * The roster half of the Endstand on a TEAM pipeline
 * (docs/plans/entropy-refactoring-round-2.md, Issue 5 fix round): both
 * loaders — `loadFinalRanking` and the kiosk's `loadKioskFinalRanking` — read
 * each stage's StageSlot roster by the pipeline's kind (team ids). A roster
 * team the stage's ranking does not list yet still counts as having reached
 * that stage ("still competing" there, placed at the top of that stage's
 * segment), not as eliminated at the stage before.
 *
 * Pipeline (in-memory db of ./helpers/pipeline-fixture.ts): SWISS_TEAM
 * qualifier ranks t1, t2, t3; the KNOCKOUT_TEAM final (COMPLETED, so the
 * Endstand is FINAL) has t1 and t2 on its roster but ranks only t1.
 */

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/stages/registry", () => ({
  getStageEngine: vi.fn((system: string) => ({
    isComplete: async () => true,
    rankStage: async () =>
      system === "SWISS_TEAM"
        ? [
            { rank: 1, teamId: "t1", score: 4, tiebreaks: [] },
            { rank: 2, teamId: "t2", score: 3, tiebreaks: [] },
            { rank: 3, teamId: "t3", score: 1, tiebreaks: [] },
          ]
        : [{ rank: 1, teamId: "t1", score: 1, tiebreaks: [] }],
  })),
}));

import { db } from "@/lib/db";
import type { Tournament } from "@/generated/prisma/client";
import { loadFinalRanking } from "@/lib/stages/final-ranking";
import { loadKioskFinalRanking } from "@/lib/kiosk/final-ranking";
import { loadKioskStages } from "@/lib/kiosk/stage-pipeline";
import { PLAYERS, TEAMS, installPipeline, stage } from "./helpers/pipeline-fixture";

type Stub = Parameters<typeof installPipeline>[0];

const TOURNAMENT = { id: "t1", name: "Team Cup", type: "SWISS_TEAM", rounds: 4 };

beforeEach(() => {
  vi.clearAllMocks();
  installPipeline(db as unknown as Stub, {
    tournament: TOURNAMENT,
    stages: [
      stage({ id: "s0", index: 0, name: "Qualifier", pairingSystem: "SWISS_TEAM", status: "COMPLETED" }),
      stage({ id: "s1", index: 1, name: "Final", pairingSystem: "KNOCKOUT_TEAM", status: "COMPLETED" }),
    ],
    rounds: [
      { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 3, status: "COMPLETED", stageId: "s1" },
    ],
    slots: [
      { stageId: "s0", seed: 1, playerId: null, teamId: "t1" },
      { stageId: "s0", seed: 2, playerId: null, teamId: "t2" },
      { stageId: "s0", seed: 3, playerId: null, teamId: "t3" },
      { stageId: "s1", seed: 1, playerId: null, teamId: "t1", entryRank: 1 },
      { stageId: "s1", seed: 2, playerId: null, teamId: "t2", entryRank: 2 },
    ],
    groups: [],
    players: PLAYERS,
    teams: TEAMS,
  });
});

describe("a roster team without a ranking entry reached the final", () => {
  test("loadFinalRanking", async () => {
    const final = await loadFinalRanking(TOURNAMENT as unknown as Tournament, db as never);
    expect(final.status).toBe("FINAL");
    expect(
      final.entries.map((e) => [e.rank, e.entrantId, e.exitStageName, e.stillCompeting ?? false]),
    ).toEqual([
      [1, "t2", "Final", true],
      [2, "t1", "Final", false],
      [3, "t3", "Qualifier", false],
    ]);
  });

  test("the kiosk's loadKioskFinalRanking", async () => {
    const rows = await loadKioskFinalRanking("t1", await loadKioskStages("t1"));
    expect(rows?.map((r) => [r.rank, r.entrantId, r.name, r.exitStageName])).toEqual([
      [1, "t2", "Knights", "Final"],
      [2, "t1", "Rooks", "Final"],
      [3, "t3", "Bishops", "Qualifier"],
    ]);
  });
});
