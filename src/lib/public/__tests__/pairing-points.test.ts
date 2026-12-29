/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: vi.fn(),
}));

import { calculateStandings } from "@/lib/tiebreak/calculator";
import { scoresGoingIntoRound, formatPoints } from "@/lib/public/pairing-points";

const mockCalc = vi.mocked(calculateStandings);

describe("scoresGoingIntoRound", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns an empty map for round 1 without calling the calculator", async () => {
    const map = await scoresGoingIntoRound("t1", 1);
    expect(map.size).toBe(0);
    expect(mockCalc).not.toHaveBeenCalled();
  });

  it("uses standings after round N-1 as the points going into round N", async () => {
    mockCalc.mockResolvedValue({
      rows: [
        { playerId: "p1", score: 2.5 },
        { playerId: "p2", score: 1 },
        { playerId: "p3", score: 0 },
      ],
      tiebreakColumns: [],
    } as never);

    const map = await scoresGoingIntoRound("t1", 4);
    expect(mockCalc).toHaveBeenCalledWith("t1", 3);
    expect(map.get("p1")).toBe(2.5);
    expect(map.get("p2")).toBe(1);
    expect(map.get("p3")).toBe(0);
    expect(map.has("p4")).toBe(false);
  });
});

describe("formatPoints", () => {
  it("formats whole scores without a decimal", () => {
    expect(formatPoints(0)).toBe("0");
    expect(formatPoints(3)).toBe("3");
  });
  it("formats half points with one decimal", () => {
    expect(formatPoints(1.5)).toBe("1.5");
    expect(formatPoints(2.5)).toBe("2.5");
  });
});
