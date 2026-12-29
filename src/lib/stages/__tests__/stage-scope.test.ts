import { describe, test, expect } from "vitest";
import {
  resolveStageScope,
  type ResolveStageScopeOptions,
  type StageScopeSlot,
} from "@/lib/stages/stage-scope";
import { isStageError } from "@/lib/stages/types";

/**
 * `resolveStageScope` over its whole option matrix (3 × `onEmptyRoster`, and
 * `groups: "ignore"` or `"perGroup"` with 3 × `onAllGroupsEmpty`: 12
 * combinations) on every stage shape. Which caller passes which options is
 * pinned surface by surface in `stage-scope-characterization.test.ts`.
 */

type Group = { id: string; label: string };
const GROUPS: Group[] = [
  { id: "gA", label: "A" },
  { id: "gB", label: "B" },
  { id: "gC", label: "C" },
];

const ON_EMPTY_ROSTER = ["throw", "stageOnly", "emptyList"] as const;
const ON_ALL_GROUPS_EMPTY = ["throw", "none", "ungrouped"] as const;

const MATRIX: ResolveStageScopeOptions[] = ON_EMPTY_ROSTER.flatMap((onEmptyRoster) => [
  { kind: "individual" as const, onEmptyRoster, groups: "ignore" as const, tournamentId: "t1" },
  ...ON_ALL_GROUPS_EMPTY.map((onAllGroupsEmpty) => ({
    kind: "individual" as const,
    onEmptyRoster,
    groups: "perGroup" as const,
    onAllGroupsEmpty,
    tournamentId: "t1",
  })),
]);

type Outcome =
  | { variant: "single"; scope: unknown }
  | { variant: "grouped"; groups: { group: string; scope: unknown }[] }
  | { error: string; message: string; tournamentId?: string; stageId?: string };

function run(
  stage: { id: string; index: number },
  slots: StageScopeSlot[],
  groups: Group[],
  options: ResolveStageScopeOptions,
): Outcome {
  try {
    const out = resolveStageScope(stage, slots, groups, options);
    return out.variant === "grouped"
      ? { variant: "grouped", groups: out.groups.map((g) => ({ group: g.group.label, scope: g.scope })) }
      : out;
  } catch (err) {
    if (!isStageError(err)) throw err;
    return { error: err.code, message: err.message, tournamentId: err.tournamentId, stageId: err.stageId };
  }
}

const slot = (playerId: string | null, groupId: string | null = null, teamId: string | null = null): StageScopeSlot => ({
  playerId,
  teamId,
  groupId,
});

const single = (scope: unknown): Outcome => ({ variant: "single", scope });

const UNGROUPED_ERROR = (stageId: string, index: number): Outcome => ({
  error: "EMPTY_ROSTER",
  message: `Stage ${stageId} (index ${index}) has no StageSlot roster — its qualifiers were never materialized (or the close was reverted), so it cannot be ranked`,
  tournamentId: "t1",
  stageId,
});
const GROUPED_ERROR = (stageId: string, groupCount: number): Outcome => ({
  error: "EMPTY_ROSTER",
  message: `Grouped stage ${stageId} has ${groupCount} group(s) but no entrant is assigned to any of them — the group assignment never ran`,
  tournamentId: "t1",
  stageId,
});

/** The ungrouped rule for a later stage with no entrant, by `onEmptyRoster`. */
function emptyLater(stageId: string, index: number, o: ResolveStageScopeOptions): Outcome {
  if (o.onEmptyRoster === "throw") return UNGROUPED_ERROR(stageId, index);
  if (o.onEmptyRoster === "stageOnly") return single({ stageId });
  return single({ stageId, entrantIds: [] });
}

const label = (o: ResolveStageScopeOptions) =>
  `onEmptyRoster=${o.onEmptyRoster}, groups=${o.groups}${o.groups === "perGroup" ? `, onAllGroupsEmpty=${o.onAllGroupsEmpty}` : ""}`;

interface Shape {
  stage: { id: string; index: number };
  slots: StageScopeSlot[];
  groups: Group[];
  expected: (o: ResolveStageScopeOptions) => Outcome;
}

const GROUPED_SLOTS = [slot("p1", "gA"), slot("p2", "gA"), slot("p3", "gB"), slot("p4")];

