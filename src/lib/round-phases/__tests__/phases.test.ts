import { fairShares } from "@/lib/match-format/fair-weights";
import { tableEngineInput } from "@/lib/encounter/pairing-input";
import { phaseIndexOf, phaseOfRound, phaseRanges, readRoundPhases, roundPhaseIssues, roundPhasesOf, type RoundPhases } from "../phases";

const phases: RoundPhases = {
  sections: [
    { format: "RAPID", timeControl: "15+10", rounds: 2, weight: 2 },
    { format: "BLITZ", timeControl: "3+2", rounds: 2, weight: 1 },
  ],
  restart: false,
};

describe("automatically fair", () => {
  it("1 rapid and 2 blitz games: ×2 and ×1", () => {
    expect(fairShares([{ format: "RAPID", count: 1 }, { format: "BLITZ", count: 2 }])).toEqual([
      { format: "RAPID", count: 1, weight: 2 },
      { format: "BLITZ", count: 2, weight: 1 },
    ]);
  });
  it("5 and 5 rounds: ×1 and ×1", () => {
    expect(fairShares([{ format: "RAPID", count: 5 }, { format: "BLITZ", count: 5 }]).map((s) => s.weight)).toEqual([1, 1]);
  });
  it("sections of one format count together; three decimals", () => {
    expect(fairShares([{ format: "RAPID", count: 1 }, { format: "BLITZ", count: 4 }, { format: "RAPID", count: 2 }])).toEqual([
      { format: "RAPID", count: 3, weight: 1.333 },
      { format: "BLITZ", count: 4, weight: 1 },
    ]);
  });
});

describe("the section of a round", () => {
  it("rounds beyond the last section belong to it", () => {
    expect([1, 2, 3, 4, 5].map((n) => phaseIndexOf(phases, n))).toEqual([0, 0, 1, 1, 1]);
    expect(phaseRanges(phases, 6).map((p) => [p.from, p.to])).toEqual([[1, 2], [3, 6]]);
  });
  it("none for a bracket round, a team type or a tournament without sections", () => {
    const t = { type: "SWISS", roundPhases: JSON.stringify(phases) };
    expect(phaseOfRound(t, { roundNumber: 3 })?.format).toBe("BLITZ");
    expect(phaseOfRound(t, { roundNumber: 3, koRoundIndex: 0 })).toBeNull();
    expect(roundPhasesOf({ ...t, type: "SWISS_TEAM" })).toBeNull();
    expect(roundPhasesOf({ type: "SWISS" })).toBeNull();
    expect(readRoundPhases("no json")).toBeNull();
  });
});

describe("what the engine pairs by", () => {
  const rounds = [1, 2].map((roundNumber) => ({
    roundNumber,
    pairings: [{ whitePlayerId: "a", blackPlayerId: "b", result: roundNumber === 1 ? ("WHITE_WIN" as const) : ("DRAW" as const) }],
  }));
  const input = (restart: boolean) => tableEngineInput({ type: "SWISS", roundPhases: { ...phases, restart } }, rounds, 3)!;

  it("the weighted overall points", () => {
    expect(Object.fromEntries(input(false).scores)).toEqual({ a: 3, b: 1 });
  });
  it("or each section from zero", () => {
    expect(Object.fromEntries(input(true).scores)).toEqual({});
    expect(Object.fromEntries(input(true).scoreHistory[1])).toEqual({ a: 2, b: 0 });
  });
});

it("says what the sections cannot be combined with", () => {
  const settings = { type: "SWISS", rounds: 4, roundPhases: phases };
  expect(roundPhaseIssues(settings)).toEqual([]);
  expect(roundPhaseIssues({ ...settings, rounds: 3, encounterGames: 2, fideMode: "ACTIVE", accelerationType: "BAKU", onlinePlay: true })).toEqual([
    "rounds", "encounter", "fideMode", "acceleration", "onlinePlay",
  ]);
  // The round robin counts its own rounds; another type does not use them.
  expect(roundPhaseIssues({ ...settings, type: "ROUND_ROBIN", rounds: 3 })).toEqual([]);
  expect(roundPhaseIssues({ ...settings, type: "KNOCKOUT", onlinePlay: true })).toEqual([]);
});
