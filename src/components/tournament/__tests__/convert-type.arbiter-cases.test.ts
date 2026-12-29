/**
 * Arbiter cases of the convert dialog's pure decisions
 * (convert-type-logic.ts): what the dialog states before the arbiter
 * confirms, for every type pair after rounds were played, the knockout cut
 * bounds and default, and the request body it sends. Expected values are
 * worked out from the planner's rule table (docs/plans/arbiter-flexibility.md,
 * Phase 3) and the block catalogue.
 */
import { describe, expect, it } from "vitest";
import type { TournamentType } from "@/generated/prisma/client";
import {
  convertRequestBody,
  defaultCutSize,
  knockoutCutBounds,
  previewConversion,
  type ConvertPreviewInput,
} from "../convert-type-logic";

const INDIVIDUAL: TournamentType[] = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"];
const TEAM: TournamentType[] = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"];
const ALL = [...INDIVIDUAL, ...TEAM];
const family = (t: TournamentType) => (TEAM.includes(t) ? TEAM : INDIVIDUAL);
const isKo = (t: TournamentType) => t === "KNOCKOUT" || t === "KNOCKOUT_TEAM";

function input(over: Partial<ConvertPreviewInput> = {}): ConvertPreviewInput {
  return {
    tournamentId: "t1",
    currentType: "SWISS",
    target: "ROUND_ROBIN",
    rounds: [
      { roundNumber: 1, status: "COMPLETED" },
      { roundNumber: 2, status: "COMPLETED" },
      { roundNumber: 3, status: "PAIRED" },
    ],
    activeEntrants: 10,
    fideMode: "NONE",
    stageCount: 1,
    currentRounds: 7,
    ...over,
  };
}

describe("defaultCutSize: largest power of two the field allows, 2..8", () => {
  it.each([
    [0, 2],
    [1, 2],
    [2, 2],
    [3, 2],
    [4, 4],
    [5, 4],
    [7, 4],
    [8, 8],
    [9, 8],
    [16, 8],
    [500, 8],
  ])("%i active -> %i", (active, cut) => {
    expect(defaultCutSize(active)).toBe(cut);
  });
});

describe("knockoutCutBounds", () => {
  it.each(["SWISS", "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM"])("%s: 2 to the active field", (source) => {
    expect(knockoutCutBounds(source, 12)).toEqual({ groups: null, max: 12, defaultCut: 8 });
    // WAM cut groups of another source are ignored.
    expect(knockoutCutBounds(source, 12, [3, 3])).toEqual({ groups: null, max: 12, defaultCut: 8 });
  });

  it.each([
    // groups, expected { groups, max, defaultCut }
    [[4, 4], { groups: 2, max: 8, defaultCut: 4 }],
    [[4, 4, 4, 4], { groups: 4, max: 16, defaultCut: 8 }],
    [[5, 3], { groups: 2, max: 6, defaultCut: 4 }],
    [[1, 1], { groups: 2, max: 2, defaultCut: 2 }],
    [[6, 6, 6], { groups: 3, max: 18, defaultCut: 9 }],
    [[2, 7, 9], { groups: 3, max: 6, defaultCut: 3 }],
  ])("WAM groups %j -> %j", (groups, expected) => {
    const bounds = knockoutCutBounds("WAM", 99, groups);
    expect(bounds).toEqual(expected);
    // The default is a valid cut: a multiple of the groups, within max.
    expect(bounds.defaultCut % expected.groups).toBe(0);
    expect(bounds.defaultCut).toBeLessThanOrEqual(bounds.max);
  });

  it("WAM of one group: one table of its active players", () => {
    expect(knockoutCutBounds("WAM", 99, [6])).toEqual({ groups: null, max: 6, defaultCut: 4 });
  });

  it("WAM without a group with an active player: max 0", () => {
    expect(knockoutCutBounds("WAM", 10, []).max).toBe(0);
  });

  it("WAM without its cut groups: the active field", () => {
    expect(knockoutCutBounds("WAM", 6)).toEqual({ groups: null, max: 6, defaultCut: 4 });
  });
});

