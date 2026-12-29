import { describe, expect, test } from "vitest";
import {
  conversionTargets,
  planTypeConversion,
  repairTarget,
  type ConversionContext,
  type ConversionRound,
} from "@/lib/tournament-conversion";

/**
 * The repair of the "Saturday state" (final review, finding 1): a started
 * tournament whose single implicit stage pairs with another system than
 * `tournament.type` says. The conversion plans from the system that really
 * paired the rounds (`pairedAs`, the stage's system):
 *
 * - "convert to <tournament.type>" re-syncs the stage through the normal
 *   mid-event path (round robin → Swiss in place, played rounds kept);
 * - "convert to <the stage's system>" keeps every round and only corrects the
 *   type (`adopt-stage`) — the way out for every pair a mid-event conversion
 *   cannot do (a bracket, a WAM target, across the families).
 */

/** `played` completed rounds, then the rest of a schedule paired without results. */
function schedule(played: number, total: number): ConversionRound[] {
  return Array.from({ length: total }, (_, i) => ({
    roundNumber: i + 1,
    status: i + 1 <= played ? "COMPLETED" : "PAIRED",
  }));
}

const ctx = (over: Partial<ConversionContext> = {}): ConversionContext => ({
  activePlayerCount: 8,
  fideMode: "NONE",
  rounds: schedule(2, 7),
  stageCount: 1,
  currentRounds: 7,
  ...over,
});

describe("planTypeConversion with pairedAs — Saturday: type SWISS, the stage pairs a round robin", () => {
  test("convert to SWISS: in place from the round robin, rounds 1–2 kept, the unplayed schedule deleted", () => {
    const plan = planTypeConversion("SWISS", "SWISS", ctx({ pairedAs: "ROUND_ROBIN", totalRounds: 5 }));
    expect(plan).toMatchObject({
      ok: true,
      mode: "in-place",
      keptRounds: [1, 2],
      deletedRounds: [3, 4, 5, 6, 7],
      totalRounds: 5,
      stage: null,
      data: { type: "SWISS", rounds: 5, rrMode: "standard" },
    });
    if (!plan.ok) throw new Error("expected a plan");
    expect(plan.blocks.map((b) => b.code)).toEqual(["CONVERT_AFTER_ROUNDS"]);
    expect(plan.blocks[0].params).toMatchObject({ mode: "swiss", keptList: "1–2", deletedList: "3–7" });
  });

  test("convert to ROUND_ROBIN (the stage's system): every round kept, only the type corrected", () => {
    const plan = planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ pairedAs: "ROUND_ROBIN" }));
    expect(plan).toMatchObject({
      ok: true,
      mode: "adopt-stage",
      keptRounds: [1, 2, 3, 4, 5, 6, 7],
      deletedRounds: [],
      totalRounds: 7,
      stage: null,
      discardPendingRounds: false,
      data: { type: "ROUND_ROBIN", rounds: 7 },
    });
    if (!plan.ok) throw new Error("expected a plan");
    expect(plan.blocks.map((b) => b.code)).toEqual(["CONVERT_KEEP_PAIRING_SYSTEM"]);
    expect(plan.blocks[0].params).toMatchObject({ system: "ROUND_ROBIN", type: "SWISS" });
  });

  test("adopting never lowers the planned rounds below a round that exists", () => {
    const plan = planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ pairedAs: "ROUND_ROBIN", currentRounds: 5 }));
    expect(plan).toMatchObject({ ok: true, totalRounds: 7, data: { rounds: 7 } });
  });

  test("convert to KNOCKOUT: a knockout stage after the round robin's played rounds; the type becomes stage 0's system", () => {
    const plan = planTypeConversion("SWISS", "KNOCKOUT", ctx({ pairedAs: "ROUND_ROBIN", cutSize: 4 }));
    expect(plan).toMatchObject({
      ok: true,
      mode: "append-stage",
      keptRounds: [1, 2],
      data: { type: "ROUND_ROBIN" },
      stage: { pairingSystem: "KNOCKOUT", cutSize: 4 },
    });
  });

  test("a round in progress stops the repair as it stops every conversion", () => {
    const rounds = schedule(2, 7);
    rounds[2] = { roundNumber: 3, status: "IN_PROGRESS" };
    const plan = planTypeConversion("SWISS", "SWISS", ctx({ pairedAs: "ROUND_ROBIN", rounds }));
    expect(plan).toMatchObject({ ok: false, reason: "BLOCKED" });
  });

  test("adopting does not care about a round in progress (nothing is deleted)", () => {
    const rounds = schedule(2, 7);
    rounds[2] = { roundNumber: 3, status: "IN_PROGRESS" };
    const plan = planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ pairedAs: "ROUND_ROBIN", rounds }));
    expect(plan).toMatchObject({ ok: true, mode: "adopt-stage", keptRounds: [1, 2, 3, 4, 5, 6, 7] });
  });
});

