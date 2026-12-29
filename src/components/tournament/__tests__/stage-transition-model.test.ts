import { describe, it, expect } from "vitest";
import type { TiebreakType } from "@/generated/prisma/client";
import { standardBracketSeeding } from "@/lib/knockout/bracket";
import {
  bracketPairsFromSeeding,
  bracketSizeFor,
  buildCutRows,
  buildStepperItems,
  defaultOverrideSelection,
  expectedQualifierCount,
  isEnlargedBracket,
  overrideStatus,
  previewQualifiedIds,
  selectionDiffersFromPreview,
  showStepper,
  toggleQualifier,
  transitionCounts,
  transitionFailureMode,
  withdrawnSelections,
  type QualifierPreviewConflict,
  type QualifierPreviewResponse,
  type PlayoffPlanRow,
  type RankingRow,
  type SeedRow,
  type StepperStage,
} from "../stage-transition-model";
import { isBracketSystem } from "@/lib/tournament-types";

/**
 * Interaction + derivation semantics of the arbiter's transition UX (Phase 9).
 *
 * This repo has no DOM test environment, so the dialog's behavior is expressed
 * as pure functions (stage-transition-model.ts) and driven from here; the markup
 * half lives in stage-transition-render.test.tsx. Between them they cover the
 * cells docs/qa/multi-stage-transition.md marks as automated.
 */

const BUCHHOLZ = "BUCHHOLZ" as TiebreakType;
const SONNEBORN = "SONNEBORN_BERGER" as TiebreakType;

function player(
  id: string,
  rank: number,
  score: number,
  over: Partial<RankingRow> = {},
): RankingRow {
  return {
    playerId: id,
    rank,
    score,
    tiebreaks: [{ type: BUCHHOLZ, value: score * 2 }],
    ...over,
  };
}

/** 6-player Swiss ranking, clean boundary after rank 4. */
function swissRanking(): RankingRow[] {
  return [
    player("p1", 1, 5),
    player("p2", 2, 4),
    player("p3", 3, 3.5),
    player("p4", 4, 3),
    player("p5", 5, 2),
    player("p6", 6, 1),
  ];
}

function seeding(ids: string[]): SeedRow[] {
  return ids.map((id, i) => ({ seed: i + 1, entryRank: i + 1, playerId: id }));
}

function preview(over: Partial<QualifierPreviewResponse> = {}): QualifierPreviewResponse {
  const ranking = over.ranking ?? swissRanking();
  const qualifiedIds = ["p1", "p2", "p3", "p4"];
  return {
    stageId: "s0",
    nextStageId: "s1",
    kind: "individual",
    k: 4,
    policy: "TIEBREAK",
    seeding: "PRESERVE_RANK",
    qualified: qualifiedIds.map((id, i) => ({ entrantId: id, rank: i + 1, score: 5 - i })),
    eliminated: [
      { entrantId: "p5", rank: 5, score: 2 },
      { entrantId: "p6", rank: 6, score: 1 },
    ],
    tiesAtCut: [],
    withdrawnSkipped: [],
    nextStageSeeding: seeding(qualifiedIds),
    previewHash: "hash-1",
    stage: { id: "s0", index: 0, name: "Vorrunde" },
    nextStage: { id: "s1", index: 1, name: "Endrunde", pairingSystem: "KNOCKOUT" },
    rule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "TIEBREAK" },
    ranking,
    ...over,
  };
}

// ─── Failure-mode classification ───────────────────────────────────────────