describe("previewConversion before round 1", () => {
  it.each([
    [[]],
    [[{ roundNumber: 1, status: "PENDING" }]],
    [[{ roundNumber: 1, status: "PENDING" }, { roundNumber: 2, status: "PENDING" }]],
  ])("rounds %j -> before-start", (rounds) => {
    expect(previewConversion(input({ rounds }))).toEqual({ kind: "before-start" });
  });
});

describe("previewConversion after rounds: every pair of one family", () => {
  const pairs = ALL.flatMap((from) => family(from).filter((to) => to !== from).map((to) => [from, to] as const));
  it.each(pairs)("%s -> %s", (from, to) => {
    const p = previewConversion(input({ currentType: from, target: to, cutSize: 4 }));
    if (isKo(from)) {
      expect(p.kind).toBe("blocked");
      if (p.kind === "blocked") expect(p.blocks.map((b) => b.code)).toEqual(["CONVERT_FROM_KNOCKOUT"]);
      return;
    }
    if (to === "WAM") {
      expect(p.kind).toBe("blocked");
      if (p.kind === "blocked") {
        expect(p.blocks[0].code).toBe("CONVERT_TO_WAM");
        expect(p.blocks[0].workarounds).toEqual([
          { id: "copyTournament", href: "/tournaments/t1" },
          { id: "openPairings", href: "/tournaments/t1/pairings" },
        ]);
      }
      return;
    }
    if (p.kind !== "ready") throw new Error(`expected ready, got ${JSON.stringify(p)}`);
    expect(p.keptList).toBe("1–2");
    expect(p.keptCount).toBe(2);
    expect(p.deletedList).toBe("3");
    expect(p.deletedCount).toBe(1);
    expect(p.minTotal).toBe(3);
    expect(p.acks).toEqual(["CONVERT_AFTER_ROUNDS"]);
    if (isKo(to)) {
      expect(p.mode).toBe("append-stage");
      expect(p.needsCut).toBe(true);
      expect(p.needsTotal).toBe(false);
      expect(p.cutSize).toBe(4);
      expect(p.totalRounds).toBe(4);
      expect(p.nextSystem).toBe(to);
      expect(p.maxCut).toBe(10);
    } else {
      expect(p.mode).toBe("in-place");
      expect(p.needsTotal).toBe(true);
      expect(p.needsCut).toBe(false);
      expect(p.cutSize).toBeNull();
      expect(p.nextSystem).toBe(to);
    }
  });
});

describe("previewConversion: refusals the arbiter can fix in the dialog", () => {
  it("a knockout target without a cut -> invalid CUT_SIZE_REQUIRED", () => {
    expect(previewConversion(input({ target: "KNOCKOUT" }))).toEqual({ kind: "invalid", reason: "CUT_SIZE_REQUIRED", params: {} });
  });

  it("a cut above the field -> invalid with max", () => {
    expect(previewConversion(input({ target: "KNOCKOUT", cutSize: 11 }))).toEqual({
      kind: "invalid",
      reason: "CUT_SIZE_INVALID",
      params: { max: 10 },
    });
  });

  it("a total that leaves nothing to play -> invalid with min", () => {
    expect(previewConversion(input({ totalRounds: 2 }))).toEqual({ kind: "invalid", reason: "TOTAL_ROUNDS_TOO_SMALL", params: { min: 3 } });
  });

  it("the same type -> invalid SAME_TYPE", () => {
    expect(previewConversion(input({ target: "SWISS" }))).toEqual({ kind: "invalid", reason: "SAME_TYPE", params: {} });
  });

  it("across families -> invalid CROSS_FAMILY", () => {
    expect(previewConversion(input({ target: "SWISS_TEAM" }))).toEqual({ kind: "invalid", reason: "CROSS_FAMILY", params: {} });
  });
});

