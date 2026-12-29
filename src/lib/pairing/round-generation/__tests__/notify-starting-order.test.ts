/// <reference types="vitest/globals" />
import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
  userActor: vi.fn(() => ({ kind: "USER", userId: "u1" })),
}));

import { logAudit } from "@/lib/audit";
import { auditRoundGenerated } from "../notify";
import type { StartingOrderOverride } from "../context";

/**
 * R4(a): the starting-order override is attached to the single round-1
 * ROUND_GENERATED entry instead of a second row.
 */
const override = (): StartingOrderOverride => ({
  criterion: "NATIONAL_RATING",
  fideRelevant: true,
  violations: { players: true },
});

beforeEach(() => vi.clearAllMocks());

describe("auditRoundGenerated + starting-order override", () => {
  test("round 1: the override is merged into the one ROUND_GENERATED entry and marked recorded", async () => {
    const o = override();
    await auditRoundGenerated("t1", { user: { id: "u1" } }, [{ id: "r1", roundNumber: 1 }], { mode: "swiss" }, o);
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({
      type: "ROUND_GENERATED",
      meta: {
        roundNumber: 1,
        mode: "swiss",
        startingOrderOverride: {
          criterion: "NATIONAL_RATING",
          fideRelevant: true,
          violations: { players: true },
        },
      },
    });
    expect(o.recorded).toBe(true);
  });

  test("multi-round batch containing round 1 (RR / WAM) also carries it", async () => {
    const o = override();
    await auditRoundGenerated(
      "t1",
      { user: { id: "u1" } },
      [{ id: "r1", roundNumber: 1 }, { id: "r2", roundNumber: 2 }],
      undefined,
      o,
    );
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({
      meta: { startingOrderOverride: { criterion: "NATIONAL_RATING" } },
    });
    expect(o.recorded).toBe(true);
  });

  test("rounds without round 1 never carry it", async () => {
    const o = override();
    await auditRoundGenerated("t1", { user: { id: "u1" } }, [{ id: "r5", roundNumber: 5 }], { mode: "swiss" }, o);
    expect(vi.mocked(logAudit).mock.calls[0][0]).not.toHaveProperty("meta.startingOrderOverride");
    expect(o.recorded).toBeFalsy();
  });
});
