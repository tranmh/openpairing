import { describe, it, expect } from "vitest";
import { generateScheduleDates } from "../schedule-autofill";

describe("generateScheduleDates", () => {
  it("generates daily schedule for 3 rounds", () => {
    const result = generateScheduleDates({
      startDate: "2026-04-01",
      startTime: "09:00",
      intervalHours: 24,
      roundCount: 3,
    });
    expect(result).toEqual([
      { roundNumber: 1, dateTime: new Date("2026-04-01T09:00:00").toISOString() },
      { roundNumber: 2, dateTime: new Date("2026-04-02T09:00:00").toISOString() },
      { roundNumber: 3, dateTime: new Date("2026-04-03T09:00:00").toISOString() },
    ]);
  });

  it("generates every-2-days schedule", () => {
    const result = generateScheduleDates({
      startDate: "2026-04-01",
      startTime: "14:30",
      intervalHours: 48,
      roundCount: 2,
    });
    expect(result).toEqual([
      { roundNumber: 1, dateTime: new Date("2026-04-01T14:30:00").toISOString() },
      { roundNumber: 2, dateTime: new Date("2026-04-03T14:30:00").toISOString() },
    ]);
  });

  it("generates weekly schedule", () => {
    const result = generateScheduleDates({
      startDate: "2026-04-01",
      startTime: "10:00",
      intervalHours: 168,
      roundCount: 2,
    });
    expect(result).toEqual([
      { roundNumber: 1, dateTime: new Date("2026-04-01T10:00:00").toISOString() },
      { roundNumber: 2, dateTime: new Date("2026-04-08T10:00:00").toISOString() },
    ]);
  });

  it("generates single round", () => {
    const result = generateScheduleDates({
      startDate: "2026-04-01",
      startTime: "09:00",
      intervalHours: 24,
      roundCount: 1,
    });
    expect(result).toHaveLength(1);
    expect(result[0].roundNumber).toBe(1);
  });

  it("handles custom interval (3 hours)", () => {
    const result = generateScheduleDates({
      startDate: "2026-04-01",
      startTime: "09:00",
      intervalHours: 3,
      roundCount: 3,
    });
    expect(result).toEqual([
      { roundNumber: 1, dateTime: new Date("2026-04-01T09:00:00").toISOString() },
      { roundNumber: 2, dateTime: new Date("2026-04-01T12:00:00").toISOString() },
      { roundNumber: 3, dateTime: new Date("2026-04-01T15:00:00").toISOString() },
    ]);
  });
});
