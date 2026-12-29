import { describe, it, expect } from "vitest";
import { generateScheduleDates } from "../schedule-autofill";

/**
 * Edge pins for the schedule autofill generator. The sole caller
 * (schedule-tab.tsx handleAutoFill) guards empty startDate/startTime and
 * hours <= 0 before calling, and roundCount comes from Tournament.rounds
 * (validated 1..99) — so several cases below document guard-protected
 * behavior rather than reachable production states.
 */

describe("generateScheduleDates edges", () => {
  it("returns an empty schedule for 0 rounds", () => {
    expect(
      generateScheduleDates({
        startDate: "2026-04-01",
        startTime: "09:00",
        intervalHours: 24,
        roundCount: 0,
      }),
    ).toEqual([]);
  });

  it("returns an empty schedule for a negative round count (guarded upstream)", () => {
    expect(
      generateScheduleDates({
        startDate: "2026-04-01",
        startTime: "09:00",
        intervalHours: 24,
        roundCount: -3,
      }),
    ).toEqual([]);
  });

  it("supports fractional interval hours (90-minute blitz rounds)", () => {
    const result = generateScheduleDates({
      startDate: "2026-04-01",
      startTime: "18:00",
      intervalHours: 1.5,
      roundCount: 3,
    });
    const t0 = new Date(result[0].dateTime).getTime();
    const t1 = new Date(result[1].dateTime).getTime();
    const t2 = new Date(result[2].dateTime).getTime();
    expect(t1 - t0).toBe(90 * 60 * 1000);
    expect(t2 - t1).toBe(90 * 60 * 1000);
  });

  it("every consecutive gap is exactly intervalHours of wall-clock time, also across a DST switch", () => {
    // The arithmetic is calendar-based (local wall clock): a "daily" (24 h)
    // schedule keeps its time of day across a DST switch — the UI labels
    // 24/48/168 as daily/every2Days/weekly. (Before: epoch-based, the rounds
    // after the switch moved by one hour.)
    const result = generateScheduleDates({
      startDate: "2026-03-27", // spans the 2026-03-29 EU DST switch
      startTime: "15:00",
      intervalHours: 24,
      roundCount: 5,
    });
    for (let i = 0; i < result.length; i++) {
      const d = new Date(result[i].dateTime);
      expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([27 + i, 15, 0]);
    }
  });

  it("crosses month and year boundaries correctly", () => {
    const result = generateScheduleDates({
      startDate: "2026-12-31",
      startTime: "23:00",
      intervalHours: 2,
      roundCount: 2,
    });
    const t0 = new Date(result[0].dateTime);
    const t1 = new Date(result[1].dateTime);
    expect(t1.getTime() - t0.getTime()).toBe(2 * 60 * 60 * 1000);
    // Round 2 lands in 2027 regardless of the runner's timezone
    // (2026-12-31T23:00 local + 2h = 2027-01-01T01:00 local).
    expect(t1.getFullYear()).toBe(2027);
  });

  it("interval 0 stacks every round on the same instant (guarded upstream: hours <= 0 blocked)", () => {
    const result = generateScheduleDates({
      startDate: "2026-04-01",
      startTime: "09:00",
      intervalHours: 0,
      roundCount: 3,
    });
    expect(new Set(result.map((r) => r.dateTime)).size).toBe(1);
  });

  it("round numbers are 1-based and sequential", () => {
    const result = generateScheduleDates({
      startDate: "2026-04-01",
      startTime: "09:00",
      intervalHours: 24,
      roundCount: 4,
    });
    expect(result.map((r) => r.roundNumber)).toEqual([1, 2, 3, 4]);
  });

  it("throws on an unparseable date (guarded upstream: date/time inputs cannot emit garbage)", () => {
    // Rule-3 guard note: Invalid Date → toISOString() throws RangeError. The
    // only caller feeds values from <input type=date|time>, which produce
    // either "" (guarded) or valid strings. Pinned so a future caller that
    // pipes free-text in here fails loudly in review, not silently.
    expect(() =>
      generateScheduleDates({
        startDate: "not-a-date",
        startTime: "09:00",
        intervalHours: 24,
        roundCount: 1,
      }),
    ).toThrow(RangeError);
  });
});
