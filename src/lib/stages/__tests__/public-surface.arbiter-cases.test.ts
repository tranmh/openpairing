import { describe, it, expect, vi } from "vitest";

/**
 * Arbiter-view cases for the stage read model of the public standings /
 * crosstable / kiosk (`stages/public-surface.ts`): what the hall screen and the
 * public page show while the arbiter runs a multi-stage event, and which
 * entrants each table covers. Driven against an in-memory client that applies
 * `where` / `orderBy`, so a wrong query shape shows as wrong rows.
 */

vi.mock("@/lib/db", () => ({ db: {
    // No further stages, no groups (src/lib/follow-up, swiss-groups).
    tournamentFollowUp: { findUnique: async () => null, findFirst: async () => null, findMany: async () => [], count: async () => 0 },
   } }));

import {
  defaultStageRound,
  FINAL_STAGE_PARAM,
  hasKnockoutBracket,
  loadPublicStagePipeline,
  resolvePublicStageScope,
  resolveSingleStageGroups,
  resolveStageView,
  type PublicStagePipeline,
  type PublicStageSummary,
} from "@/lib/stages/public-surface";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";

type RoundStatus = "PENDING" | "PAIRED" | "IN_PROGRESS" | "COMPLETED";

interface StageRow {
  id: string;
  tournamentId: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: "PENDING" | "ACTIVE" | "COMPLETED";
  isPlayoff: boolean;
  rounds: number;
  roundsList: { roundNumber: number; status: RoundStatus }[];
}

interface SlotRow {
  stageId: string;
  seed: number;
  playerId: string | null;
  teamId: string | null;
  groupId: string | null;
}

interface GroupRow {
  id: string;
  stageId: string;
  index: number;
  label: string;
}

function fakeClient(data: { stages?: StageRow[]; slots?: SlotRow[]; groups?: GroupRow[] }) {
  const stages = data.stages ?? [];
  const slots = data.slots ?? [];
  const groups = data.groups ?? [];
  return {
    stage: {
      findMany: vi.fn(async (args: { where: { tournamentId: string } }) =>
        stages
          .filter((s) => s.tournamentId === args.where.tournamentId)
          .sort((a, b) => a.index - b.index)
          .map((s) => ({ ...s, roundsList: [...s.roundsList].sort((a, b) => a.roundNumber - b.roundNumber) })),
      ),
      count: vi.fn(
        async (args: { where: { tournamentId: string; pairingSystem: { in: string[] } } }) =>
          stages.filter(
            (s) => s.tournamentId === args.where.tournamentId && args.where.pairingSystem.in.includes(s.pairingSystem),
          ).length,
      ),
    },
    stageSlot: {
      findMany: vi.fn(async (args: { where: { stageId: string } }) =>
        slots
          .filter((s) => s.stageId === args.where.stageId)
          .sort((a, b) => a.seed - b.seed)
          .map(({ playerId, teamId, groupId }) => ({ playerId, teamId, groupId })),
      ),
    },
    stageGroup: {
      findMany: vi.fn(async (args: { where: { stageId: string } }) =>
        groups
          .filter((g) => g.stageId === args.where.stageId)
          .sort((a, b) => a.index - b.index)
          .map(({ id, index, label }) => ({ id, index, label })),
      ),
    },
  };
}

function stage(over: Partial<StageRow> & Pick<StageRow, "id" | "index">): StageRow {
  return {
    tournamentId: "t1",
    name: `Stage ${over.index}`,
    pairingSystem: "SWISS",
    status: "PENDING",
    isPlayoff: false,
    rounds: 0,
    roundsList: [],
    ...over,
  };
}

const rounds = (...spec: [number, RoundStatus][]) => spec.map(([roundNumber, status]) => ({ roundNumber, status }));

// ---------------------------------------------------------------------------