describe("previewConversion: blocked with the ways out", () => {
  it("a round in progress offers the round actions on the pairings page with its number", () => {
    const p = previewConversion(
      input({ rounds: [{ roundNumber: 1, status: "COMPLETED" }, { roundNumber: 2, status: "IN_PROGRESS" }] }),
    );
    expect(p).toEqual({
      kind: "blocked",
      blocks: [
        {
          code: "CONVERT_ROUND_IN_PROGRESS",
          params: { roundNumber: 2 },
          workarounds: [
            { id: "enterResults", href: "/tournaments/t1/pairings", params: { roundNumber: 2 } },
            { id: "forceCompleteRound", href: "/tournaments/t1/pairings", params: { roundNumber: 2 } },
            { id: "deleteRound", href: "/tournaments/t1/pairings", params: { roundNumber: 2 } },
            { id: "openPairings", href: "/tournaments/t1/pairings" },
          ],
        },
      ],
    });
  });

  it("a pipeline offers the settings and a copy", () => {
    const p = previewConversion(input({ stageCount: 2 }));
    expect(p).toEqual({
      kind: "blocked",
      blocks: [
        {
          code: "CONVERT_MULTI_STAGE",
          params: {},
          workarounds: [
            { id: "openSettings", href: "/tournaments/t1/edit" },
            { id: "copyTournament", href: "/tournaments/t1" },
          ],
        },
      ],
    });
  });
});

describe("previewConversion: acknowledgements and extra blocks", () => {
  it("FIDE ACTIVE leaving Swiss acks FIDE_MODE_LOCKED and lists the break-glass as an extra block", () => {
    const p = previewConversion(input({ fideMode: "ACTIVE" }));
    if (p.kind !== "ready") throw new Error("expected ready");
    expect(p.acks).toEqual(["CONVERT_AFTER_ROUNDS", "FIDE_MODE_LOCKED"]);
    expect(p.extraBlocks).toEqual([{ code: "CONVERT_FIDE_MODE", params: {} }]);
  });

  it("WAM groups of different sizes are an extra block to accept", () => {
    const p = previewConversion(input({ currentType: "WAM", target: "SWISS", wamGroupSizes: [4, 3] }));
    if (p.kind !== "ready") throw new Error("expected ready");
    expect(p.acks).toEqual(["CONVERT_AFTER_ROUNDS", "CONVERT_WAM_GROUPS_UNEVEN"]);
    expect(p.extraBlocks).toEqual([{ code: "CONVERT_WAM_GROUPS_UNEVEN", params: { smallest: 3, largest: 4 } }]);
  });

  it("the consequence carries the planner's parameters", () => {
    const p = previewConversion(input({ target: "KNOCKOUT", cutSize: 8 }));
    if (p.kind !== "ready") throw new Error("expected ready");
    expect(p.consequence).toEqual({
      keptList: "1–2",
      keptCount: 2,
      deletedList: "3",
      deletedCount: 1,
      mode: "knockout",
      total: 5,
      cut: 8,
    });
  });

  it("hand-made kept rounds are listed", () => {
    const p = previewConversion(
      input({ rounds: [{ roundNumber: 1, status: "COMPLETED", handMade: true }, { roundNumber: 2, status: "COMPLETED", handMade: true }] }),
    );
    if (p.kind !== "ready") throw new Error("expected ready");
    expect(p.handMadeList).toBe("1–2");
  });

  it("WAM -> knockout bounds the cut by the groups", () => {
    const p = previewConversion(input({ currentType: "WAM", target: "KNOCKOUT", cutSize: 4, wamCutGroups: [4, 4] }));
    if (p.kind !== "ready") throw new Error("expected ready");
    expect(p.maxCut).toBe(8);
    expect(p.cutSize).toBe(4);
  });
});

describe("previewConversion: nothing played yet (only paired rounds)", () => {
  it("asks neither a total nor a cut and names the restart", () => {
    const p = previewConversion(input({ target: "KNOCKOUT", rounds: [{ roundNumber: 1, status: "PAIRED" }] }));
    if (p.kind !== "ready") throw new Error("expected ready");
    expect(p).toMatchObject({ mode: "in-place", needsTotal: false, needsCut: false, totalRounds: null, minTotal: 1, keptCount: 0, deletedList: "1" });
    expect(p.consequence).toMatchObject({ mode: "restart" });
    expect(p.nextSystem).toBe("KNOCKOUT");
  });
});

