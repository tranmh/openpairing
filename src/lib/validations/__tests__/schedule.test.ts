import { describe, it, expect } from "vitest";
import { schedulePutSchema } from "../schedule";

describe("schedulePutSchema", () => {
  it("accepts valid schedule array", () => {
    const result = schedulePutSchema.safeParse({
      schedules: [
        { roundNumber: 1, dateTime: "2026-04-01T09:00:00.000Z" },
        { roundNumber: 2, dateTime: "2026-04-02T09:00:00.000Z" },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts empty schedule array (clears all)", () => {
    const result = schedulePutSchema.safeParse({ schedules: [] });
    expect(result.success).toBe(true);
  });

  it("rejects roundNumber < 1", () => {
    const result = schedulePutSchema.safeParse({
      schedules: [{ roundNumber: 0, dateTime: "2026-04-01T09:00:00.000Z" }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid dateTime", () => {
    const result = schedulePutSchema.safeParse({
      schedules: [{ roundNumber: 1, dateTime: "not-a-date" }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing roundNumber", () => {
    const result = schedulePutSchema.safeParse({
      schedules: [{ dateTime: "2026-04-01T09:00:00.000Z" }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing dateTime", () => {
    const result = schedulePutSchema.safeParse({
      schedules: [{ roundNumber: 1 }],
    });
    expect(result.success).toBe(false);
  });
});

describe("schedulePutSchema: a round listed twice (final review: refused before the per-round upsert)", () => {
  it("is a validation error, not 'the last wins'", () => {
    const at = "2026-10-04T14:00:00+02:00";
    expect(schedulePutSchema.safeParse({ schedules: [{ roundNumber: 1, dateTime: at }, { roundNumber: 1, dateTime: at }] }).success).toBe(false);
    expect(schedulePutSchema.safeParse({ schedules: [{ roundNumber: 1, dateTime: at }, { roundNumber: 2, dateTime: at }] }).success).toBe(true);
  });
});
