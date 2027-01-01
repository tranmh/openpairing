import { describe, expect, it } from "vitest";
import type { ActivityItem } from "../types";
import { groupActivity } from "../group-activity";

const item = (tournamentId: string, roundNumber: number): ActivityItem => ({
  type: "ROUND_COMPLETED",
  at: "2026-01-01T00:00:00Z",
  tournamentId,
  tournamentName: `Name ${tournamentId}`,
  publicSlug: tournamentId,
  roundNumber,
});

describe("groupActivity", () => {
  it("gathers a tournament's entries, in the order of the newest one", () => {
    const groups = groupActivity([item("a", 3), item("b", 1), item("a", 2)]);
    expect(groups.map((g) => [g.tournamentId, g.items.map((i) => i.roundNumber)])).toEqual([
      ["a", [3, 2]],
      ["b", [1]],
    ]);
  });

  it("shows at most eight entries over all tournaments", () => {
    const many = Array.from({ length: 12 }, (_, i) => item(i % 2 ? "a" : "b", i));
    expect(groupActivity(many).flatMap((g) => g.items)).toHaveLength(8);
  });

  it("is empty without entries", () => {
    expect(groupActivity([])).toEqual([]);
  });
});
