import { describe, test, expect, vi } from "vitest";
import { resolvePublicStageScope } from "@/lib/stages/public-surface";

/**
 * `resolvePublicStageScope` reads StageGroups only for a round-robin stage
 * (ROUND_ROBIN, RR_TEAM — the only systems that carry them), as the kiosk and
 * the reports do (review finding 8 of A12): a Swiss stage pays no group query.
 */
function client(groups: { id: string; index: number; label: string }[]) {
  return {
    stageGroup: { findMany: vi.fn(async () => groups) },
    stageSlot: {
      findMany: vi.fn(async () => [
        { playerId: "p1", teamId: null, groupId: groups[0]?.id ?? null },
        { playerId: "p2", teamId: null, groupId: groups[1]?.id ?? null },
      ]),
    },
  };
}

describe("resolvePublicStageScope reads groups for a round robin only", () => {
  test("a Swiss stage past index 0: no group query, the stage's scope", async () => {
    const c = client([]);
    const swiss = { id: "s1", index: 1, pairingSystem: "SWISS" as const };
    const out = await resolvePublicStageScope(swiss, "individual", c as never);
    expect(c.stageGroup.findMany).not.toHaveBeenCalled();
    expect(out).toEqual({ variant: "single", scope: { stageId: "s1", entrantIds: ["p1", "p2"] } });
  });

  test("a round-robin stage: its groups", async () => {
    const c = client([
      { id: "gA", index: 0, label: "A" },
      { id: "gB", index: 1, label: "B" },
    ]);
    const roundRobin = { id: "s1", index: 1, pairingSystem: "ROUND_ROBIN" as const };
    const out = await resolvePublicStageScope(roundRobin, "individual", c as never);
    expect(c.stageGroup.findMany).toHaveBeenCalledTimes(1);
    expect(out.variant).toBe("grouped");
  });
});
