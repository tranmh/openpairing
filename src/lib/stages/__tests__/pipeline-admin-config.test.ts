import { describe, it, expect, expectTypeOf, vi } from "vitest";
import type { StageConfig } from "@/lib/validations/stage";

/**
 * Pure config helpers of src/lib/stages/pipeline-admin.ts:
 * `groupCountOfConfig` and `nonPow2OfConfig`. `pipeline-admin.ts` imports the
 * Prisma singleton for its DB helpers, so `@/lib/db` is mocked like the
 * neighbouring pipeline-admin-locked.test.ts does.
 */
vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    round: { findFirst: vi.fn(), count: vi.fn() },
    stage: { findMany: vi.fn() },
  },
}));

import { groupCountOfConfig, nonPow2OfConfig } from "../pipeline-admin";

/** One validated config per StagePairingSystem. */
const CONFIGS: Record<StageConfig["pairingSystem"], StageConfig> = {
  SWISS: { pairingSystem: "SWISS" },
  SWISS_TEAM: { pairingSystem: "SWISS_TEAM" },
  ROUND_ROBIN: { pairingSystem: "ROUND_ROBIN", groupCount: 4 },
  RR_TEAM: { pairingSystem: "RR_TEAM", groupCount: 3 },
  KNOCKOUT: { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
  KNOCKOUT_TEAM: { pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "SINGLE_ELIMINATION" },
  PLACEMENT_BRACKET: { pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" },
  WAM: { pairingSystem: "WAM" },
};

describe("nonPow2OfConfig", () => {
  it("returns the authored nonPow2 of a PLACEMENT_BRACKET config", () => {
    expect(nonPow2OfConfig({ pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" })).toBe("BYES");
    expect(nonPow2OfConfig({ pairingSystem: "PLACEMENT_BRACKET", nonPow2: "REJECT" })).toBe(
      "REJECT",
    );
  });

  it.each(
    Object.entries(CONFIGS).filter(([system]) => system !== "PLACEMENT_BRACKET"),
  )("is undefined for %s", (_system, config) => {
    expect(nonPow2OfConfig(config)).toBeUndefined();
  });

  it("has exactly the type of the former inline ternary", () => {
    expectTypeOf(nonPow2OfConfig).returns.toEqualTypeOf<"BYES" | "REJECT" | undefined>();
  });
});

describe("groupCountOfConfig", () => {
  it("returns the authored group count for the round-robin systems", () => {
    expect(groupCountOfConfig(CONFIGS.ROUND_ROBIN)).toBe(4);
    expect(groupCountOfConfig(CONFIGS.RR_TEAM)).toBe(3);
    expect(groupCountOfConfig({ pairingSystem: "ROUND_ROBIN" })).toBe(0);
  });

  it.each(
    Object.entries(CONFIGS).filter(([system]) => system !== "ROUND_ROBIN" && system !== "RR_TEAM"),
  )("is 0 for %s", (_system, config) => {
    expect(groupCountOfConfig(config)).toBe(0);
  });
});
