import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * The Endstand of a WAM → knockout pipeline (A9, docs/plans/
 * open-issues-after-refactoring.md): stage 0 is the WAM (its groups are the
 * `Player.group` labels, ranked by the real WAM stage engine over a mocked
 * group calculator), stage 1 the knockout of the best two of each group.
 *
 * The qualifiers are placed by the bracket; the players the cut left behind
 * rank below them, by group rank first (every group's seconds before every
 * group's thirds, whatever the group size), then by the WAM table's score and
 * tiebreaks. A withdrawn group player keeps the place the group table gave
 * them. Before the WAM stage had an engine ranking, `loadFinalRanking`
 * swallowed its NOT_IMPLEMENTED and listed every non-qualifier as "still
 * competing", ordered by seed.
 *
 * Groups: A = a1..a4, B = b1..b3 (different sizes); b2 (B rank 2) withdrew
 * after the group phase, so b3 took B's second seat.
 */

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/wam/wam-calculator", () => ({ calculateWamStandings: vi.fn() }));
vi.mock("@/lib/stages/registry", async () => {
  const { createWamStageEngine } = await import("@/lib/stages/engines/wam-stage");
  const wam = createWamStageEngine();
  return {
    getStageEngine: vi.fn((system: string) =>
      system === "WAM"
        ? wam
        : {
            isComplete: async () => true,
            // The knockout: a1 beat b3 in the final, the semi-final losers share 3rd.
            rankStage: async () => [
              { rank: 1, playerId: "a1", score: 0, tiebreaks: [] },
              { rank: 2, playerId: "b3", score: 0, tiebreaks: [] },
              { rank: 3, playerId: "a2", score: 0, tiebreaks: [] },
              { rank: 3, playerId: "b1", score: 0, tiebreaks: [] },
            ],
          },
    ),
  };
});

import { db } from "@/lib/db";
import type { Tournament } from "@/generated/prisma/client";
import { loadFinalRanking } from "@/lib/stages/final-ranking";
import { loadKioskFinalRanking } from "@/lib/kiosk/final-ranking";
import { loadKioskStages } from "@/lib/kiosk/stage-pipeline";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import { installPipeline, stage } from "./helpers/pipeline-fixture";

type Stub = Parameters<typeof installPipeline>[0];

const TOURNAMENT = { id: "t1", name: "WAM Cup", type: "WAM", rounds: 5 };
const SB = "SONNEBORN_BERGER" as const;

function row(playerId: string, rank: number, score: number, extra: Record<string, unknown> = {}) {
  return { rank, playerId, name: playerId, score, tiebreaks: [{ type: SB, value: score * 2 }], ...extra };
}

const PLAYERS = ["a1", "a2", "a3", "a4", "b1", "b2", "b3"].map((id) => ({
  id,
  name: id.toUpperCase(),
  active: id !== "b2",
}));

beforeEach(() => {
  vi.clearAllMocks();
  installPipeline(db as unknown as Stub, {
    tournament: TOURNAMENT,
    stages: [
      stage({ id: "s0", index: 0, name: "Gruppen", pairingSystem: "WAM", status: "COMPLETED", rounds: 3 }),
      stage({ id: "s1", index: 1, name: "K.-o.", pairingSystem: "KNOCKOUT", status: "COMPLETED", rounds: 2 }),
    ],
    rounds: [
      { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 3, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 4, status: "COMPLETED", stageId: "s1" },
      { roundNumber: 5, status: "COMPLETED", stageId: "s1" },
    ],
    slots: [
      ...PLAYERS.map((p, i) => ({ stageId: "s0", seed: i + 1, playerId: p.id, teamId: null })),
      { stageId: "s1", seed: 1, playerId: "a1", teamId: null, entryRank: 1 },
      { stageId: "s1", seed: 2, playerId: "b1", teamId: null, entryRank: 1 },
      { stageId: "s1", seed: 3, playerId: "a2", teamId: null, entryRank: 2 },
      { stageId: "s1", seed: 4, playerId: "b3", teamId: null, entryRank: 3 },
    ],
    groups: [],
    players: PLAYERS,
    teams: [],
  });
  vi.mocked(calculateWamStandings).mockResolvedValue({
    groups: [
      {
        groupName: "A",
        playerCount: 4,
        totalRounds: 3,
        completedRounds: 3,
        standings: {
          rows: [row("a1", 1, 3), row("a2", 2, 2), row("a3", 3, 1), row("a4", 4, 0)],
          tiebreakColumns: [],
        },
      },
      {
        groupName: "B",
        playerCount: 3,
        totalRounds: 3,
        completedRounds: 2,
        standings: {
          rows: [row("b1", 1, 2), row("b2", 2, 1.5, { withdrawn: true }), row("b3", 3, 0.5)],
          tiebreakColumns: [],
        },
      },
    ],
  } as never);
});

const EXPECTED = [
  [1, "a1", "K.-o."],
  [2, "b3", "K.-o."],
  [3, "a2", "K.-o."],
  [3, "b1", "K.-o."],
  // Left behind by the cut: group rank 2 (the withdrawn b2) before rank 3 (a3) before rank 4.
  [5, "b2", "Gruppen"],
  [6, "a3", "Gruppen"],
  [7, "a4", "Gruppen"],
];

describe("the Endstand of a WAM → knockout pipeline", () => {
  test("loadFinalRanking: the bracket places the qualifiers, group rank then the WAM table the rest", async () => {
    const final = await loadFinalRanking(TOURNAMENT as unknown as Tournament, db as never);
    expect(final.status).toBe("FINAL");
    expect(final.entries.map((e) => [e.rank, e.entrantId, e.exitStageName])).toEqual(EXPECTED);
    expect(final.entries.some((e) => e.stillCompeting)).toBe(false);
    expect(final.entries.find((e) => e.entrantId === "b2")).toMatchObject({ withdrawn: true, groupLabel: "B" });
  });

  test("the kiosk's loadKioskFinalRanking agrees", async () => {
    const rows = await loadKioskFinalRanking("t1", await loadKioskStages("t1"));
    expect(rows?.map((r) => [r.rank, r.entrantId, r.exitStageName])).toEqual(EXPECTED);
  });
});

// Review finding 4: a player without a group (no table, no group game) is a
// non-qualifier ranked after every grouped one — never "still competing",
// whether the WAM stage's roster holds a slot for them or not.
describe("a player without a group in the Endstand of a WAM → knockout pipeline", () => {
  function withUngrouped(slot: boolean) {
    const stub = db as unknown as Stub;
    const players = [...PLAYERS, { id: "x1", name: "X1", active: true }];
    installPipeline(stub, {
      tournament: TOURNAMENT,
      stages: [
        stage({ id: "s0", index: 0, name: "Gruppen", pairingSystem: "WAM", status: "COMPLETED", rounds: 3 }),
        stage({ id: "s1", index: 1, name: "K.-o.", pairingSystem: "KNOCKOUT", status: "COMPLETED", rounds: 2 }),
      ],
      rounds: [1, 2, 3, 4, 5].map((n) => ({ roundNumber: n, status: "COMPLETED" as const, stageId: n <= 3 ? "s0" : "s1" })),
      slots: [
        ...players
          .filter((p) => slot || p.id !== "x1")
          .map((p, i) => ({ stageId: "s0", seed: i + 1, playerId: p.id, teamId: null })),
        { stageId: "s1", seed: 1, playerId: "a1", teamId: null, entryRank: 1 },
        { stageId: "s1", seed: 2, playerId: "b1", teamId: null, entryRank: 1 },
        { stageId: "s1", seed: 3, playerId: "a2", teamId: null, entryRank: 2 },
        { stageId: "s1", seed: 4, playerId: "b3", teamId: null, entryRank: 3 },
      ],
      groups: [],
      players,
      teams: [],
    });
    vi.mocked(calculateWamStandings).mockResolvedValue({
      groups: [
        {
          groupName: "A",
          playerCount: 4,
          totalRounds: 3,
          completedRounds: 3,
          standings: {
            rows: [row("a1", 1, 3), row("a2", 2, 2), row("a3", 3, 1), row("a4", 4, 0)],
            tiebreakColumns: [],
          },
        },
        {
          groupName: "B",
          playerCount: 3,
          totalRounds: 3,
          completedRounds: 2,
          standings: {
            rows: [row("b1", 1, 2), row("b2", 2, 1.5, { withdrawn: true }), row("b3", 3, 0.5)],
            tiebreakColumns: [],
          },
        },
      ],
      ungrouped: [{ playerId: "x1", active: true }],
    } as never);
  }

  for (const slot of [true, false]) {
    test(`${slot ? "with" : "without"} a slot on the WAM stage: after every grouped non-qualifier, not still competing`, async () => {
      withUngrouped(slot);
      const final = await loadFinalRanking(TOURNAMENT as unknown as Tournament, db as never);
      expect(final.entries.map((e) => [e.rank, e.entrantId, e.exitStageName])).toEqual([
        ...EXPECTED,
        [8, "x1", "Gruppen"],
      ]);
      expect(final.entries.some((e) => e.stillCompeting)).toBe(false);
      expect(final.status).toBe("FINAL");
    });
  }
});
