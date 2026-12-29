import { describe, it, expect, vi } from "vitest";
import {
  convertRequestBody,
  defaultCutSize,
  knockoutCutBounds,
  previewConversion,
  type ConvertPreviewInput,
} from "../convert-type-logic";
import { convertTournamentType } from "../convert-type-api";
import { roundSystemLabels } from "@/components/pairing/round-logic";

/**
 * The convert dialog after rounds were played (docs/plans/arbiter-flexibility.md,
 * Phase 3): before confirming it states what is kept, what is deleted, the
 * new round count / cut size and that a backup is taken — computed with the
 * same planner the server answers from.
 */

const rounds = (played: number, total: number) =>
  Array.from({ length: total }, (_, i) => ({
    roundNumber: i + 1,
    status: i < played ? "COMPLETED" : "PAIRED",
  }));

const base: ConvertPreviewInput = {
  tournamentId: "t1",
  currentType: "ROUND_ROBIN",
  target: "SWISS",
  rounds: rounds(2, 7),
  activeEntrants: 8,
  fideMode: "NONE",
  stageCount: 1,
  currentRounds: 7,
};

describe("previewConversion", () => {
  it("no started round: the dialog of before round 1", () => {
    expect(previewConversion({ ...base, rounds: [] })).toEqual({ kind: "before-start" });
    expect(previewConversion({ ...base, rounds: [{ roundNumber: 1, status: "PENDING" }] })).toEqual({
      kind: "before-start",
    });
  });

  it("Saturday: round robin → Swiss after two rounds — kept, deleted, the total asked, acks to send", () => {
    expect(previewConversion({ ...base, totalRounds: 5 })).toEqual({
      kind: "ready",
      mode: "in-place",
      keptList: "1–2",
      keptCount: 2,
      deletedList: "3–7",
      deletedCount: 5,
      handMadeList: "",
      totalRounds: 5,
      minTotal: 3,
      needsTotal: true,
      needsCut: false,
      cutSize: null,
      maxCut: 8,
      consequence: { mode: "swiss", total: 5, cut: 0, keptList: "1–2", keptCount: 2, deletedList: "3–7", deletedCount: 5 },
      extraBlocks: [],
      acks: ["CONVERT_AFTER_ROUNDS"],
      nextSystem: "SWISS",
    });
  });

  it("without a total the planner's suggestion is shown", () => {
    const p = previewConversion(base);
    expect(p.kind === "ready" && p.totalRounds).toBe(7);
  });

  it("a total below played + 1 is invalid with the minimum", () => {
    expect(previewConversion({ ...base, totalRounds: 2 })).toEqual({
      kind: "invalid",
      reason: "TOTAL_ROUNDS_TOO_SMALL",
      params: { min: 3 },
    });
  });

  it("Swiss → knockout: the cut decides the stage; the next round is a knockout round", () => {
    const p = previewConversion({ ...base, currentType: "SWISS", target: "KNOCKOUT", rounds: rounds(3, 3), cutSize: 4 });
    expect(p).toMatchObject({
      kind: "ready",
      mode: "append-stage",
      needsCut: true,
      needsTotal: false,
      cutSize: 4,
      maxCut: 8,
      totalRounds: 5,
      nextSystem: "KNOCKOUT",
      consequence: { mode: "knockout", cut: 4 },
    });
  });

  it("a round in progress: blocked, with its ways out", () => {
    const p = previewConversion({
      ...base,
      rounds: [...rounds(2, 2), { roundNumber: 3, status: "IN_PROGRESS" }],
    });
    expect(p).toMatchObject({ kind: "blocked" });
    if (p.kind !== "blocked") return;
    expect(p.blocks[0]).toMatchObject({
      code: "CONVERT_ROUND_IN_PROGRESS",
      params: { roundNumber: 3 },
      workarounds: [
        { id: "enterResults", href: "/tournaments/t1/pairings", params: { roundNumber: 3 } },
        { id: "forceCompleteRound", href: "/tournaments/t1/pairings", params: { roundNumber: 3 } },
        { id: "deleteRound", href: "/tournaments/t1/pairings", params: { roundNumber: 3 } },
        { id: "openPairings", href: "/tournaments/t1/pairings" },
      ],
    });
  });

  it("knockout after rounds: blocked, copy or continue by hand", () => {
    const p = previewConversion({ ...base, tournamentId: "t9", currentType: "KNOCKOUT", target: "SWISS", rounds: rounds(1, 1) });
    expect(p).toMatchObject({
      kind: "blocked",
      blocks: [
        {
          code: "CONVERT_FROM_KNOCKOUT",
          workarounds: [
            { id: "copyTournament", href: "/tournaments/t9" },
            { id: "openPairings", href: "/tournaments/t9/pairings" },
          ],
        },
      ],
    });
  });

  it("WAM groups of different sizes: one more thing to accept", () => {
    const p = previewConversion({ ...base, currentType: "WAM", target: "SWISS", wamGroupSizes: [4, 3] });
    expect(p.kind === "ready" && p.acks).toEqual(["CONVERT_AFTER_ROUNDS", "CONVERT_WAM_GROUPS_UNEVEN"]);
    expect(p.kind === "ready" && p.extraBlocks).toEqual([
      { code: "CONVERT_WAM_GROUPS_UNEVEN", params: { smallest: 3, largest: 4 } },
    ]);
  });
});

