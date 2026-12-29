import { describe, it, expect } from "vitest";
import { planGrandFinalAdvancement } from "../round-dispatch";
import type { KoMatchResult } from "../types";

const gf = (
  white: string,
  black: string,
  whiteScore: number,
  blackScore: number,
): KoMatchResult => ({
  slotNumber: 1,
  playerAId: white,
  playerBId: black,
  playerAScore: whiteScore,
  playerBScore: blackScore,
});

describe("planGrandFinalAdvancement — single-final mode (no reset)", () => {
  it("WB player wins GF → tournament complete, WB champion", () => {
    const out = planGrandFinalAdvancement(gf("wb", "lb", 1, 0), "wb", "lb", "SINGLE_FINAL");
    expect(out.tournamentComplete).toBe(true);
    expect(out.championId).toBe("wb");
    expect(out.runnerUpId).toBe("lb");
    expect(out.resetRound).toBeNull();
    expect(out.tiedMatch).toBeNull();
  });

  it("LB player wins GF → tournament complete, LB champion (no rematch)", () => {
    const out = planGrandFinalAdvancement(gf("wb", "lb", 0, 1), "wb", "lb", "SINGLE_FINAL");
    expect(out.tournamentComplete).toBe(true);
    expect(out.championId).toBe("lb");
    expect(out.runnerUpId).toBe("wb");
    expect(out.resetRound).toBeNull();
  });

  it("works regardless of which side of the pairing was 'playerA'", () => {
    // LB player happens to be white (playerA) on the GF pairing.
    const out = planGrandFinalAdvancement(gf("lb", "wb", 1, 0), "wb", "lb", "SINGLE_FINAL");
    expect(out.championId).toBe("lb");
    expect(out.runnerUpId).toBe("wb");
  });
});

describe("planGrandFinalAdvancement — bracket-reset mode", () => {
  it("WB player wins GF → tournament complete (no reset needed; LB has 2nd loss)", () => {
    const out = planGrandFinalAdvancement(gf("wb", "lb", 1, 0), "wb", "lb", "BRACKET_RESET");
    expect(out.tournamentComplete).toBe(true);
    expect(out.championId).toBe("wb");
    expect(out.resetRound).toBeNull();
  });

  it("LB player wins GF → reset round scheduled, no champion yet", () => {
    const out = planGrandFinalAdvancement(gf("wb", "lb", 0, 1), "wb", "lb", "BRACKET_RESET");
    expect(out.tournamentComplete).toBe(false);
    expect(out.championId).toBeNull();
    expect(out.runnerUpId).toBeNull();
    expect(out.resetRound).not.toBeNull();
    expect(out.resetRound!.bracketType).toBe("GRAND_FINAL_RESET");
    // Reset round contains both finalists.
    const ids = out.resetRound!.slots.map((s) => s.playerId);
    expect(ids).toContain("wb");
    expect(ids).toContain("lb");
    expect(out.resetRound!.slots).toHaveLength(2);
  });
});

describe("planGrandFinalAdvancement — tied GF", () => {
  it("tied result surfaces tiedMatch and does NOT schedule reset/complete", () => {
    const out = planGrandFinalAdvancement(gf("wb", "lb", 0.5, 0.5), "wb", "lb", "BRACKET_RESET");
    expect(out.tiedMatch).not.toBeNull();
    expect(out.tournamentComplete).toBe(false);
    expect(out.resetRound).toBeNull();
    expect(out.championId).toBeNull();
  });

  it("tied result with SINGLE_FINAL also surfaces tiedMatch", () => {
    const out = planGrandFinalAdvancement(gf("wb", "lb", 0.5, 0.5), "wb", "lb", "SINGLE_FINAL");
    expect(out.tiedMatch).not.toBeNull();
    expect(out.tournamentComplete).toBe(false);
  });
});

describe("planGrandFinalAdvancement — input validation", () => {
  it("throws when wbChampionId is not present in the GF pairing", () => {
    expect(() =>
      planGrandFinalAdvancement(gf("alice", "bob", 1, 0), "carol", "bob", "SINGLE_FINAL"),
    ).toThrow();
  });

  it("throws when lbChampionId is not present in the GF pairing", () => {
    expect(() =>
      planGrandFinalAdvancement(gf("alice", "bob", 1, 0), "alice", "carol", "SINGLE_FINAL"),
    ).toThrow();
  });

  it("throws when wbChampionId === lbChampionId (same player on both sides)", () => {
    expect(() =>
      planGrandFinalAdvancement(gf("alice", "alice", 1, 0), "alice", "alice", "BRACKET_RESET"),
    ).toThrow();
  });
});