describe("transitionFailureMode", () => {
  it.each([
    ["STAGE_STALE_PREVIEW", "refetch"],
    ["STAGE_STATE_CHANGED", "refetch"],
    ["STAGE_TRANSITION_CONFLICT", "refetch"],
    ["STAGE_ARBITER_MUST_RESOLVE", "override"],
    ["STAGE_MULTIPLE_PLAYOFFS_REQUIRED", "override"],
    ["STAGE_TEAM_PLAYOFF_UNSUPPORTED", "override"],
    ["STAGE_INVALID_OVERRIDES", "invalidOverride"],
    ["STAGE_NO_NEXT_STAGE", "fatal"],
    ["STAGE_NOT_IMPLEMENTED", "fatal"],
    ["STAGE_EMPTY_ROSTER", "fatal"],
  ] as const)("%s → %s", (code, mode) => {
    expect(transitionFailureMode(code)).toBe(mode);
  });

  it("treats a missing code as fatal rather than silently retrying", () => {
    expect(transitionFailureMode(undefined)).toBe("fatal");
  });
});

// ─── Cut table ─────────────────────────────────────────────────────────────

describe("buildCutRows", () => {
  it("a team stage keys its rows by team id, also for an entry that carries both ids", () => {
    // Issue 5 fix round (docs/plans/entropy-refactoring-round-2.md): kind-directed,
    // so the qualified set (team ids) matches; a coalescing read would key the
    // rows by the player id and lose every qualifier and the cut line.
    const ranking: RankingRow[] = [
      { teamId: "t1", playerId: "p1", rank: 1, score: 6, tiebreaks: [] },
      { teamId: "t2", rank: 2, score: 4, tiebreaks: [] },
      { teamId: "t3", playerId: "p3", rank: 3, score: 2, tiebreaks: [] },
    ];
    const rows = buildCutRows({ ranking, kind: "team", qualifiedIds: new Set(["t1", "t2"]) });
    expect(rows.map((r) => [r.entrantId, r.qualified, r.cutAfter])).toEqual([
      ["t1", true, false],
      ["t2", true, true],
      ["t3", false, false],
    ]);
  });

  it("splits the ranking at the cut and draws exactly one line for an ungrouped stage", () => {
    const p = preview();
    const rows = buildCutRows({
      ranking: p.ranking,
      kind: "individual",
      qualifiedIds: previewQualifiedIds(p),
      tiesAtCut: p.tiesAtCut,
    });
    expect(rows.map((r) => r.entrantId)).toEqual(["p1", "p2", "p3", "p4", "p5", "p6"]);
    expect(rows.filter((r) => r.qualified)).toHaveLength(4);
    const lines = rows.filter((r) => r.cutAfter);
    expect(lines).toHaveLength(1);
    expect(lines[0].entrantId).toBe("p4");
  });

  it("names the deciding tiebreak on the amber block that straddles the cut", () => {
    const p = preview({
      tiesAtCut: [
        {
          score: 3,
          entrantIds: ["p4", "p5"],
          qualifiedEntrantIds: ["p4"],
          eliminatedEntrantIds: ["p5"],
          decidedBy: SONNEBORN,
        },
      ],
    });
    const rows = buildCutRows({
      ranking: p.ranking,
      kind: "individual",
      qualifiedIds: previewQualifiedIds(p),
      tiesAtCut: p.tiesAtCut,
    });
    const amber = rows.filter((r) => r.tie !== null).map((r) => r.entrantId);
    expect(amber).toEqual(["p4", "p5"]);
    expect(rows.find((r) => r.entrantId === "p4")!.tie!.decidedBy).toBe(SONNEBORN);
    // The line is drawn under the last qualifier of the block, so the dialog can
    // print "Schnittkante — Feinwertung Sonneborn-Berger entscheidet".
    expect(rows.find((r) => r.cutAfter)!.entrantId).toBe("p4");
  });

  it("marks a withdrawn entrant and the fact that its withdrawal promoted somebody", () => {
    const ranking = swissRanking();
    ranking[1] = player("p2", 2, 4, { withdrawn: true });
    const p = preview({
      ranking,
      qualified: [
        { entrantId: "p1", rank: 1, score: 5 },
        { entrantId: "p3", rank: 3, score: 3.5 },
        { entrantId: "p4", rank: 4, score: 3 },
        { entrantId: "p5", rank: 5, score: 2 },
      ],
      withdrawnSkipped: ["p2"],
      nextStageSeeding: seeding(["p1", "p3", "p4", "p5"]),
    });
    const rows = buildCutRows({
      ranking: p.ranking,
      kind: "individual",
      qualifiedIds: previewQualifiedIds(p),
      withdrawnSkipped: p.withdrawnSkipped,
    });
    const p2 = rows.find((r) => r.entrantId === "p2")!;
    expect(p2.withdrawn).toBe(true);
    expect(p2.promotedSomebody).toBe(true);
    expect(p2.qualified).toBe(false);
    // The withdrawal sits ABOVE the line, so two lines would be wrong: the cut
    // is drawn after the last *qualifier*, which is p5.
    expect(rows.filter((r) => r.cutAfter).map((r) => r.entrantId)).toEqual(["p5"]);
  });

  it("draws one cut line per group for a per-group cut", () => {
    const ranking: RankingRow[] = [
      player("a1", 1, 3, { groupIndex: 0, groupLabel: "Gruppe A" }),
      player("a2", 2, 2, { groupIndex: 0, groupLabel: "Gruppe A" }),
      player("a3", 3, 1, { groupIndex: 0, groupLabel: "Gruppe A" }),
      player("b1", 1, 3, { groupIndex: 1, groupLabel: "Gruppe B" }),
      player("b2", 2, 2, { groupIndex: 1, groupLabel: "Gruppe B" }),
      player("b3", 3, 1, { groupIndex: 1, groupLabel: "Gruppe B" }),
    ];
    const rows = buildCutRows({
      ranking,
      kind: "individual",
      qualifiedIds: new Set(["a1", "a2", "b1", "b2"]),
    });
    expect(rows.filter((r) => r.cutAfter).map((r) => r.entrantId)).toEqual(["a2", "b2"]);
  });

  it("orders a grouped ranking group-major so the two blocks never interleave", () => {
    const ranking: RankingRow[] = [
      player("b1", 1, 3, { groupIndex: 1, groupLabel: "Gruppe B" }),
      player("a1", 1, 3, { groupIndex: 0, groupLabel: "Gruppe A" }),
      player("b2", 2, 2, { groupIndex: 1, groupLabel: "Gruppe B" }),
      player("a2", 2, 2, { groupIndex: 0, groupLabel: "Gruppe A" }),
    ];
    const rows = buildCutRows({ ranking, kind: "individual", qualifiedIds: new Set() });
    expect(rows.map((r) => r.entrantId)).toEqual(["a1", "a2", "b1", "b2"]);
  });

  it("flags the Stichkampf entrants as an amber block with no deciding tiebreak", () => {
    const p = preview({
      policy: "PLAYOFF",
      k: 3,
      qualified: [
        { entrantId: "p1", rank: 1, score: 5 },
        { entrantId: "p2", rank: 2, score: 4 },
        { entrantId: "p3", rank: 3, score: 3.5 },
      ],
      playoff: {
        tiedEntrantIds: ["p4", "p5"],
        disputedSeats: 1,
        definiteQualifierIds: ["p1", "p2", "p3"],
        expectedQualifierCount: 4,
        pairingSystem: "KNOCKOUT",
        cutRank: 4,
        score: 3,
      },
      rule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "PLAYOFF" },
    });
    const rows = buildCutRows({
      ranking: p.ranking,
      kind: "individual",
      qualifiedIds: previewQualifiedIds(p),
      playoff: p.playoff ?? null,
    });
    expect(rows.filter((r) => r.inPlayoff).map((r) => r.entrantId)).toEqual(["p4", "p5"]);
    expect(rows.find((r) => r.entrantId === "p4")!.tie).toEqual({
      decidedBy: null,
      groupLabel: null,
    });
  });

  it("reads teamId for a team stage", () => {
    const rows = buildCutRows({
      ranking: [
        { teamId: "t1", rank: 1, score: 4, tiebreaks: [] },
        { teamId: "t2", rank: 2, score: 2, tiebreaks: [] },
      ],
      kind: "team",
      qualifiedIds: new Set(["t1"]),
    });
    expect(rows.map((r) => r.entrantId)).toEqual(["t1", "t2"]);
    expect(rows[0].qualified).toBe(true);
  });

  it("draws no line at all when nothing is selected (empty override)", () => {
    const rows = buildCutRows({
      ranking: swissRanking(),
      kind: "individual",
      qualifiedIds: new Set(),
    });
    expect(rows.some((r) => r.cutAfter)).toBe(false);
  });
});