// Final review, finding 1: type SWISS while the single implicit stage paired
// a round robin ("Saturday state"). The dialog plans from the stage's system.
describe("previewConversion — type and stage system disagree", () => {
  const mismatch: ConvertPreviewInput = { ...base, currentType: "SWISS", pairedAs: "ROUND_ROBIN" };

  it("the repair (to the type): round robin → Swiss in place, kept / deleted, the total asked", () => {
    expect(previewConversion({ ...mismatch, target: "SWISS", totalRounds: 5 })).toMatchObject({
      kind: "ready",
      mode: "in-place",
      keptList: "1–2",
      deletedList: "3–7",
      needsTotal: true,
      totalRounds: 5,
      acks: ["CONVERT_AFTER_ROUNDS"],
      nextSystem: "SWISS",
    });
  });

  it("adopting the stage's system: every round kept, nothing asked, its own acknowledgement", () => {
    const p = previewConversion({ ...mismatch, target: "ROUND_ROBIN" });
    expect(p).toMatchObject({
      kind: "ready",
      mode: "adopt-stage",
      keptList: "1–7",
      keptCount: 7,
      deletedList: "",
      deletedCount: 0,
      needsTotal: false,
      needsCut: false,
      acks: ["CONVERT_KEEP_PAIRING_SYSTEM"],
      nextSystem: "ROUND_ROBIN",
    });
    expect(convertRequestBody("ROUND_ROBIN", p, { applyRecommendedTiebreaks: false })).toEqual({
      action: "convertType",
      targetType: "ROUND_ROBIN",
      applyRecommendedTiebreaks: false,
      acknowledge: ["CONVERT_KEEP_PAIRING_SYSTEM"],
    });
  });
});

// Final review, finding 10: leaving Swiss in FIDE mode is the FIDE
// break-glass (CONVERT_FIDE_MODE, class i). The dialog explains it with the
// other acceptances and sends its ack (FIDE_MODE_LOCKED), not the block code.
describe("previewConversion — FIDE mode", () => {
  it("Swiss → round robin after two rounds: the FIDE break-glass to accept, sent as FIDE_MODE_LOCKED", () => {
    const p = previewConversion({ ...base, currentType: "SWISS", target: "ROUND_ROBIN", fideMode: "ACTIVE" });
    expect(p).toMatchObject({ kind: "ready", extraBlocks: [{ code: "CONVERT_FIDE_MODE" }] });
    expect(p.kind === "ready" && p.acks).toEqual(["CONVERT_AFTER_ROUNDS", "FIDE_MODE_LOCKED"]);
  });
});

describe("defaultCutSize", () => {
  it.each([
    [2, 2],
    [5, 4],
    [8, 8],
    [20, 8],
    [1, 2],
  ])("%i entrants → %i", (n, cut) => {
    expect(defaultCutSize(n)).toBe(cut);
  });
});

