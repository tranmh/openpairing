import { describe, it, expect } from "vitest";
import { suggestRounds, suggestSwissRounds, roundsAreManual } from "../round-suggestion";
import { suggestPipeline } from "../pipeline-suggestion";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";

/**
 * The create-tournament wizard as the arbiter fills it in: the suggested
 * round count and the multi-stage pipelines. Values worked by hand from the
 * module's table (round-suggestion.ts) and heuristics (pipeline-suggestion.ts).
 */

describe("round count per tournament type", () => {
  it.each([
    ["SWISS", true],
    ["SWISS_TEAM", true],
    ["WAM", false],
    ["ROUND_ROBIN", false],
    ["RR_TEAM", false],
    ["KNOCKOUT", false],
    ["KNOCKOUT_TEAM", false],
  ])("%s: arbiter sets rounds = %s", (type, manual) => {
    expect(roundsAreManual(type)).toBe(manual);
    expect(suggestRounds(type, 30) === null).toBe(!manual);
  });

  it("every type is classified", () => {
    expect(TOURNAMENT_TYPES.filter((t) => roundsAreManual(t))).toHaveLength(2);
  });

  it.each([
    [2, 3],
    [3, 3],
    [5, 5],
    [9, 6],
    [17, 7],
    [33, 9],
    [65, 11],
    [129, 13],
    [500, 13],
  ])("%i players → %i Swiss rounds", (n, rounds) => {
    expect(suggestSwissRounds(n)).toBe(rounds);
  });

  it("a Swiss suggestion is never more rounds than a round robin of the same field needs", () => {
    for (let n = 4; n <= 14; n++) expect(suggestSwissRounds(n)).toBeLessThanOrEqual(n - 1 + (n % 2));
  });

  it("the suggestion never decreases as the field grows", () => {
    let prev = 0;
    for (let n = 2; n <= 600; n++) {
      const r = suggestSwissRounds(n);
      expect(r).toBeGreaterThanOrEqual(prev);
      prev = r;
    }
  });

  it("1 or 0 expected players → the schema default 7", () => {
    expect(suggestSwissRounds(1)).toBe(7);
    expect(suggestSwissRounds(0)).toBe(7);
  });
});

describe("pipeline suggestions (unbounded)", () => {
  it("4 registrations: no pipeline (a top-4 cut would advance everyone, groups too small)", () => {
    expect(suggestPipeline(4)).toEqual([]);
  });

  it("5 registrations: Swiss 3 rounds → Top 4 knockout (2 rounds), and the placement twin", () => {
    const s = suggestPipeline(5);
    expect(s.map((x) => x.preset)).toEqual(["SWISS_TO_KO", "SWISS_TO_PLACEMENT"]);
    expect(s[0].stages).toEqual([
      { system: "SWISS", rounds: 3, advanceCount: 4 },
      { system: "KNOCKOUT", rounds: 2 },
    ]);
    expect(s[0].totalRounds).toBe(5);
  });

  it("16 registrations: Swiss 4 → Top 8 (7 rounds), or 4 groups of 4 → Top 8 (6 rounds)", () => {
    const s = suggestPipeline(16);
    const ko = s.find((x) => x.preset === "SWISS_TO_KO")!;
    const groups = s.find((x) => x.preset === "GROUPS_TO_KO")!;
    expect(ko.stages.map((x) => x.rounds)).toEqual([4, 3]);
    expect(groups.stages[0]).toEqual({ system: "ROUND_ROBIN", rounds: 3, groupCount: 4, advancePerGroup: 2, advanceCount: 8 });
    expect(groups.totalRounds).toBe(6);
  });

  it("32 registrations: Swiss 5 → Top 16; 4 groups of 8 (7 RR rounds) → Top 8", () => {
    const s = suggestPipeline(32);
    expect(s.find((x) => x.preset === "SWISS_TO_KO")!.stages).toEqual([
      { system: "SWISS", rounds: 5, advanceCount: 16 },
      { system: "KNOCKOUT", rounds: 4 },
    ]);
    expect(s.find((x) => x.preset === "GROUPS_TO_KO")!.totalRounds).toBe(10);
  });

  it("500 registrations (the maximum): Swiss 9 rounds → Top 16, no groups", () => {
    const s = suggestPipeline(500);
    expect(s.map((x) => x.preset)).toEqual(["SWISS_TO_KO", "SWISS_TO_PLACEMENT"]);
    expect(s[0].stages[0].rounds).toBe(9);
    expect(s[0].stages[0].advanceCount).toBe(16);
  });

  it("an odd prime field (17) gets no groups suggestion (uneven groups are never suggested)", () => {
    expect(suggestPipeline(17).some((x) => x.preset === "GROUPS_TO_KO")).toBe(false);
  });

  it("a field of 64 splits into neither 4 nor 2 groups of 4–8: no groups", () => {
    expect(suggestPipeline(64).some((x) => x.preset === "GROUPS_TO_KO")).toBe(false);
  });

  it("invariants for every field 4..500: never advances the whole field, KO rounds = log2(advance), rationale has the field size", () => {
    for (let n = 4; n <= 500; n++) {
      for (const s of suggestPipeline(n)) {
        const [first, last] = s.stages;
        expect(first.advanceCount!).toBeLessThan(n);
        expect(2 ** last.rounds).toBe(first.advanceCount);
        expect(s.totalRounds).toBe(first.rounds + last.rounds);
        expect(s.rationaleParams.participants).toBe(n);
        if (s.preset === "GROUPS_TO_KO") expect(first.groupCount! * first.advancePerGroup!).toBe(first.advanceCount);
      }
    }
  });
});

describe("pipeline suggestions with a round budget", () => {
  it("10 players, 3 rounds: only Swiss 2 → final (koSize 2)", () => {
    const s = suggestPipeline(10, { totalRounds: 3 });
    expect(s.map((x) => [x.preset, x.stages[0].rounds, x.stages[0].advanceCount])).toEqual([
      ["SWISS_TO_KO", 2, 2],
      ["SWISS_TO_PLACEMENT", 2, 2],
    ]);
  });

  it("10 players, 2 rounds: nothing fits (a qualifier needs 2 rounds plus a final)", () => {
    expect(suggestPipeline(10, { totalRounds: 2 })).toEqual([]);
  });

  it("every budgeted suggestion stays within the budget (fields 4..120, budgets 3..12)", () => {
    for (let n = 4; n <= 120; n += 3) {
      for (let budget = 3; budget <= 12; budget++) {
        for (const s of suggestPipeline(n, { totalRounds: budget })) {
          expect(s.totalRounds).toBeLessThanOrEqual(budget);
          if (s.preset !== "GROUPS_TO_KO") expect(s.totalRounds).toBe(budget);
          expect(s.rationaleKey.endsWith(".withBudget")).toBe(true);
        }
      }
    }
  });

  it("27 players, budget 6: every stage has a whole number of rounds", () => {
    const s = suggestPipeline(27, { totalRounds: 6 });
    expect(s.length).toBeGreaterThan(0);
    for (const x of s) for (const st of x.stages) expect(Number.isInteger(st.rounds)).toBe(true);
  });

  it("team events use the Teams key with the same maths", () => {
    const ind = suggestPipeline(16, { totalRounds: 7 });
    const team = suggestPipeline(16, { totalRounds: 7, teams: true });
    expect(team.map((x) => x.stages)).toEqual(ind.map((x) => x.stages));
    expect(team[0].rationaleKey).toBe("suggestion.swissToKoTeams.withBudget");
  });

  it("NaN registrations: no suggestion", () => {
    expect(suggestPipeline(Number.NaN)).toEqual([]);
  });
});