// ─── Expected count + override selection ───────────────────────────────────

describe("expectedQualifierCount", () => {
  it("is preview.k for a plain cut", () => {
    expect(expectedQualifierCount(preview())).toBe(4);
  });

  it("is the PLAYOFF total, not the definite count", () => {
    const p = preview({
      k: 3,
      playoff: {
        tiedEntrantIds: ["p4", "p5"],
        disputedSeats: 1,
        definiteQualifierIds: ["p1", "p2", "p3"],
        expectedQualifierCount: 4,
        pairingSystem: "KNOCKOUT",
        cutRank: 4,
        score: 3,
      },
    });
    expect(expectedQualifierCount(p)).toBe(4);
  });

  it("comes from the 409's details for a mandatory override (per-group totals)", () => {
    const conflict: QualifierPreviewConflict = {
      code: "STAGE_ARBITER_MUST_RESOLVE",
      error: "…",
      details: { previewHash: "h", expectedQualifierCount: 8 },
    };
    expect(expectedQualifierCount(conflict)).toBe(8);
  });

  it("is 0 for a conflict without details rather than guessing rule.k", () => {
    const bare: QualifierPreviewConflict = { code: "X", error: "" };
    expect(expectedQualifierCount(bare)).toBe(0);
  });
});

describe("defaultOverrideSelection", () => {
  it("takes the leading active entrants in ranking order", () => {
    const rows = buildCutRows({
      ranking: swissRanking(),
      kind: "individual",
      qualifiedIds: new Set(),
    });
    expect([...defaultOverrideSelection(rows, 4)]).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it("skips a withdrawn entrant and pulls the next active one up", () => {
    const ranking = swissRanking();
    ranking[2] = player("p3", 3, 3.5, { withdrawn: true });
    const rows = buildCutRows({ ranking, kind: "individual", qualifiedIds: new Set() });
    expect([...defaultOverrideSelection(rows, 4)]).toEqual(["p1", "p2", "p4", "p5"]);
  });

  it("splits the default per group for a grouped cut", () => {
    const ranking: RankingRow[] = [
      player("a1", 1, 3, { groupIndex: 0, groupLabel: "A" }),
      player("a2", 2, 2, { groupIndex: 0, groupLabel: "A" }),
      player("a3", 3, 1, { groupIndex: 0, groupLabel: "A" }),
      player("b1", 1, 3, { groupIndex: 1, groupLabel: "B" }),
      player("b2", 2, 2, { groupIndex: 1, groupLabel: "B" }),
      player("b3", 3, 1, { groupIndex: 1, groupLabel: "B" }),
    ];
    const rows = buildCutRows({ ranking, kind: "individual", qualifiedIds: new Set() });
    // 4 out of 2 groups = 2 per group, NOT the four best of group A.
    expect([...defaultOverrideSelection(rows, 4)].sort()).toEqual(["a1", "a2", "b1", "b2"]);
  });
});

describe("toggleQualifier / overrideStatus", () => {
  it("toggles without mutating the input set", () => {
    const base = new Set(["p1", "p2"]);
    const added = toggleQualifier(base, "p3");
    expect([...base]).toEqual(["p1", "p2"]);
    expect(added.has("p3")).toBe(true);
    expect([...toggleQualifier(added, "p1")]).toEqual(["p2", "p3"]);
  });

  it("is only ok at exactly the expected count", () => {
    expect(overrideStatus(new Set(["a", "b"]), 3)).toEqual({
      selected: 2,
      expected: 3,
      ok: false,
      // No rows supplied → no per-group quota to state (M6).
      groups: [],
    });
    expect(overrideStatus(new Set(["a", "b", "c"]), 3).ok).toBe(true);
    // One too many is just as invalid as one too few — the close route
    // re-validates the count and would 400 either way.
    expect(overrideStatus(new Set(["a", "b", "c", "d"]), 3).ok).toBe(false);
  });
});

describe("selectionDiffersFromPreview", () => {
  it("is false for the computed cut and true for any swap", () => {
    const p = preview();
    expect(selectionDiffersFromPreview(previewQualifiedIds(p), p)).toBe(false);
    expect(selectionDiffersFromPreview(new Set(["p1", "p2", "p3", "p5"]), p)).toBe(true);
    expect(selectionDiffersFromPreview(new Set(["p1", "p2", "p3"]), p)).toBe(true);
  });
});

// ─── Next-stage preview ────────────────────────────────────────────────────

describe("bracketPairsFromSeeding", () => {
  it("produces the standard 8-slot bracket (1–8, 4–5, 2–7, 3–6)", () => {
    const pairs = bracketPairsFromSeeding(
      seeding(["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"]),
    );
    expect(pairs.map((p) => [p.seedA, p.seedB])).toEqual([
      [1, 8],
      [4, 5],
      [2, 7],
      [3, 6],
    ]);
    expect(pairs[0].entrantA).toBe("s1");
    expect(pairs[0].entrantB).toBe("s8");
  });

  it("is literally the engine's own seeding function (no re-derived rule)", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const pairs = bracketPairsFromSeeding(seeding(ids));
    expect(pairs.map((p) => [p.seedA - 1, p.seedB === null ? null : p.seedB - 1])).toEqual(
      standardBracketSeeding(ids.length),
    );
  });

  it("gives the byes of a non-power-of-two roster to the top seeds", () => {
    const pairs = bracketPairsFromSeeding(seeding(["a", "b", "c", "d", "e", "f"]));
    const byes = pairs.filter((p) => p.seedB === null).map((p) => p.seedA);
    expect(byes).toEqual([1, 2]);
    expect(bracketSizeFor(6)).toBe(8);
  });

  it("sorts by seed even when the payload arrives unordered", () => {
    const shuffled: SeedRow[] = [
      { seed: 2, entryRank: 2, playerId: "b" },
      { seed: 1, entryRank: 1, playerId: "a" },
    ];
    expect(bracketPairsFromSeeding(shuffled)[0]).toMatchObject({
      seedA: 1,
      entrantA: "a",
      seedB: 2,
      entrantB: "b",
    });
  });

  it("returns nothing for an empty roster", () => {
    expect(bracketPairsFromSeeding([])).toEqual([]);
  });
});

describe("isBracketSystem", () => {
  it.each([
    ["KNOCKOUT", true],
    ["KNOCKOUT_TEAM", true],
    ["PLACEMENT_BRACKET", true],
    ["SWISS", false],
    ["ROUND_ROBIN", false],
    ["SWISS_TEAM", false],
    ["RR_TEAM", false],
    ["WAM", false],
  ] as const)("%s → %s", (system, expected) => {
    expect(isBracketSystem(system)).toBe(expected);
  });

  it("is false for an absent next-stage system", () => {
    expect(isBracketSystem(undefined)).toBe(false);
  });
});

describe("isEnlargedBracket", () => {
  it("is true when an ALL_ADVANCE tie pushed the roster past k", () => {
    const p = preview({
      policy: "ALL_ADVANCE",
      k: 5,
      rule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "ALL_ADVANCE" },
      qualified: ["p1", "p2", "p3", "p4", "p5"].map((id, i) => ({
        entrantId: id,
        rank: i + 1,
        score: 5 - i,
      })),
      nextStageSeeding: seeding(["p1", "p2", "p3", "p4", "p5"]),
    });
    expect(isEnlargedBracket(p)).toBe(true);
    expect(bracketSizeFor(p.nextStageSeeding.length)).toBe(8);
  });

  it("is false for an ALL_ADVANCE rule whose cut landed on a clean boundary", () => {
    const p = preview({
      policy: "ALL_ADVANCE",
      rule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "ALL_ADVANCE" },
    });
    expect(isEnlargedBracket(p)).toBe(false);
  });

  it("is false under TIEBREAK / PLAYOFF regardless of the roster size", () => {
    expect(isEnlargedBracket(preview())).toBe(false);
    expect(
      isEnlargedBracket(
        preview({
          policy: "PLAYOFF",
          rule: { kind: "TOP_K", k: 4, seeding: "PRESERVE_RANK", tieAtCut: "PLAYOFF" },
        }),
      ),
    ).toBe(false);
  });
});