// A9 (WAM knockout on stages): a WAM of several groups is cut per group, so
// the dialog's cut is a multiple of the group count, at most the smallest
// group per group; its default sends the top half of the smallest group.
describe("knockoutCutBounds", () => {
  it("Swiss / round robin / a one-group WAM: 2 to the active field, the default cut", () => {
    expect(knockoutCutBounds("SWISS", 8, [])).toEqual({ groups: null, max: 8, defaultCut: 8 });
    expect(knockoutCutBounds("WAM", 6, [6])).toEqual({ groups: null, max: 6, defaultCut: 4 });
  });

  it("WAM groups [4, 4]: a multiple of 2 up to 8, default the top two of each group", () => {
    expect(knockoutCutBounds("WAM", 8, [4, 4])).toEqual({ groups: 2, max: 8, defaultCut: 4 });
  });

  it("WAM groups of different sizes [5, 5, 3]: at most 3 per group, default 2 per group", () => {
    expect(knockoutCutBounds("WAM", 13, [5, 5, 3])).toEqual({ groups: 3, max: 9, defaultCut: 6 });
  });

  it("a WAM single cut group: its active players bound the cut, not the active field", () => {
    expect(knockoutCutBounds("WAM", 9, [6])).toEqual({ groups: null, max: 6, defaultCut: 4 });
  });

  it("the dialog's default cut is one the planner accepts", () => {
    const p = previewConversion({
      ...base,
      currentType: "WAM",
      target: "KNOCKOUT",
      rounds: rounds(3, 3),
      wamGroupSizes: [4, 4, 4],
      wamCutGroups: [4, 4, 4],
      cutSize: knockoutCutBounds("WAM", 12, [4, 4, 4]).defaultCut,
    });
    expect(p).toMatchObject({ kind: "ready", mode: "append-stage", cutSize: 6, needsCut: true, maxCut: 12 });
  });
});

describe("convertRequestBody", () => {
  it("before round 1: as before", () => {
    expect(convertRequestBody("SWISS", { kind: "before-start" }, { applyRecommendedTiebreaks: true })).toEqual({
      action: "convertType",
      targetType: "SWISS",
      applyRecommendedTiebreaks: true,
    });
  });

  it("after rounds: the total or the cut, and every acknowledgement", () => {
    const preview = previewConversion({ ...base, totalRounds: 5 });
    expect(convertRequestBody("SWISS", preview, { applyRecommendedTiebreaks: false })).toEqual({
      action: "convertType",
      targetType: "SWISS",
      applyRecommendedTiebreaks: false,
      totalRounds: 5,
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
    const ko = previewConversion({ ...base, currentType: "SWISS", target: "KNOCKOUT", rounds: rounds(3, 3), cutSize: 4 });
    expect(convertRequestBody("KNOCKOUT", ko, { applyRecommendedTiebreaks: false })).toMatchObject({
      cutSize: 4,
      acknowledge: ["CONVERT_AFTER_ROUNDS"],
    });
  });
});

describe("convertTournamentType — PUT /api/tournaments/:id", () => {
  it("sends the body as JSON and merges the acknowledgements the dialog accepted", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ id: "t1" }), { status: 200 }));
    await convertTournamentType("t1", { action: "convertType", targetType: "SWISS", acknowledge: ["A"] }, ["B"], f);
    expect(f).toHaveBeenCalledWith("/api/tournaments/t1", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "convertType", targetType: "SWISS", acknowledge: ["A", "B"] }),
    });
  });
});

describe("roundSystemLabels", () => {
  it("names the system per round only when rounds of more than one system are listed", () => {
    expect(
      roundSystemLabels([
        { roundNumber: 1, pairingSystem: "ROUND_ROBIN" },
        { roundNumber: 2, pairingSystem: "ROUND_ROBIN" },
        { roundNumber: 3, pairingSystem: "SWISS" },
        { roundNumber: 4, pairingSystem: null },
      ]),
    ).toEqual({ 1: "ROUND_ROBIN", 2: "ROUND_ROBIN", 3: "SWISS" });
    expect(roundSystemLabels([{ roundNumber: 1, pairingSystem: "SWISS" }, { roundNumber: 2 }])).toEqual({});
  });
});