describe("loadPublicStagePipeline — what the public tab strip shows", () => {
  it("a classic tournament (one stage): no tab strip, even mid-event with rounds", async () => {
    const client = fakeClient({
      stages: [stage({ id: "s0", index: 0, status: "ACTIVE", roundsList: rounds([1, "COMPLETED"], [2, "IN_PROGRESS"]) })],
    });
    const out = await loadPublicStagePipeline("t1", client as never);
    expect(out).toEqual({ multiStage: false, stages: [], activeStageId: null, finalRankingAvailable: false });
  });

  it("other tournaments' stages never leak into the pipeline", async () => {
    const client = fakeClient({
      stages: [
        stage({ id: "mine", index: 0, status: "ACTIVE" }),
        stage({ id: "theirs-0", index: 0, tournamentId: "t2" }),
        stage({ id: "theirs-1", index: 1, tournamentId: "t2" }),
      ],
    });
    expect((await loadPublicStagePipeline("t1", client as never)).multiStage).toBe(false);
  });

  it("Swiss → KO mid-event: round 4 PENDING is neither paired nor completed; the Swiss rounds are", async () => {
    const client = fakeClient({
      stages: [
        stage({
          id: "sw",
          index: 0,
          status: "COMPLETED",
          rounds: 3,
          roundsList: rounds([3, "COMPLETED"], [1, "COMPLETED"], [2, "COMPLETED"]),
        }),
        stage({ id: "ko", index: 1, pairingSystem: "KNOCKOUT", status: "ACTIVE", roundsList: rounds([4, "PENDING"]) }),
      ],
    });
    const out = await loadPublicStagePipeline("t1", client as never);
    expect(out.multiStage).toBe(true);
    expect(out.activeStageId).toBe("ko");
    expect(out.finalRankingAvailable).toBe(false);
    expect(out.stages[0]).toMatchObject({ pairedRoundNumbers: [1, 2, 3], completedRoundNumbers: [1, 2, 3], plannedRounds: 3 });
    expect(out.stages[1]).toMatchObject({ pairedRoundNumbers: [], completedRoundNumbers: [], plannedRounds: 0 });
  });

  it.each([
    ["PENDING", false, false],
    ["PAIRED", true, false],
    ["IN_PROGRESS", true, false],
    ["COMPLETED", true, true],
  ] as const)("a round %s is paired=%s, completed=%s", async (status, paired, completed) => {
    const client = fakeClient({
      stages: [stage({ id: "a", index: 0, status: "ACTIVE", roundsList: rounds([1, status]) }), stage({ id: "b", index: 1 })],
    });
    const out = await loadPublicStagePipeline("t1", client as never);
    expect(out.stages[0].pairedRoundNumbers).toEqual(paired ? [1] : []);
    expect(out.stages[0].completedRoundNumbers).toEqual(completed ? [1] : []);
  });

  it("the whole pipeline finished: the Endstand exists, the last stage is on show", async () => {
    const client = fakeClient({
      stages: [stage({ id: "a", index: 0, status: "COMPLETED" }), stage({ id: "b", index: 1, status: "COMPLETED" })],
    });
    const out = await loadPublicStagePipeline("t1", client as never);
    expect(out.finalRankingAvailable).toBe(true);
    expect(out.activeStageId).toBe("b");
  });

  it("the first stage COMPLETED but the terminal one not: no Endstand yet", async () => {
    const client = fakeClient({
      stages: [
        stage({ id: "a", index: 0, status: "COMPLETED" }),
        stage({ id: "b", index: 1, status: "COMPLETED" }),
        stage({ id: "c", index: 2, status: "PENDING" }),
      ],
    });
    const out = await loadPublicStagePipeline("t1", client as never);
    expect(out.finalRankingAvailable).toBe(false);
    expect(out.activeStageId).toBe("c");
  });

  it("a half-applied transition (two ACTIVE) shows the earlier stage, never throws", async () => {
    const client = fakeClient({
      stages: [
        stage({ id: "a", index: 0, status: "ACTIVE" }),
        stage({ id: "b", index: 1, status: "ACTIVE" }),
        stage({ id: "c", index: 2, status: "PENDING" }),
      ],
    });
    expect((await loadPublicStagePipeline("t1", client as never)).activeStageId).toBe("a");
  });

  it("the playoff flag and names are carried for the tab labels (umlauts kept)", async () => {
    const client = fakeClient({
      stages: [
        stage({ id: "a", index: 0, status: "COMPLETED", name: "Vorrunde Gruppe Süd" }),
        stage({ id: "b", index: 1, status: "ACTIVE", name: "Stichkampf", isPlayoff: true }),
      ],
    });
    const out = await loadPublicStagePipeline("t1", client as never);
    expect(out.stages.map((s) => [s.name, s.isPlayoff])).toEqual([
      ["Vorrunde Gruppe Süd", false],
      ["Stichkampf", true],
    ]);
  });
});