describe("planTypeConversion with pairedAs — pairs a mid-event conversion cannot do", () => {
  test("a bracket under type SWISS: converting is CONVERT_FROM_KNOCKOUT, adopting the bracket works", () => {
    const rounds = schedule(2, 2);
    const refused = planTypeConversion("SWISS", "SWISS", ctx({ pairedAs: "KNOCKOUT", rounds }));
    expect(refused).toMatchObject({ ok: false, reason: "BLOCKED" });
    if (refused.ok || refused.reason !== "BLOCKED") throw new Error("expected a block");
    expect(refused.blocks.map((b) => b.code)).toEqual(["CONVERT_FROM_KNOCKOUT"]);
    expect(planTypeConversion("SWISS", "KNOCKOUT", ctx({ pairedAs: "KNOCKOUT", rounds }))).toMatchObject({
      ok: true,
      mode: "adopt-stage",
      data: { type: "KNOCKOUT" },
    });
  });

  test("a Swiss stage under type WAM: CONVERT_TO_WAM, adopting Swiss works", () => {
    const rounds = schedule(2, 2);
    expect(planTypeConversion("WAM", "WAM", ctx({ pairedAs: "SWISS", rounds }))).toMatchObject({
      ok: false,
      reason: "BLOCKED",
    });
    expect(planTypeConversion("WAM", "SWISS", ctx({ pairedAs: "SWISS", rounds }))).toMatchObject({
      ok: true,
      mode: "adopt-stage",
      data: { type: "SWISS" },
    });
  });

  test("team family: a Swiss-team stage under type RR_TEAM is repaired in place (RR team by hand)", () => {
    const plan = planTypeConversion("RR_TEAM", "RR_TEAM", ctx({ pairedAs: "SWISS_TEAM", rounds: schedule(2, 2) }));
    expect(plan).toMatchObject({ ok: true, mode: "in-place", data: { type: "RR_TEAM", rrMode: "manual" } });
  });

  test("across the families (a crafted backup): the type adopts the stage's system", () => {
    const rounds = schedule(2, 2);
    expect(planTypeConversion("SWISS", "SWISS", ctx({ pairedAs: "SWISS_TEAM", rounds }))).toMatchObject({
      ok: false,
      reason: "CROSS_FAMILY",
    });
    expect(planTypeConversion("SWISS", "SWISS_TEAM", ctx({ pairedAs: "SWISS_TEAM", rounds }))).toMatchObject({
      ok: true,
      mode: "adopt-stage",
      data: { type: "SWISS_TEAM" },
    });
  });

  test("FIDE mode (Swiss only): the repair to Swiss keeps it; adopting a round robin asks for the break-glass", () => {
    expect(
      planTypeConversion("SWISS", "SWISS", ctx({ pairedAs: "ROUND_ROBIN", fideMode: "ACTIVE" })),
    ).toMatchObject({ ok: true, mode: "in-place" });
    const adopt = planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ pairedAs: "ROUND_ROBIN", fideMode: "ACTIVE" }));
    expect(adopt).toMatchObject({ ok: true, mode: "adopt-stage" });
    if (!adopt.ok) throw new Error("expected a plan");
    expect(adopt.blocks.map((b) => b.code)).toEqual(["CONVERT_KEEP_PAIRING_SYSTEM", "CONVERT_FIDE_MODE"]);
  });

  test("pairedAs equal to the type, or before any round: the plain conversion", () => {
    expect(planTypeConversion("SWISS", "SWISS", ctx({ pairedAs: "SWISS" }))).toMatchObject({
      ok: false,
      reason: "SAME_TYPE",
    });
    expect(
      planTypeConversion("SWISS", "ROUND_ROBIN", ctx({ pairedAs: "ROUND_ROBIN", rounds: [] })),
    ).toMatchObject({ ok: true, mode: "in-place", keptRounds: [] });
  });
});

describe("conversionTargets / repairTarget", () => {
  test("without a mismatch: the other types of the family", () => {
    expect(conversionTargets("SWISS", null)).toEqual(["ROUND_ROBIN", "WAM", "KNOCKOUT"]);
    expect(repairTarget("SWISS", null)).toBeNull();
  });

  test("a mismatch: every type of the stage's family — the type itself repairs, the stage's system adopts", () => {
    expect(conversionTargets("SWISS", "ROUND_ROBIN")).toEqual(["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"]);
    expect(repairTarget("SWISS", "ROUND_ROBIN")).toBe("SWISS");
  });

  test("across the families the stage's family is offered and the repair adopts", () => {
    expect(conversionTargets("SWISS", "SWISS_TEAM")).toEqual(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"]);
    expect(repairTarget("SWISS", "SWISS_TEAM")).toBe("SWISS_TEAM");
  });

  test("a stage system that is no tournament type: nothing to offer", () => {
    expect(conversionTargets("SWISS", "PLACEMENT_BRACKET")).toEqual([]);
    expect(repairTarget("SWISS", "PLACEMENT_BRACKET")).toBeNull();
  });
});
