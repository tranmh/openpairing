import { describe, it, expect } from "vitest";
import { roundChipClass } from "../round-chips";

describe("roundChipClass", () => {
  it("marks a COMPLETED round as done", () => {
    expect(roundChipClass({ selected: false, status: "COMPLETED" })).toBe(
      "r done"
    );
  });

  it("marks a PAIRED round as paired (amber) even when not selected", () => {
    // Regression for the bug: viewing round 4 while round 5 is PAIRED — round
    // 5's tab must still be highlighted amber.
    expect(roundChipClass({ selected: false, status: "PAIRED" })).toBe(
      "r paired"
    );
  });

  it("treats IN_PROGRESS like PAIRED (amber, not yet done)", () => {
    expect(roundChipClass({ selected: false, status: "IN_PROGRESS" })).toBe(
      "r paired"
    );
  });

  it("gives PENDING / unknown status no status colour", () => {
    expect(roundChipClass({ selected: false, status: "PENDING" })).toBe("r");
    expect(roundChipClass({ selected: false })).toBe("r");
  });

  it("colours a tab by its OWN status regardless of selection", () => {
    // The selected round being earlier must NOT strip a later round's colour.
    const laterPaired = roundChipClass({ selected: false, status: "PAIRED" });
    expect(laterPaired).toContain("paired");
  });

  it("adds 'on' for the selected round but keeps its status colour", () => {
    expect(roundChipClass({ selected: true, status: "COMPLETED" })).toBe(
      "r on done"
    );
    expect(roundChipClass({ selected: true, status: "PAIRED" })).toBe(
      "r on paired"
    );
  });

  it("selected PENDING round is just 'r on'", () => {
    expect(roundChipClass({ selected: true, status: "PENDING" })).toBe("r on");
  });
});