// ─── Stepper ───────────────────────────────────────────────────────────────

function stage(over: Partial<StepperStage> & { id: string; index: number }): StepperStage {
  return {
    name: `Stufe ${over.index + 1}`,
    pairingSystem: "SWISS",
    status: "PENDING",
    isPlayoff: false,
    roundCount: 0,
    ...over,
  };
}

describe("showStepper", () => {
  it("hides itself for a single-stage tournament (zero DOM change)", () => {
    expect(showStepper([stage({ id: "s0", index: 0 })])).toBe(false);
    expect(showStepper([])).toBe(false);
  });

  it("shows for any real pipeline", () => {
    expect(showStepper([stage({ id: "s0", index: 0 }), stage({ id: "s1", index: 1 })])).toBe(
      true,
    );
  });
});

describe("buildStepperItems", () => {
  const pipeline = [
    stage({ id: "s1", index: 1, status: "PENDING", pairingSystem: "KNOCKOUT" }),
    stage({ id: "s0", index: 0, status: "COMPLETED", roundCount: 5 }),
  ];

  it("orders by index regardless of input order and marks the current stage", () => {
    const items = buildStepperItems(pipeline, "s1");
    expect(items.map((i) => i.id)).toEqual(["s0", "s1"]);
    expect(items.map((i) => i.current)).toEqual([false, true]);
    expect(items[0]).toMatchObject({ index: 0, status: "COMPLETED", roundCount: 5 });
  });

  it("offers a reopen on the COMPLETED stage while the next one is unplayed", () => {
    const items = buildStepperItems(pipeline, "s1");
    expect(items[0].canReopen).toBe(true);
    expect(items[1].canReopen).toBe(false);
  });

  it("withdraws the reopen once ANY downstream stage has a round", () => {
    const played = [
      stage({ id: "s0", index: 0, status: "COMPLETED", roundCount: 5 }),
      stage({ id: "s1", index: 1, status: "ACTIVE", roundCount: 1, pairingSystem: "KNOCKOUT" }),
    ];
    expect(buildStepperItems(played, "s1")[0].canReopen).toBe(false);
  });

  it("withdraws the reopen when a Stichkampf between the two has been played", () => {
    const withPlayoff = [
      stage({ id: "s0", index: 0, status: "COMPLETED", roundCount: 5 }),
      stage({ id: "po", index: 1, status: "ACTIVE", isPlayoff: true, roundCount: 1 }),
      stage({ id: "s2", index: 2, status: "PENDING", pairingSystem: "KNOCKOUT" }),
    ];
    expect(buildStepperItems(withPlayoff, "po")[0].canReopen).toBe(false);
  });

  it("keeps the reopen on an unplayed Stichkampf's parent", () => {
    const withPlayoff = [
      stage({ id: "s0", index: 0, status: "COMPLETED", roundCount: 5 }),
      stage({ id: "po", index: 1, status: "PENDING", isPlayoff: true }),
      stage({ id: "s2", index: 2, status: "PENDING", pairingSystem: "KNOCKOUT" }),
    ];
    expect(buildStepperItems(withPlayoff, "po")[0].canReopen).toBe(true);
  });

  it("never offers a reopen on the terminal stage (nothing to unwind into)", () => {
    const done = [
      stage({ id: "s0", index: 0, status: "COMPLETED", roundCount: 5 }),
      stage({ id: "s1", index: 1, status: "COMPLETED", roundCount: 3 }),
    ];
    expect(buildStepperItems(done, null)[1].canReopen).toBe(false);
  });

  it("never offers a reopen to a read-only viewer", () => {
    expect(buildStepperItems(pipeline, "s1", { readOnly: true })[0].canReopen).toBe(false);
  });
});


