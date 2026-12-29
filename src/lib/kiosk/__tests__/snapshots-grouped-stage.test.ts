import { describe, test, expect, vi, beforeEach } from "vitest";

/**
 * Kiosk snapshots of a GROUPED round-robin stage (docs/plans/open-issues-after-
 * refactoring.md A12): one table per `StageGroup`, in `StageGroup.index`
 * order, with exactly the entrants, ranks and tiebreaks `loadStageStandings`
 * (src/lib/stages/standings.ts) answers for the same stage — the arbiter
 * standings, the standings API and the public standings page.
 *
 * Pipelines (on the in-memory db of
 * `src/lib/stages/__tests__/helpers/pipeline-fixture.ts`, real score
 * calculators replaced by the recording fakes, which rank the field they are
 * given in pool order):
 *  - GROUPS_TO_KO, individual: grouped ROUND_ROBIN at index 0 (rounds 1–2
 *    COMPLETED, 3 PAIRED) → KNOCKOUT;
 *  - GROUPS_TO_KO, team: grouped RR_TEAM at index 0 → KNOCKOUT_TEAM;
 *  - Swiss qualifier → grouped ROUND_ROBIN at index 1 (round 3 COMPLETED).
 * The groups are stored out of index order, so the order is the loader's.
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
// The category filter (`filterRowsByCategoryId`): the real one classifies by
// age / rating / gender rows the in-memory db does not carry; this fake keeps
// the listed players and re-ranks them 1..n as the real one does. An id it
// does not know leaves the rows unchanged (the real rule for an unknown id).
const CATEGORY_MEMBERS: Record<string, string[]> = { "c-p1p3": ["p1", "p3"], "c-p4": ["p4"] };
vi.mock("@/lib/category/load-filter", () => ({
  filterRowsByCategoryId: async <T extends { playerId: string; rank: number }>(
    rows: T[],
    _tournamentId: string,
    categoryId: string | undefined,
  ): Promise<T[]> => {
    const members = categoryId ? CATEGORY_MEMBERS[categoryId] : undefined;
    if (!members) return rows;
    return rows.filter((r) => members.includes(r.playerId)).map((r, i) => ({ ...r, rank: i + 1 }));
  },
}));

import { db } from "@/lib/db";
import type { Stage, Tournament } from "@/generated/prisma/client";
import { getCrosstableSnapshot, getStandingsSnapshot } from "@/lib/kiosk/snapshots";
import { loadStageStandings } from "@/lib/stages/standings";
import {
  PLAYERS,
  TEAMS,
  installPipeline,
  stage,
  type FakeGroup,
  type FakeSlot,
  type PipelineFixture,
} from "@/lib/stages/__tests__/helpers/pipeline-fixture";

type Stub = Parameters<typeof installPipeline>[0];
const stub = db as unknown as Stub;

const META = {
  id: "t1",
  name: "Group Open",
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

function groups(stageId: string): FakeGroup[] {
  // Stored B before A: the snapshot must follow StageGroup.index.
  return [
    { id: "gB", stageId, index: 1, label: "Gruppe B" },
    { id: "gA", stageId, index: 0, label: "Gruppe A" },
  ];
}

function slots(stageId: string, entries: [string, string | null][], kind: "individual" | "team"): FakeSlot[] {
  return entries.map(([id, groupId], i) => ({
    stageId,
    seed: i + 1,
    playerId: kind === "individual" ? id : null,
    teamId: kind === "team" ? id : null,
    groupId,
  }));
}

/** GROUPS_TO_KO: the grouped round robin is stage 0. */
function groupsToKo(team: boolean): PipelineFixture {
  return {
    tournament: { ...META, type: team ? "RR_TEAM" : "ROUND_ROBIN" },
    stages: [
      stage({ id: "s0", index: 0, name: "Gruppenphase", pairingSystem: team ? "RR_TEAM" : "ROUND_ROBIN", status: "ACTIVE" }),
      stage({ id: "s1", index: 1, name: "Finale", pairingSystem: team ? "KNOCKOUT_TEAM" : "KNOCKOUT", status: "PENDING" }),
    ],
    rounds: [
      { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 3, status: "PAIRED", stageId: "s0" },
    ],
    slots: team
      ? slots("s0", [["t1", "gA"], ["t2", "gB"], ["t3", "gA"]], "team")
      : slots("s0", [["p1", "gA"], ["p2", "gB"], ["p3", "gB"], ["p4", "gA"]], "individual"),
    groups: groups("s0"),
    players: PLAYERS,
    teams: TEAMS,
  };
}

