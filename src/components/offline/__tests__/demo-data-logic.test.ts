import { demoDataView, isRunning, progressPercent } from "../demo-data-logic";

describe("demo-data panel logic", () => {
  it("offers the load only on an empty list without demo data", () => {
    expect(demoDataView({ state: "none", tournamentCount: 0 }, true)).toBe("offer");
    expect(demoDataView({ state: "none", tournamentCount: 0 }, false)).toBe("hidden");
  });

  it("shows progress, the loaded line and problems regardless of the list", () => {
    for (const listEmpty of [true, false]) {
      expect(demoDataView({ state: "loading", tournamentCount: 0 }, listEmpty)).toBe("progress");
      expect(demoDataView({ state: "removing", tournamentCount: 3 }, listEmpty)).toBe("progress");
      expect(demoDataView({ state: "loaded", tournamentCount: 73 }, listEmpty)).toBe("loaded");
      expect(demoDataView({ state: "failed", tournamentCount: 2 }, listEmpty)).toBe("problem");
      expect(demoDataView({ state: "incomplete", tournamentCount: 2 }, listEmpty)).toBe("problem");
    }
  });

  it("polls only while a job runs; the percentage is bounded", () => {
    expect(isRunning({ state: "loading", tournamentCount: 0 })).toBe(true);
    expect(isRunning({ state: "loaded", tournamentCount: 1 })).toBe(false);
    expect(progressPercent({ state: "loading", tournamentCount: 0 })).toBe(0);
    expect(progressPercent({ state: "loading", tournamentCount: 0, progress: { done: 0, total: 0 } })).toBe(0);
    expect(progressPercent({ state: "loading", tournamentCount: 0, progress: { done: 37, total: 74 } })).toBe(50);
    expect(progressPercent({ state: "loading", tournamentCount: 0, progress: { done: 9, total: 4 } })).toBe(100);
  });
});