const SHAPES: Record<string, Shape> = {
  "stage 0, ungrouped, with a roster: no scope": {
    stage: { id: "s0", index: 0 },
    slots: [slot("p1"), slot("p2")],
    groups: [],
    expected: () => single(undefined),
  },
  "stage 0, ungrouped, EMPTY roster: still no scope (never an error)": {
    stage: { id: "s0", index: 0 },
    slots: [],
    groups: [],
    expected: () => single(undefined),
  },
  "later stage, ungrouped, with a roster: stage and roster, in seed order": {
    stage: { id: "s1", index: 1 },
    slots: [slot("p2"), slot("p1"), slot(null)],
    groups: [],
    expected: () => single({ stageId: "s1", entrantIds: ["p2", "p1"] }),
  },
  "later stage, ungrouped, EMPTY roster: onEmptyRoster decides": {
    stage: { id: "s1", index: 1 },
    slots: [],
    groups: [],
    expected: (o) => emptyLater("s1", 1, o),
  },
  "later stage, only slots of the other kind: an empty roster": {
    stage: { id: "s2", index: 2 },
    slots: [slot(null, null, "t1")],
    groups: [],
    expected: (o) => emptyLater("s2", 2, o),
  },
  "later grouped stage: one scope per non-empty group (gC skipped) or one table across": {
    stage: { id: "s1", index: 1 },
    slots: GROUPED_SLOTS,
    groups: GROUPS,
    expected: (o) =>
      o.groups === "ignore"
        ? single({ stageId: "s1", entrantIds: ["p1", "p2", "p3", "p4"] })
        : {
            variant: "grouped",
            groups: [
              { group: "A", scope: { stageId: "s1", entrantIds: ["p1", "p2"] } },
              { group: "B", scope: { stageId: "s1", entrantIds: ["p3"] } },
            ],
          },
  },
  "grouped stage 0: per group WITH the stageId, or no scope when groups are ignored": {
    stage: { id: "s0", index: 0 },
    slots: GROUPED_SLOTS,
    groups: GROUPS,
    expected: (o) =>
      o.groups === "ignore"
        ? single(undefined)
        : {
            variant: "grouped",
            groups: [
              { group: "A", scope: { stageId: "s0", entrantIds: ["p1", "p2"] } },
              { group: "B", scope: { stageId: "s0", entrantIds: ["p3"] } },
            ],
          },
  },
  "later grouped stage, no slot in any group: onAllGroupsEmpty decides": {
    stage: { id: "s1", index: 1 },
    slots: [slot("p1"), slot("p2")],
    groups: GROUPS,
    expected: (o) => {
      const ungrouped = single({ stageId: "s1", entrantIds: ["p1", "p2"] });
      if (o.groups === "ignore") return ungrouped;
      if (o.onAllGroupsEmpty === "throw") return GROUPED_ERROR("s1", 3);
      if (o.onAllGroupsEmpty === "none") return { variant: "grouped", groups: [] };
      return ungrouped;
    },
  },
  "later grouped stage, no slot at all: onAllGroupsEmpty, then (ungrouped) onEmptyRoster": {
    stage: { id: "s1", index: 1 },
    slots: [],
    groups: GROUPS,
    expected: (o) => {
      if (o.groups === "ignore") return emptyLater("s1", 1, o);
      if (o.onAllGroupsEmpty === "throw") return GROUPED_ERROR("s1", 3);
      if (o.onAllGroupsEmpty === "none") return { variant: "grouped", groups: [] };
      return emptyLater("s1", 1, o);
    },
  },
  "grouped stage 0, no slot in any group: the ungrouped fallback is no scope": {
    stage: { id: "s0", index: 0 },
    slots: [slot("p1")],
    groups: GROUPS.slice(0, 2),
    expected: (o) => {
      if (o.groups === "ignore") return single(undefined);
      if (o.onAllGroupsEmpty === "throw") return GROUPED_ERROR("s0", 2);
      if (o.onAllGroupsEmpty === "none") return { variant: "grouped", groups: [] };
      return single(undefined);
    },
  },
};

describe.each(Object.entries(SHAPES))("%s", (_name, shape) => {
  test.each(MATRIX.map((o) => [label(o), o] as const))("%s", (_l, options) => {
    expect(run(shape.stage, shape.slots, shape.groups, options)).toEqual(shape.expected(options));
  });
});

describe("details", () => {
  test("groups keep the caller's order (no sorting) and the group object itself", () => {
    const reversed = [GROUPS[1], GROUPS[0]];
    const out = resolveStageScope({ id: "s1", index: 1 }, GROUPED_SLOTS, reversed, {
      kind: "individual",
      onEmptyRoster: "throw",
      groups: "perGroup",
      onAllGroupsEmpty: "throw",
    });
    expect(out.variant === "grouped" ? out.groups.map((g) => g.group) : null).toEqual([GROUPS[1], GROUPS[0]]);
  });

  test("a team stage reads the team ids of its slots", () => {
    const slots = [slot(null, "gA", "t1"), slot("p9", "gA", "t2"), slot("p8", "gB")];
    expect(
      resolveStageScope({ id: "s1", index: 1 }, slots, [], { kind: "team", onEmptyRoster: "throw", groups: "ignore" }),
    ).toEqual(single({ stageId: "s1", entrantIds: ["t1", "t2"] }));
    expect(
      run({ id: "s1", index: 1 }, slots, GROUPS, {
        kind: "team",
        onEmptyRoster: "throw",
        groups: "perGroup",
        onAllGroupsEmpty: "throw",
        tournamentId: "t1",
      }),
    ).toEqual({ variant: "grouped", groups: [{ group: "A", scope: { stageId: "s1", entrantIds: ["t1", "t2"] } }] });
  });

  test("without a tournamentId the error carries none", () => {
    expect(
      run({ id: "s1", index: 1 }, [], [], { kind: "individual", onEmptyRoster: "throw", groups: "ignore" }),
    ).toMatchObject({ error: "EMPTY_ROSTER", tournamentId: undefined, stageId: "s1" });
  });
});