/** Swiss qualifier → grouped round robin at index 1. */
function swissToGroups(): PipelineFixture {
  return {
    tournament: { ...META, type: "SWISS" },
    stages: [
      stage({ id: "s0", index: 0, name: "Vorrunde", pairingSystem: "SWISS", status: "COMPLETED" }),
      stage({ id: "s1", index: 1, name: "Endrunde", pairingSystem: "ROUND_ROBIN", status: "ACTIVE" }),
    ],
    rounds: [
      { roundNumber: 1, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 2, status: "COMPLETED", stageId: "s0" },
      { roundNumber: 3, status: "COMPLETED", stageId: "s1" },
      { roundNumber: 4, status: "PAIRED", stageId: "s1" },
    ],
    slots: slots("s1", [["p1", "gA"], ["p2", "gB"], ["p3", "gA"], ["p4", "gB"]], "individual"),
    groups: groups("s1"),
    players: PLAYERS,
    teams: TEAMS,
  };
}

function stageRow(f: PipelineFixture, id: string): Stage {
  const row = f.stages.find((s) => s.id === id)!;
  return { tournamentId: "t1", transitionRule: null, parentStageId: null, config: null, ...row } as unknown as Stage;
}

/** What `loadStageStandings` ranks per group: label, then [rank, entrant id] per row. */
async function stageTableGroups(f: PipelineFixture, stageId: string) {
  installPipeline(stub, f);
  const table = await loadStageStandings(f.tournament as unknown as Tournament, stageRow(f, stageId), {
    client: db as never,
  });
  if (table.variant !== "grouped") throw new Error(`expected grouped, got ${table.variant}`);
  return table.groups.map((g) => ({
    label: g.label,
    rows: (g.standings.rows as { rank: number; playerId?: string; teamId?: string }[]).map((r) => [
      r.rank,
      r.playerId ?? r.teamId,
    ]),
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("kiosk standings snapshot of a grouped stage", () => {
  test("GROUPS_TO_KO (individual, stage 0): one table per group, in StageGroup.index order", async () => {
    installPipeline(stub, groupsToKo(false));
    const snap = await getStandingsSnapshot("t1");
    expect(snap).toMatchObject({
      variant: "grouped",
      kind: "individual",
      round: 2,
      totalRounds: 5,
      stageId: "s0",
      stageName: "Gruppenphase",
      groups: [
        {
          groupId: "gA",
          index: 0,
          label: "Gruppe A",
          rows: [
            { rank: 1, playerId: "p1", name: "Anna", withdrawn: false },
            { rank: 2, playerId: "p4", name: "Dora", withdrawn: true },
          ],
          tiebreakColumns: [],
        },
        {
          groupId: "gB",
          index: 1,
          label: "Gruppe B",
          rows: [
            { rank: 1, playerId: "p2", name: "Bert", withdrawn: false },
            { rank: 2, playerId: "p3", name: "Cleo", withdrawn: false },
          ],
          tiebreakColumns: [],
        },
      ],
    });
  });

  test("the same groups, entrants and ranks as loadStageStandings (individual, stage 0)", async () => {
    const expected = await stageTableGroups(groupsToKo(false), "s0");
    installPipeline(stub, groupsToKo(false));
    const snap = await getStandingsSnapshot("t1");
    if (snap.variant !== "grouped") throw new Error(`expected grouped, got ${snap.variant}`);
    expect(
      snap.groups.map((g) => ({ label: g.label, rows: g.rows.map((r) => [r.rank, "playerId" in r ? r.playerId : r.teamId]) })),
    ).toEqual(expected);
  });

  test("GROUPS_TO_KO (team, RR_TEAM stage 0): team rows per group, as loadStageStandings", async () => {
    const expected = await stageTableGroups(groupsToKo(true), "s0");
    installPipeline(stub, groupsToKo(true));
    const snap = await getStandingsSnapshot("t1");
    expect(snap).toMatchObject({
      variant: "grouped",
      kind: "team",
      round: 2,
      groups: [
        { label: "Gruppe A", rows: [{ rank: 1, teamId: "t1", name: "Rooks" }, { rank: 2, teamId: "t3", name: "Bishops" }] },
        { label: "Gruppe B", rows: [{ rank: 1, teamId: "t2", name: "Knights" }] },
      ],
    });
    if (snap.variant !== "grouped") throw new Error("expected grouped");
    expect(
      snap.groups.map((g) => ({ label: g.label, rows: g.rows.map((r) => [r.rank, "teamId" in r ? r.teamId : r.playerId]) })),
    ).toEqual(expected);
  });

  test("a grouped stage past index 0 (Swiss → grouped round robin): per group, on the stage's rounds only", async () => {
    const expected = await stageTableGroups(swissToGroups(), "s1");
    installPipeline(stub, swissToGroups());
    const snap = await getStandingsSnapshot("t1");
    expect(snap).toMatchObject({ variant: "grouped", kind: "individual", round: 3, stageName: "Endrunde" });
    if (snap.variant !== "grouped") throw new Error("expected grouped");
    expect(snap.groups.map((g) => ({ label: g.label, rows: g.rows.map((r) => [r.rank, "playerId" in r ? r.playerId : r.teamId]) }))).toEqual(
      expected,
    );
    expect(expected).toEqual([
      { label: "Gruppe A", rows: [[1, "p1"], [2, "p3"]] },
      { label: "Gruppe B", rows: [[1, "p2"], [2, "p4"]] },
    ]);
  });

  test("a grouped row carries only the public row fields (no PII widening)", async () => {
    installPipeline(stub, groupsToKo(false));
    const snap = await getStandingsSnapshot("t1");
    if (snap.variant !== "grouped") throw new Error("expected grouped");
    for (const group of snap.groups) {
      expect(Object.keys(group).sort()).toEqual(
        ["groupId", "index", "label", "rows", "tiebreakColumns", "tiebreaksDroppedUnrated"].sort(),
      );
      for (const row of group.rows) {
        expect(Object.keys(row).sort()).toEqual(["name", "playerId", "rank", "rating", "score", "tiebreaks", "withdrawn"]);
      }
    }
  });

  test("grouped team rows and crosstable rows carry the fields of the ungrouped rows only (PII, review finding 8)", async () => {
    // The same pipeline without its groups answers the ungrouped variants: the
    // grouped rows may not carry a key those rows do not.
    const ungrouped = (team: boolean) => ({ ...groupsToKo(team), groups: [] });
    const keysOf = (rows: object[]) => [...new Set(rows.flatMap((r) => Object.keys(r)))].sort();
    /** Keys of the cells of crosstable rows (the opponents' results). */
    const cellKeysOf = (rows: object[]) =>
      [
        ...new Set(
          rows.flatMap((r) =>
            Object.values(r)
              .filter((v): v is object[] => Array.isArray(v))
              .flatMap((cells) => cells.filter((c) => c && typeof c === "object").flatMap((c) => Object.keys(c))),
          ),
        ),
      ].sort();

    for (const team of [false, true]) {
      installPipeline(stub, ungrouped(team));
      const flat = await getStandingsSnapshot("t1");
      installPipeline(stub, groupsToKo(team));
      const grouped = await getStandingsSnapshot("t1");
      if (flat.variant === "grouped" || flat.variant === "wam" || grouped.variant !== "grouped") {
        throw new Error("expected an ungrouped and a grouped standings snapshot");
      }
      expect(keysOf(grouped.groups.flatMap((g) => g.rows as object[]))).toEqual(keysOf(flat.rows as object[]));

      installPipeline(stub, ungrouped(team));
      const flatCross = await getCrosstableSnapshot("t1");
      installPipeline(stub, groupsToKo(team));
      const groupedCross = await getCrosstableSnapshot("t1");
      if (flatCross.variant === "grouped" || groupedCross.variant !== "grouped") {
        throw new Error("expected an ungrouped and a grouped crosstable snapshot");
      }
      const groupedRows = groupedCross.groups.flatMap((g) => g.rows as object[]);
      expect(groupedRows.length).toBeGreaterThan(0);
      expect(keysOf(groupedRows)).toEqual(keysOf(flatCross.rows as object[]));
      expect(cellKeysOf(groupedRows)).toEqual(cellKeysOf(flatCross.rows as object[]));
    }
  });

  test("?category= keeps each group's rows of the category, re-ranked within the group (review finding 5)", async () => {
    installPipeline(stub, groupsToKo(false));
    const snap = await getStandingsSnapshot("t1", undefined, "c-p1p3");
    if (snap.variant !== "grouped") throw new Error(`expected grouped, got ${snap.variant}`);
    expect(snap.groups.map((g) => [g.label, g.rows.map((r) => [r.rank, "playerId" in r ? r.playerId : r.teamId])])).toEqual([
      ["Gruppe A", [[1, "p1"]]],
      ["Gruppe B", [[1, "p3"]]],
    ]);
  });

  test("?category= leaves out a group without a member of the category", async () => {
    installPipeline(stub, groupsToKo(false));
    const snap = await getStandingsSnapshot("t1", undefined, "c-p4");
    if (snap.variant !== "grouped") throw new Error(`expected grouped, got ${snap.variant}`);
    expect(snap.groups.map((g) => [g.label, g.rows.map((r) => [r.rank, "playerId" in r ? r.playerId : r.teamId])])).toEqual([
      ["Gruppe A", [[1, "p4"]]],
    ]);
  });

  test("no completed round yet: the ungrouped empty state, as before", async () => {
    const f = groupsToKo(false);
    f.rounds = [{ roundNumber: 1, status: "PAIRED", stageId: "s0" }];
    installPipeline(stub, f);
    const snap = await getStandingsSnapshot("t1");
    expect(snap).toMatchObject({ variant: "individual", round: null, rows: [] });
  });
});

describe("kiosk crosstable snapshot of a grouped stage", () => {
  /** Per group: label, [rank, entrant id] per row, and the width of every row's cells. */
  function crosstableGroups(snap: Awaited<ReturnType<typeof getCrosstableSnapshot>>) {
    if (snap.variant !== "grouped") throw new Error(`expected grouped, got ${snap.variant}`);
    return snap.groups.map((g) => ({
      label: g.label,
      rows: g.rows.map((r) => [r.rank, "playerId" in r ? r.playerId : r.teamId]),
      widths: g.rows.map((r) => r.cells.length),
    }));
  }

  test("GROUPS_TO_KO (individual, stage 0): one crosstable per group, as loadStageStandings ranks it", async () => {
    const expected = await stageTableGroups(groupsToKo(false), "s0");
    installPipeline(stub, groupsToKo(false));
    const snap = await getCrosstableSnapshot("t1");
    expect(snap).toMatchObject({ variant: "grouped", kind: "individual", round: 2, stageName: "Gruppenphase" });
    expect(crosstableGroups(snap)).toEqual(
      expected.map((g) => ({ ...g, widths: g.rows.map(() => g.rows.length) })),
    );
    expect(expected.map((g) => g.label)).toEqual(["Gruppe A", "Gruppe B"]);
  });

  test("GROUPS_TO_KO (team, RR_TEAM stage 0): one team crosstable per group", async () => {
    const expected = await stageTableGroups(groupsToKo(true), "s0");
    installPipeline(stub, groupsToKo(true));
    const snap = await getCrosstableSnapshot("t1");
    expect(snap).toMatchObject({ variant: "grouped", kind: "team", round: 2 });
    expect(crosstableGroups(snap)).toEqual([
      { label: "Gruppe A", rows: [[1, "t1"], [2, "t3"]], widths: [2, 2] },
      { label: "Gruppe B", rows: [[1, "t2"]], widths: [1] },
    ]);
    expect(expected.map((g) => g.rows)).toEqual([[[1, "t1"], [2, "t3"]], [[1, "t2"]]]);
  });

  test("a grouped stage past index 0: per group, on the stage's rounds", async () => {
    const expected = await stageTableGroups(swissToGroups(), "s1");
    installPipeline(stub, swissToGroups());
    const snap = await getCrosstableSnapshot("t1");
    expect(snap).toMatchObject({ variant: "grouped", kind: "individual", round: 3 });
    expect(crosstableGroups(snap)).toEqual(
      expected.map((g) => ({ ...g, widths: g.rows.map(() => g.rows.length) })),
    );
  });
});
