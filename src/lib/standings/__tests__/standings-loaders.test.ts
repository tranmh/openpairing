import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/tiebreak/calculator", () => ({
  calculateStandings: vi.fn(async () => ({ kind: "individual" })),
}));
vi.mock("@/lib/tiebreak/team-calculator", () => ({
  calculateTeamStandings: vi.fn(async () => ({ kind: "team" })),
}));
vi.mock("@/lib/wam/wam-calculator", () => ({
  calculateWamStandings: vi.fn(async () => ({ kind: "wam" })),
}));
vi.mock("@/lib/knockout/ko-calculator", () => ({
  calculateKoStandings: vi.fn(async () => ({ kind: "ko" })),
  calculateTeamKoStandings: vi.fn(async () => ({ kind: "ko-team" })),
}));

import { calculateStandings } from "@/lib/tiebreak/calculator";
import { calculateTeamStandings } from "@/lib/tiebreak/team-calculator";
import { calculateWamStandings } from "@/lib/wam/wam-calculator";
import { calculateKoStandings, calculateTeamKoStandings } from "@/lib/knockout/ko-calculator";
import { TOURNAMENT_TYPES, isTeamTournament } from "@/lib/tournament-types";
import { loadClassicStandings } from "../classic-standings";
import { loadScoreStandings } from "../score-standings";

const calculators = {
  calculateStandings: vi.mocked(calculateStandings),
  calculateTeamStandings: vi.mocked(calculateTeamStandings),
  calculateWamStandings: vi.mocked(calculateWamStandings),
  calculateKoStandings: vi.mocked(calculateKoStandings),
  calculateTeamKoStandings: vi.mocked(calculateTeamKoStandings),
};

/** Every calculator call as `[name, ...args]`, preserving the argument count. */
function callLog(): unknown[][] {
  return Object.entries(calculators).flatMap(([name, fn]) =>
    fn.mock.calls.map((args) => [name, ...args]),
  );
}

const SCOPE = { stageId: "s1", entrantIds: ["p1", "p2"] };

beforeEach(() => {
  for (const fn of Object.values(calculators)) fn.mockClear();
});

describe("loadClassicStandings", () => {
  const expected: Record<
    (typeof TOURNAMENT_TYPES)[number],
    { category: string; calculator: keyof typeof calculators; takesRound: boolean }
  > = {
    SWISS: { category: "individual", calculator: "calculateStandings", takesRound: true },
    ROUND_ROBIN: { category: "individual", calculator: "calculateStandings", takesRound: true },
    WAM: { category: "wam", calculator: "calculateWamStandings", takesRound: false },
    KNOCKOUT: { category: "ko", calculator: "calculateKoStandings", takesRound: false },
    SWISS_TEAM: { category: "team", calculator: "calculateTeamStandings", takesRound: true },
    RR_TEAM: { category: "team", calculator: "calculateTeamStandings", takesRound: true },
    KNOCKOUT_TEAM: {
      category: "ko-team",
      calculator: "calculateTeamKoStandings",
      takesRound: false,
    },
  };

  it.each(TOURNAMENT_TYPES)("%s with a round", async (type) => {
    const { category, calculator, takesRound } = expected[type];
    const result = await loadClassicStandings("t1", type, { round: 3 });
    expect(result.category).toBe(category);
    expect(result.standings).toEqual({ kind: category });
    // Decision D8: the WAM groups get the round too, as `{ upToRound }`.
    const call = type === "WAM" ? [calculator, "t1", { upToRound: 3 }] : takesRound ? [calculator, "t1", 3] : [calculator, "t1"];
    expect(callLog()).toEqual([call]);
  });

  it.each(TOURNAMENT_TYPES)("%s without a round passes (id, undefined) to score calculators", async (type) => {
    const { calculator, takesRound } = expected[type];
    await loadClassicStandings("t1", type);
    const log = callLog();
    expect(log).toEqual([takesRound ? [calculator, "t1", undefined] : [calculator, "t1"]]);
    // Arity is part of the contract: the score calculators always get two args.
    expect(log[0]).toHaveLength(takesRound ? 3 : 2);
  });
});

describe("loadScoreStandings", () => {
  it.each(TOURNAMENT_TYPES)(
    "%s: always the score calculator for its entrant kind, with the caller's arity",
    async (type) => {
      const isTeam = isTeamTournament(type);
      const name = isTeam ? "calculateTeamStandings" : "calculateStandings";

      await loadScoreStandings("t1", isTeam);
      await loadScoreStandings("t1", isTeam, 4);
      await loadScoreStandings("t1", isTeam, undefined);
      await loadScoreStandings("t1", isTeam, 4, undefined);
      await loadScoreStandings("t1", isTeam, 4, SCOPE);

      const log = callLog();
      expect(log).toEqual([
        [name, "t1"],
        [name, "t1", 4],
        [name, "t1", undefined],
        [name, "t1", 4],
        [name, "t1", 4, SCOPE],
      ]);
      expect(log.map((call) => call.length - 1)).toEqual([1, 2, 2, 2, 3]);
      expect(calculators.calculateWamStandings).not.toHaveBeenCalled();
      expect(calculators.calculateKoStandings).not.toHaveBeenCalled();
      expect(calculators.calculateTeamKoStandings).not.toHaveBeenCalled();
    },
  );

  it("returns the calculator's result unchanged", async () => {
    await expect(loadScoreStandings("t1", true, 2)).resolves.toEqual({ kind: "team" });
    await expect(loadScoreStandings("t1", false, 2)).resolves.toEqual({ kind: "individual" });
  });

  it("passes an undefined round alongside a scope", async () => {
    await loadScoreStandings("t1", false, undefined, SCOPE);
    expect(callLog()).toEqual([["calculateStandings", "t1", undefined, SCOPE]]);
  });
});
