import { describe, expect, it } from "vitest";
import { isManualTournamentStatus, MANUAL_TOURNAMENT_STATUSES } from "../set-status";

describe("isManualTournamentStatus", () => {
  it.each([
    ["COMPLETED", true],
    ["IN_PROGRESS", true],
    ["SETUP", false],
    ["completed", false],
    ["", false],
    [undefined, false],
    [null, false],
    [1, false],
    [{ status: "COMPLETED" }, false],
  ])("%j → %s", (value, allowed) => {
    expect(isManualTournamentStatus(value)).toBe(allowed);
  });

  it("accepts exactly the listed statuses", () => {
    expect(MANUAL_TOURNAMENT_STATUSES.every((s) => isManualTournamentStatus(s))).toBe(true);
    expect([...MANUAL_TOURNAMENT_STATUSES]).toEqual(["COMPLETED", "IN_PROGRESS"]);
  });
});
