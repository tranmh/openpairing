/// <reference types="vitest/globals" />
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: vi.fn(),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: vi.fn(),
}));

import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { scoresBeforeKind, loadScoresBefore } from "@/lib/pairing/scores-before";

const mockCalc = vi.mocked(calculateStandings);
const mockTeamCalc = vi.mocked(calculateTeamStandings);

describe("scoresBeforeKind", () => {
  it("individual list systems show player points", () => {
    expect(scoresBeforeKind("SWISS")).toBe("individual");
    expect(scoresBeforeKind("ROUND_ROBIN")).toBe("individual");
    expect(scoresBeforeKind("WAM")).toBe("individual");
  });

  it("team list systems show team match points", () => {
    expect(scoresBeforeKind("SWISS_TEAM")).toBe("team");
    expect(scoresBeforeKind("RR_TEAM")).toBe("team");
  });

  it("brackets show nothing — a running score is meaningless in a KO tree", () => {
    expect(scoresBeforeKind("KNOCKOUT")).toBeNull();
    expect(scoresBeforeKind("KNOCKOUT_TEAM")).toBeNull();
    expect(scoresBeforeKind("PLACEMENT_BRACKET")).toBeNull();
  });
});

describe("loadScoresBefore", () => {
  beforeEach(() => vi.clearAllMocks());

  it("individual: standings score after round N-1, keyed by player id", async () => {
    mockCalc.mockResolvedValue({
      rows: [
        { playerId: "p1", score: 2.5 },
        { playerId: "p2", score: 0 },
      ],
      tiebreakColumns: [],
    } as never);

    const payload = await loadScoresBefore("t1", 4, "SWISS");
    expect(mockCalc).toHaveBeenCalledWith("t1", 3);
    expect(mockTeamCalc).not.toHaveBeenCalled();
    expect(payload).toEqual({ scoresBefore: { p1: 2.5, p2: 0 } });
  });

  it("individual round 1: empty map, no standings computation", async () => {
    const payload = await loadScoresBefore("t1", 1, "ROUND_ROBIN");
    expect(payload).toEqual({ scoresBefore: {} });
    expect(mockCalc).not.toHaveBeenCalled();
  });

  it("team: match points after round N-1, keyed by team id", async () => {
    mockTeamCalc.mockResolvedValue({
      rows: [
        { teamId: "tA", matchPoints: 4, gamePoints: 9.5 },
        { teamId: "tB", matchPoints: 1, gamePoints: 6 },
      ],
      tiebreakColumns: [],
    } as never);

    const payload = await loadScoresBefore("t1", 3, "SWISS_TEAM");
    expect(mockTeamCalc).toHaveBeenCalledWith("t1", 2, undefined, { penalties: false });
    expect(mockCalc).not.toHaveBeenCalled();
    expect(payload).toEqual({ teamScoresBefore: { tA: 4, tB: 1 } });
  });

  it("team round 1: empty map, no standings computation", async () => {
    const payload = await loadScoresBefore("t1", 1, "RR_TEAM");
    expect(payload).toEqual({ teamScoresBefore: {} });
    expect(mockTeamCalc).not.toHaveBeenCalled();
  });

  it("brackets: no payload and no standings computation at all", async () => {
    for (const system of ["KNOCKOUT", "KNOCKOUT_TEAM", "PLACEMENT_BRACKET"] as const) {
      expect(await loadScoresBefore("t1", 3, system)).toEqual({});
    }
    expect(mockCalc).not.toHaveBeenCalled();
    expect(mockTeamCalc).not.toHaveBeenCalled();
  });
});