// ─── M6: per-group override quotas + the withdrawn warning ─────────────────

describe("overrideStatus per-group quotas (M6)", () => {
  /** Three groups of three, ranked 1..3 inside each. */
  function groupedRows(selected: string[]) {
    const ranking: RankingRow[] = ["a", "b", "c"].flatMap((g, gi) =>
      [1, 2, 3].map((rank) =>
        player(`${g}${rank}`, rank, 4 - rank, {
          groupIndex: gi,
          groupLabel: `Gruppe ${g.toUpperCase()}`,
        }),
      ),
    );
    return buildCutRows({
      ranking,
      kind: "individual",
      qualifiedIds: new Set(selected),
    });
  }

  it("is ok when every group contributes its share", () => {
    const selected = new Set(["a1", "a2", "b1", "b2", "c1", "c2"]);
    const status = overrideStatus(selected, 6, groupedRows([...selected]));
    expect(status.ok).toBe(true);
    expect(status.groups.map((g) => [g.groupLabel, g.selected, g.expected, g.ok])).toEqual([
      ["Gruppe A", 2, 2, true],
      ["Gruppe B", 2, 2, true],
      ["Gruppe C", 2, 2, true],
    ]);
  });

  it("is NOT ok when the right TOTAL comes from the wrong groups", () => {
    // Six of six selected — the count check is green, and that is exactly the
    // state that used to enable the confirm button.
    const selected = new Set(["a1", "a2", "a3", "b1", "b2", "b3"]);
    const status = overrideStatus(selected, 6, groupedRows([...selected]));
    expect(status.selected).toBe(status.expected);
    expect(status.ok).toBe(false);
    expect(status.groups.filter((g) => !g.ok).map((g) => g.groupLabel)).toEqual([
      "Gruppe A",
      "Gruppe B",
      "Gruppe C",
    ]);
    expect(status.groups[2].selected).toBe(0);
  });

  it("reports groups in group order and states each quota", () => {
    const status = overrideStatus(new Set(["c1"]), 3, groupedRows(["c1"]));
    expect(status.groups.map((g) => g.groupIndex)).toEqual([0, 1, 2]);
    expect(status.groups.every((g) => g.expected === 1)).toBe(true);
  });

  it("states no per-group quota for an ungrouped stage (behaviour unchanged)", () => {
    const rows = buildCutRows({
      ranking: swissRanking(),
      kind: "individual",
      qualifiedIds: new Set(["p1", "p2", "p3", "p4"]),
    });
    const status = overrideStatus(new Set(["p1", "p2", "p3", "p4"]), 4, rows);
    expect(status.groups).toEqual([]);
    expect(status.ok).toBe(true);
  });

  it("states no per-group quota when the total does not divide evenly", () => {
    // Not a TOP_K_PER_GROUP cut at all — inventing a quota would block a valid
    // selection the server would happily accept.
    const status = overrideStatus(new Set(["a1", "b1"]), 5, groupedRows(["a1", "b1"]));
    expect(status.groups).toEqual([]);
  });

  it("without rows it is the pre-M6 count check, verbatim", () => {
    expect(overrideStatus(new Set(["a", "b", "c"]), 3)).toEqual({
      selected: 3,
      expected: 3,
      ok: true,
      groups: [],
    });
  });

  it("agrees with the server's gate on the same list", () => {
    // Same scenario the server-side `validateOverrideGroupQuotas` test rejects:
    // the client must not offer a confirm the close route will 400.
    const selected = new Set(["a1", "a2", "a3", "b1", "b2", "b3"]);
    expect(overrideStatus(selected, 6, groupedRows([...selected])).ok).toBe(false);
  });
});

