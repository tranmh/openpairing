import { describe, it, expect } from "vitest";
import { tournamentFormSchema, tournamentDefaults } from "../tournament";

const base = { ...tournamentDefaults, name: "Team Cup" };

/**
 * RISK-024 documentation (closes Batch 04's deferral): the tournament form
 * shows the Vereinsschutz block for SWISS and SWISS_TEAM alike
 * (tournament-form.tsx gates on `tournamentType === "SWISS" ||
 * tournamentType === "SWISS_TEAM"`), and this schema accepts
 * clubProtection=true (+ thresholds) for SWISS_TEAM — but Batch 04
 * established the team pairing flow drops it entirely (teamControls carries
 * no clubGroups; the team TRF writer never calls applyControls). An arbiter
 * who enables club protection on a team event saves dead config and believes
 * same-club teams are being protected when they are not.
 *
 * Triage options (Batch 04): wire clubGroups through teamPairingInputToTrf,
 * OR forbid the flag for SWISS_TEAM here (like the threshold rule below).
 * These it.fails codify the "forbid" reading — DELETE them (and keep the
 * SWISS guards) if triage wires the team flow instead.
 */
describe("clubProtection on SWISS_TEAM (RISK-024, dead config)", () => {
  it.fails("rejects clubProtection=true for SWISS_TEAM until the team flow honors it", () => {
    const result = tournamentFormSchema.safeParse({
      ...base,
      type: "SWISS_TEAM",
      clubProtection: true,
    });
    expect(result.success).toBe(false);
  });

  it.fails("rejects SWISS_TEAM clubProtection thresholds (doubly dead config)", () => {
    const result = tournamentFormSchema.safeParse({
      ...base,
      type: "SWISS_TEAM",
      clubProtection: true,
      clubProtectionUntilRound: 3,
      clubProtectionMinScore: 2,
    });
    expect(result.success).toBe(false);
  });

  // Guards any fix must keep green: the individual-Swiss flow DOES honor
  // clubProtection (pairing-controls clubGroups), so SWISS stays accepted.
  it("keeps clubProtection accepted for SWISS", () => {
    expect(
      tournamentFormSchema.safeParse({ ...base, type: "SWISS", clubProtection: true }).success,
    ).toBe(true);
  });

  it("keeps SWISS thresholds accepted alongside clubProtection", () => {
    expect(
      tournamentFormSchema.safeParse({
        ...base,
        type: "SWISS",
        clubProtection: true,
        clubProtectionUntilRound: 3,
        clubProtectionMinScore: 2.5,
      }).success,
    ).toBe(true);
  });
});
