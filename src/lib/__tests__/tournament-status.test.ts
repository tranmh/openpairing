import { describe, it, expect } from "vitest";
import { decideTournamentStatus } from "../tournament-status";

describe("decideTournamentStatus", () => {
  it("completes when the final round is the last completed round", () => {
    expect(
      decideTournamentStatus({
        currentStatus: "IN_PROGRESS",
        totalRounds: 7,
        completedRounds: 7,
      }),
    ).toBe("COMPLETED");
  });

  it("stays IN_PROGRESS while rounds remain", () => {
    expect(
      decideTournamentStatus({
        currentStatus: "IN_PROGRESS",
        totalRounds: 7,
        completedRounds: 6,
      }),
    ).toBe("IN_PROGRESS");
  });

  it("reverts COMPLETED → IN_PROGRESS when a round is reopened", () => {
    expect(
      decideTournamentStatus({
        currentStatus: "COMPLETED",
        totalRounds: 7,
        completedRounds: 6,
      }),
    ).toBe("IN_PROGRESS");
  });

  it("keeps COMPLETED when all rounds are still complete", () => {
    expect(
      decideTournamentStatus({
        currentStatus: "COMPLETED",
        totalRounds: 7,
        completedRounds: 7,
      }),
    ).toBe("COMPLETED");
  });

  it("leaves SETUP untouched before any round completes", () => {
    expect(
      decideTournamentStatus({
        currentStatus: "SETUP",
        totalRounds: 5,
        completedRounds: 0,
      }),
    ).toBe("SETUP");
  });

  it("completes a single-round tournament", () => {
    expect(
      decideTournamentStatus({
        currentStatus: "IN_PROGRESS",
        totalRounds: 1,
        completedRounds: 1,
      }),
    ).toBe("COMPLETED");
  });

  it("never completes a tournament with zero scheduled rounds", () => {
    expect(
      decideTournamentStatus({
        currentStatus: "SETUP",
        totalRounds: 0,
        completedRounds: 0,
      }),
    ).toBe("SETUP");
  });

  it("is robust to over-counting (completedRounds > totalRounds)", () => {
    // Strengthened: previously used 9/9, which is equality, not over-counting
    // (a `>=` → `===` mutant survived). KO tiebreak rounds and stale counts
    // can push completedRounds past totalRounds.
    expect(
      decideTournamentStatus({
        currentStatus: "IN_PROGRESS",
        totalRounds: 9,
        completedRounds: 10,
      }),
    ).toBe("COMPLETED");
  });

  it("completes straight from SETUP when every round is already complete", () => {
    // Reachable via backup import: rounds arrive COMPLETED while the restored
    // status field still says SETUP.
    expect(
      decideTournamentStatus({
        currentStatus: "SETUP",
        totalRounds: 3,
        completedRounds: 3,
      }),
    ).toBe("COMPLETED");
  });
});