describe("withdrawnSelections (M6 — warn, never block)", () => {
  function rowsWith(selected: string[]) {
    return buildCutRows({
      ranking: [
        player("p1", 1, 5),
        player("p2", 2, 4, { withdrawn: true }),
        player("p3", 3, 3),
      ],
      kind: "individual",
      qualifiedIds: new Set(selected),
    });
  }

  it("finds a withdrawn entrant the arbiter picked anyway", () => {
    expect(withdrawnSelections(rowsWith(["p1", "p2"]), new Set(["p1", "p2"]))
      .map((r) => r.entrantId)).toEqual(["p2"]);
  });

  it("is empty when only active entrants are picked", () => {
    expect(withdrawnSelections(rowsWith(["p1", "p3"]), new Set(["p1", "p3"]))).toEqual([]);
  });

  it("does NOT make the selection invalid — the arbiter may know better", () => {
    const rows = rowsWith(["p1", "p2"]);
    expect(overrideStatus(new Set(["p1", "p2"]), 2, rows).ok).toBe(true);
  });

  it("ignores a withdrawn entrant who is not selected (the normal case)", () => {
    expect(withdrawnSelections(rowsWith(["p1", "p3"]), new Set(["p1", "p3"]))).toEqual([]);
  });
});

// ─── M7: playoff participants are not "eliminated" ─────────────────────────