// ---------------------------------------------------------------------------

function summary(over: Partial<PublicStageSummary> & Pick<PublicStageSummary, "id" | "index">): PublicStageSummary {
  return {
    name: `S${over.index}`,
    pairingSystem: "SWISS",
    status: "PENDING",
    isPlayoff: false,
    plannedRounds: 0,
    pairedRoundNumbers: [],
    completedRoundNumbers: [],
    ...over,
  };
}

function pipe(stages: PublicStageSummary[], activeStageId: string | null, finalRankingAvailable = false): PublicStagePipeline {
  return { multiStage: true, stages, activeStageId, finalRankingAvailable };
}

describe("resolveStageView — the ?stage= link of the public page", () => {
  const sw = summary({ id: "sw", index: 0, status: "COMPLETED" });
  const ko = summary({ id: "ko", index: 1, status: "ACTIVE", pairingSystem: "KNOCKOUT" });

  it("?stage=final before the Endstand exists degrades to the live stage", () => {
    expect(resolveStageView(pipe([sw, ko], "ko", false), FINAL_STAGE_PARAM)).toEqual({ view: "stage", stage: ko });
  });

  it("?stage=final once the Endstand exists shows it", () => {
    expect(resolveStageView(pipe([sw, ko], "ko", true), "final")).toEqual({ view: "final" });
  });

  it("a page that does not offer the Endstand (allowFinal false) shows the stage on show instead", () => {
    expect(resolveStageView(pipe([sw, ko], "ko", true), "final", { allowFinal: false })).toEqual({ view: "stage", stage: ko });
  });

  it("allowFinal true explicitly behaves like the default", () => {
    expect(resolveStageView(pipe([sw, ko], "ko", true), "final", { allowFinal: true })).toEqual({ view: "final" });
  });

  it("an explicit earlier stage id shows the closed qualifier", () => {
    expect(resolveStageView(pipe([sw, ko], "ko"), "sw")).toEqual({ view: "stage", stage: sw });
  });

  it("an empty ?stage= is no parameter", () => {
    expect(resolveStageView(pipe([sw, ko], "ko"), "")).toEqual({ view: "stage", stage: ko });
  });

  it("an active id that no longer exists falls back to the last stage", () => {
    expect(resolveStageView(pipe([sw, ko], "deleted"), undefined)).toEqual({ view: "stage", stage: ko });
  });

  it("no active id at all falls back to the last stage", () => {
    expect(resolveStageView(pipe([sw, ko], null), undefined)).toEqual({ view: "stage", stage: ko });
  });

  it("a multi-stage pipeline without stages (cannot normally happen) is 'none'", () => {
    expect(resolveStageView(pipe([], null), "sw")).toEqual({ view: "none" });
  });

  it("a stage id that only differs in case is not a match (ids are exact)", () => {
    expect(resolveStageView(pipe([sw, ko], "ko"), "SW")).toEqual({ view: "stage", stage: ko });
  });

  it("a classic tournament ignores even ?stage=final", () => {
    const classic: PublicStagePipeline = { multiStage: false, stages: [], activeStageId: null, finalRankingAvailable: true };
    expect(resolveStageView(classic, "final")).toEqual({ view: "none" });
  });
});