describe("previewConversion: the type disagrees with its stage", () => {
  const rounds = [
    { roundNumber: 1, status: "COMPLETED" },
    { roundNumber: 2, status: "COMPLETED" },
    { roundNumber: 3, status: "IN_PROGRESS" },
  ];

  it("adopting the stage's system asks nothing, keeps every round and counts the played ones", () => {
    const p = previewConversion(input({ currentType: "SWISS", target: "KNOCKOUT", pairedAs: "KNOCKOUT", rounds, currentRounds: 2 }));
    if (p.kind !== "ready") throw new Error("expected ready");
    expect(p).toMatchObject({
      mode: "adopt-stage",
      keptList: "1–3",
      keptCount: 3,
      deletedCount: 0,
      needsTotal: false,
      needsCut: false,
      minTotal: 3,
      totalRounds: 3,
      nextSystem: "KNOCKOUT",
      acks: ["CONVERT_KEEP_PAIRING_SYSTEM"],
    });
    expect(p.consequence).toMatchObject({ playedCount: 2, openCount: 1, openList: "3" });
    expect(p.extraBlocks).toEqual([]);
  });

  it("the cut bound follows the stage's system, not the type", () => {
    const p = previewConversion(
      input({ currentType: "SWISS", target: "KNOCKOUT", pairedAs: "WAM", rounds: rounds.slice(0, 2), cutSize: 4, wamCutGroups: [3, 3] }),
    );
    if (p.kind !== "ready") throw new Error("expected ready");
    expect(p.mode).toBe("append-stage");
    expect(p.maxCut).toBe(6);
  });
});

describe("convertRequestBody", () => {
  it("before round 1: only the target and the tiebreak choice", () => {
    expect(convertRequestBody("ROUND_ROBIN", { kind: "before-start" }, { applyRecommendedTiebreaks: true })).toEqual({
      action: "convertType",
      targetType: "ROUND_ROBIN",
      applyRecommendedTiebreaks: true,
    });
  });

  it("a blocked or invalid preview sends no options either", () => {
    expect(convertRequestBody("KNOCKOUT", { kind: "invalid", reason: "CUT_SIZE_REQUIRED", params: {} }, { applyRecommendedTiebreaks: false })).toEqual({
      action: "convertType",
      targetType: "KNOCKOUT",
      applyRecommendedTiebreaks: false,
    });
  });

  it("Swiss -> round robin after rounds: the total and the ack", () => {
    const p = previewConversion(input());
    expect(convertRequestBody("ROUND_ROBIN", p, { applyRecommendedTiebreaks: false })).toEqual({
      action: "convertType",
      targetType: "ROUND_ROBIN",
      applyRecommendedTiebreaks: false,
      totalRounds: 9,
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
  });

  it("Swiss -> knockout after rounds with FIDE: the cut and both acks, no total", () => {
    const p = previewConversion(input({ target: "KNOCKOUT", cutSize: 8, fideMode: "ACTIVE" }));
    expect(convertRequestBody("KNOCKOUT", p, { applyRecommendedTiebreaks: true })).toEqual({
      action: "convertType",
      targetType: "KNOCKOUT",
      applyRecommendedTiebreaks: true,
      cutSize: 8,
      acknowledge: ["CONVERT_AFTER_ROUNDS", "FIDE_MODE_LOCKED"],
    });
  });

  it("adopting the stage's system sends neither total nor cut", () => {
    const p = previewConversion(input({ target: "KNOCKOUT", pairedAs: "KNOCKOUT", cutSize: 8, totalRounds: 9 }));
    const body = convertRequestBody("KNOCKOUT", p, { applyRecommendedTiebreaks: false });
    expect(body).not.toHaveProperty("totalRounds");
    expect(body).not.toHaveProperty("cutSize");
    expect(body.acknowledge).toEqual(["CONVERT_KEEP_PAIRING_SYSTEM"]);
  });
});