describe("transitionCounts (M7)", () => {
  const PLAYOFF: PlayoffPlanRow = {
    tiedEntrantIds: ["p3", "p4", "p5"],
    disputedSeats: 1,
    definiteQualifierIds: ["p1", "p2"],
    expectedQualifierCount: 3,
    pairingSystem: "KNOCKOUT",
    cutRank: 3,
    score: 3,
  };

  function playoffRows() {
    return buildCutRows({
      ranking: swissRanking(),
      kind: "individual",
      // Under PLAYOFF the preview's `qualified` holds only the DEFINITE part.
      qualifiedIds: new Set(["p1", "p2"]),
      playoff: PLAYOFF,
    });
  }

  it("splits into definite / playoff / eliminated instead of qualified vs rest", () => {
    expect(transitionCounts({ rows: playoffRows() })).toEqual({
      qualified: 2,
      playoff: 3,
      eliminated: 1,
    });
  });

  it("the three numbers always partition the table", () => {
    const rows = playoffRows();
    const c = transitionCounts({ rows });
    expect(c.qualified + c.playoff + c.eliminated).toBe(rows.length);
  });

  it("without a playoff it is the old two-way split (zero change)", () => {
    const p = preview();
    const rows = buildCutRows({
      ranking: p.ranking,
      kind: "individual",
      qualifiedIds: previewQualifiedIds(p),
    });
    expect(transitionCounts({ rows })).toEqual({
      qualified: 4,
      playoff: 0,
      eliminated: 2,
    });
  });

  it("an override selection re-splits it, and a picked tied entrant counts as through", () => {
    const rows = playoffRows();
    // The arbiter decides by hand: p1, p2, p4 — skipping the Stichkampf.
    expect(
      transitionCounts({ rows, qualifiedIds: new Set(["p1", "p2", "p4"]) }),
    ).toEqual({ qualified: 3, playoff: 2, eliminated: 1 });
  });

  it("an empty table counts to zero rather than throwing", () => {
    expect(transitionCounts({ rows: [] })).toEqual({
      qualified: 0,
      playoff: 0,
      eliminated: 0,
    });
  });
});