describe("defaultStageRound — the round a stage tab preselects", () => {
  it.each([
    ["no round at all (stage not started)", [], [], null],
    ["round 4 paired, nothing finished", [4], [], 4],
    ["round 4 finished, round 5 in progress → the finished round", [4, 5], [4], 4],
    ["three finished rounds → the last", [1, 2, 3], [1, 2, 3], 3],
    ["continuous numbering in a later stage", [7, 8, 9], [7, 8], 8],
  ] as const)("%s", (_label, paired, completed, expected) => {
    expect(
      defaultStageRound(
        summary({ id: "x", index: 1, pairedRoundNumbers: [...paired], completedRoundNumbers: [...completed] }),
      ),
    ).toBe(expected);
  });
});

// ---------------------------------------------------------------------------

describe("hasKnockoutBracket — does the event draw a bracket", () => {
  it.each(TOURNAMENT_TYPES.map((type) => [type, type === "KNOCKOUT" || type === "KNOCKOUT_TEAM"] as const))(
    "a single-stage %s → %s",
    async (type, expected) => {
      const client = fakeClient({ stages: [stage({ id: "s0", index: 0, pairingSystem: type })] });
      expect(await hasKnockoutBracket({ id: "t1", type }, client as never)).toBe(expected);
    },
  );

  it("a knockout type answers without a query", async () => {
    const client = fakeClient({});
    await hasKnockoutBracket({ id: "t1", type: "KNOCKOUT_TEAM" }, client as never);
    expect(client.stage.count).not.toHaveBeenCalled();
  });

  it("a Swiss converted to knockout mid-event (type stays SWISS) has a bracket", async () => {
    const client = fakeClient({
      stages: [stage({ id: "s0", index: 0 }), stage({ id: "s1", index: 1, pairingSystem: "KNOCKOUT" })],
    });
    expect(await hasKnockoutBracket({ id: "t1", type: "SWISS" }, client as never)).toBe(true);
  });

  it("a Swiss-team → team-KO pipeline has a bracket", async () => {
    const client = fakeClient({
      stages: [stage({ id: "s0", index: 0, pairingSystem: "SWISS_TEAM" }), stage({ id: "s1", index: 1, pairingSystem: "KNOCKOUT_TEAM" })],
    });
    expect(await hasKnockoutBracket({ id: "t1", type: "SWISS_TEAM" }, client as never)).toBe(true);
  });

  it("a placement bracket stage alone is not a knockout bracket", async () => {
    const client = fakeClient({
      stages: [stage({ id: "s0", index: 0 }), stage({ id: "s1", index: 1, pairingSystem: "PLACEMENT_BRACKET" })],
    });
    expect(await hasKnockoutBracket({ id: "t1", type: "SWISS" }, client as never)).toBe(false);
  });

  it("another tournament's knockout stage does not count", async () => {
    const client = fakeClient({ stages: [stage({ id: "x", index: 1, pairingSystem: "KNOCKOUT", tournamentId: "t2" })] });
    expect(await hasKnockoutBracket({ id: "t1", type: "ROUND_ROBIN" }, client as never)).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("resolvePublicStageScope — the entrants a public stage table covers", () => {
  it("Swiss stage 0: unscoped (late entrants who have no slot are still listed)", async () => {
    const client = fakeClient({ slots: [{ stageId: "sw", seed: 1, playerId: "p1", teamId: null, groupId: null }] });
    const out = await resolvePublicStageScope({ id: "sw", index: 0, pairingSystem: "SWISS" }, "individual", client as never);
    expect(out).toEqual({ variant: "single", scope: undefined });
  });

  it("a Swiss final stage after a cut: only its qualifiers, in seed order", async () => {
    const client = fakeClient({
      slots: [
        { stageId: "fin", seed: 2, playerId: "p5", teamId: null, groupId: null },
        { stageId: "fin", seed: 1, playerId: "p2", teamId: null, groupId: null },
        { stageId: "other", seed: 1, playerId: "p9", teamId: null, groupId: null },
      ],
    });
    const out = await resolvePublicStageScope({ id: "fin", index: 1, pairingSystem: "SWISS" }, "individual", client as never);
    expect(out).toEqual({ variant: "single", scope: { stageId: "fin", entrantIds: ["p2", "p5"] } });
  });

  it("a grouped round robin: one table per group in group order", async () => {
    const client = fakeClient({
      groups: [
        { id: "gB", stageId: "rr", index: 1, label: "B" },
        { id: "gA", stageId: "rr", index: 0, label: "A" },
      ],
      slots: [
        { stageId: "rr", seed: 1, playerId: "p1", teamId: null, groupId: "gA" },
        { stageId: "rr", seed: 2, playerId: "p2", teamId: null, groupId: "gB" },
        { stageId: "rr", seed: 3, playerId: "p3", teamId: null, groupId: "gB" },
        { stageId: "rr", seed: 4, playerId: "p4", teamId: null, groupId: "gA" },
      ],
    });
    const out = await resolvePublicStageScope({ id: "rr", index: 0, pairingSystem: "ROUND_ROBIN" }, "individual", client as never);
    expect(out).toEqual({
      variant: "grouped",
      groups: [
        { group: { id: "gA", index: 0, label: "A" }, scope: { stageId: "rr", entrantIds: ["p1", "p4"] } },
        { group: { id: "gB", index: 1, label: "B" }, scope: { stageId: "rr", entrantIds: ["p2", "p3"] } },
      ],
    });
  });

  it("an RR_TEAM grouped stage reads team ids per group", async () => {
    const client = fakeClient({
      groups: [{ id: "g1", stageId: "rrt", index: 0, label: "1" }],
      slots: [
        { stageId: "rrt", seed: 1, playerId: null, teamId: "tA", groupId: "g1" },
        { stageId: "rrt", seed: 2, playerId: null, teamId: "tB", groupId: "g1" },
      ],
    });
    const out = await resolvePublicStageScope({ id: "rrt", index: 1, pairingSystem: "RR_TEAM" }, "team", client as never);
    expect(out.variant === "grouped" && out.groups[0].scope.entrantIds).toEqual(["tA", "tB"]);
  });

  it("a round robin whose groups were created but never drawn: one table of the roster (ungrouped)", async () => {
    const client = fakeClient({
      groups: [{ id: "gA", stageId: "rr", index: 0, label: "A" }],
      slots: [{ stageId: "rr", seed: 1, playerId: "p1", teamId: null, groupId: null }],
    });
    const out = await resolvePublicStageScope({ id: "rr", index: 1, pairingSystem: "ROUND_ROBIN" }, "individual", client as never);
    expect(out).toEqual({ variant: "single", scope: { stageId: "rr", entrantIds: ["p1"] } });
  });

  it("a later stage without slots: stage id with an empty list (every entrant listed)", async () => {
    const client = fakeClient({});
    const out = await resolvePublicStageScope({ id: "fin", index: 1, pairingSystem: "SWISS_TEAM" }, "team", client as never);
    expect(out).toEqual({ variant: "single", scope: { stageId: "fin", entrantIds: [] } });
  });

  it.each(["SWISS_TEAM", "WAM", "KNOCKOUT", "KNOCKOUT_TEAM", "PLACEMENT_BRACKET"] as const)(
    "a %s stage never reads groups (only round robins and the individual Swiss carry StageGroups)",
    async (system) => {
      const client = fakeClient({ groups: [{ id: "g", stageId: "s", index: 0, label: "A" }] });
      await resolvePublicStageScope({ id: "s", index: 1, pairingSystem: system }, "individual", client as never);
      expect(client.stageGroup.findMany).not.toHaveBeenCalled();
    },
  );
});

describe("resolveSingleStageGroups — a grouped single-stage round robin", () => {
  it.each(["WAM", "KNOCKOUT", "SWISS_TEAM", "KNOCKOUT_TEAM"] as const)(
    "%s: null without any query",
    async (type) => {
      const client = fakeClient({ stages: [stage({ id: "s0", index: 0, pairingSystem: type })] });
      expect(await resolveSingleStageGroups("t1", type, "individual", client as never)).toBeNull();
      expect(client.stage.findMany).not.toHaveBeenCalled();
    },
  );

  it("a round robin without groups: null (one ordinary table)", async () => {
    const client = fakeClient({ stages: [stage({ id: "s0", index: 0, pairingSystem: "ROUND_ROBIN" })] });
    expect(await resolveSingleStageGroups("t1", "ROUND_ROBIN", "individual", client as never)).toBeNull();
  });

  it("a round robin with two drawn groups: one table each", async () => {
    const client = fakeClient({
      stages: [stage({ id: "s0", index: 0, pairingSystem: "ROUND_ROBIN" })],
      groups: [
        { id: "gA", stageId: "s0", index: 0, label: "A" },
        { id: "gB", stageId: "s0", index: 1, label: "B" },
      ],
      slots: [
        { stageId: "s0", seed: 1, playerId: "p1", teamId: null, groupId: "gA" },
        { stageId: "s0", seed: 2, playerId: "p2", teamId: null, groupId: "gB" },
      ],
    });
    const out = await resolveSingleStageGroups("t1", "ROUND_ROBIN", "individual", client as never);
    expect(out?.groups.map((g) => [g.group.label, g.scope.entrantIds])).toEqual([
      ["A", ["p1"]],
      ["B", ["p2"]],
    ]);
  });

  it("an RR_TEAM with groups reads team ids", async () => {
    const client = fakeClient({
      stages: [stage({ id: "s0", index: 0, pairingSystem: "RR_TEAM" })],
      groups: [{ id: "gA", stageId: "s0", index: 0, label: "A" }],
      slots: [{ stageId: "s0", seed: 1, playerId: null, teamId: "tX", groupId: "gA" }],
    });
    const out = await resolveSingleStageGroups("t1", "RR_TEAM", "team", client as never);
    expect(out?.groups[0].scope).toEqual({ stageId: "s0", entrantIds: ["tX"] });
  });

  it("groups exist but nobody is drawn yet: null (the one table, never an empty page)", async () => {
    const client = fakeClient({
      stages: [stage({ id: "s0", index: 0, pairingSystem: "ROUND_ROBIN" })],
      groups: [{ id: "gA", stageId: "s0", index: 0, label: "A" }],
      slots: [{ stageId: "s0", seed: 1, playerId: "p1", teamId: null, groupId: null }],
    });
    expect(await resolveSingleStageGroups("t1", "ROUND_ROBIN", "individual", client as never)).toBeNull();
  });

  it("a pipeline (two stages): null, the pipeline path scopes them", async () => {
    const client = fakeClient({
      stages: [stage({ id: "s0", index: 0, pairingSystem: "ROUND_ROBIN" }), stage({ id: "s1", index: 1, pairingSystem: "KNOCKOUT" })],
      groups: [{ id: "gA", stageId: "s0", index: 0, label: "A" }],
    });
    expect(await resolveSingleStageGroups("t1", "ROUND_ROBIN", "individual", client as never)).toBeNull();
  });

  it("no stage at all: null, never throws", async () => {
    expect(await resolveSingleStageGroups("t1", "ROUND_ROBIN", "individual", fakeClient({}) as never)).toBeNull();
  });
});
