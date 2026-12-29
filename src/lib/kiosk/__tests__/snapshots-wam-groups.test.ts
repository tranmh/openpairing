import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Kiosk snapshots of a WAM stage (final review, finding 2): its groups are the
 * `Player.group` labels (no `StageGroup` rows). The standings snapshot answers
 * the WAM group tables (`variant: "wam"`, as before); the crosstable snapshot
 * answers one matrix per WAM group (`variant: "grouped"`), in the WAM group
 * order, ranked as the WAM group tables — never one matrix across groups
 * that did not play each other. A WAM → knockout pipeline in its group phase
 * and a plain WAM (one stage).
 */

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/server-page")).createDbStub() }));
vi.mock("@/lib/tiebreak/calculator", async () => ({
  calculateStandings: (await import("@/lib/stages/__tests__/helpers/pipeline-fixture")).fakeCalculators
    .calculateStandings,
}));
vi.mock("@/lib/tiebreak/team-calculator", async () => ({
  calculateTeamStandings: (await import("@/lib/stages/__tests__/helpers/pipeline-fixture")).fakeCalculators
    .calculateTeamStandings,
}));
// The WAM group tables: each label's players, ranked in pool order.
vi.mock("@/lib/wam/wam-calculator", async () => {
  const { recorder } = await import("@/lib/stages/__tests__/helpers/pipeline-fixture");
  const { compareWamGroupNames } = await import("@/lib/wam/group-order");
  return {
    isWamGroupRound: () => true,
    calculateWamStandings: vi.fn(async () => {
      const players = recorder.fixture!.players as { id: string; name: string; active: boolean; group?: string | null }[];
      const labels = [...new Set(players.map((p) => p.group).filter((g): g is string => !!g))].sort(compareWamGroupNames);
      return {
        groups: labels.map((groupName) => {
          const members = players.filter((p) => p.group === groupName);
          return {
            groupName,
            playerCount: members.length,
            totalRounds: 3,
            completedRounds: 2,
            standings: {
              rows: members.map((p, i) => ({
                rank: i + 1,
                playerId: p.id,
                name: p.name,
                rating: 0,
                score: 0,
                tiebreaks: [],
                withdrawn: !p.active,
              })),
              tiebreakColumns: [],
            },
          };
        }),
      };
    }),
  };
});

import { db } from "@/lib/db";
import { getCrosstableSnapshot, getStandingsSnapshot } from "@/lib/kiosk/snapshots";
import { installPipeline, stage, type PipelineFixture } from "@/lib/stages/__tests__/helpers/pipeline-fixture";

type Stub = Parameters<typeof installPipeline>[0];
const stub = db as unknown as Stub;

const META = {
  id: "t1",
  name: "WAM Open",
  rounds: 5,
  koBracketFormat: null,
  koGrandFinalMode: null,
  ratedFide: false,
  fideRatingType: "STANDARD",
  sortingDisplay: "NATIONAL_RATING",
  chess960: false,
  chess960Mode: null,
  chess960Sp: null,
  koTotalRounds: 1,
};

// "Gruppe 10" after "Gruppe 2": the WAM group order (numbers as numbers).
const PLAYERS = [
  { id: "p1", name: "Anna", active: true, group: "Gruppe 10" },
  { id: "p2", name: "Bert", active: true, group: "Gruppe 2" },
  { id: "p3", name: "Cleo", active: true, group: "Gruppe 10" },
  { id: "p4", name: "Dora", active: true, group: "Gruppe 2" },
];

function wam(pipeline: boolean): PipelineFixture {
  return {
    tournament: { ...META, type: "WAM" },
    stages: pipeline
      ? [
          stage({ id: "s0", index: 0, name: "Gruppenphase", pairingSystem: "WAM", status: "ACTIVE" }),
          stage({ id: "s1", index: 1, name: "Finale", pairingSystem: "KNOCKOUT", status: "PENDING" }),
        ]
      : [stage({ id: "s0", index: 0, name: "Hauptturnier", pairingSystem: "WAM", status: "ACTIVE" })],
    rounds: [
      { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 3, status: "PAIRED", stageId: "s0" },
    ],
    slots: [],
    groups: [],
    players: PLAYERS,
    teams: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe.each([
  ["WAM → knockout in its group phase", true],
  ["plain WAM", false],
] as const)("%s", (_name, pipeline) => {
  test("crosstable: one matrix per WAM group, in the WAM group order", async () => {
    installPipeline(stub, wam(pipeline));
    const snap = await getCrosstableSnapshot("t1");
    expect(snap.variant).toBe("grouped");
    if (snap.variant !== "grouped") return;
    expect(snap.kind).toBe("individual");
    expect(snap.round).toBe(2);
    expect(
      snap.groups.map((g) => ({ groupId: g.groupId, index: g.index, label: g.label, ids: g.rows.map((r) => ("playerId" in r ? r.playerId : null)) })),
    ).toEqual([
      { groupId: "Gruppe 2", index: 0, label: "Gruppe 2", ids: ["p2", "p4"] },
      { groupId: "Gruppe 10", index: 1, label: "Gruppe 10", ids: ["p1", "p3"] },
    ]);
    if (!pipeline) {
      // A single-stage tournament still answers no stage context.
      expect(snap).not.toHaveProperty("stages");
      expect(snap).not.toHaveProperty("activeStageId");
    }
  });

  test("standings: the WAM group tables (variant wam), as before", async () => {
    installPipeline(stub, wam(pipeline));
    const snap = await getStandingsSnapshot("t1");
    expect(snap.variant).toBe("wam");
    if (snap.variant !== "wam") return;
    expect(snap.groups.map((g) => g.groupName)).toEqual(["Gruppe 2", "Gruppe 10"]);
  });
});

test("a WAM with one group label: one crosstable, as before", async () => {
  const f = wam(false);
  f.players = PLAYERS.map((p) => ({ ...p, group: "Gruppe 2" }));
  installPipeline(stub, f);
  const snap = await getCrosstableSnapshot("t1");
  expect(snap.variant).toBe("individual");
});
