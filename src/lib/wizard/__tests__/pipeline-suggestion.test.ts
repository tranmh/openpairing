import { describe, it, expect } from "vitest";
import { suggestPipeline } from "../pipeline-suggestion";
import type { PipelineSuggestion } from "../pipeline-suggestion";

/** Every stage's advance/advancePerGroup count must leave a smaller field. */
function expectNeverAdvancesEveryone(
  registrationCount: number,
  suggestion: PipelineSuggestion,
) {
  for (const stage of suggestion.stages) {
    if (stage.advanceCount !== undefined) {
      expect(stage.advanceCount).toBeLessThan(registrationCount);
    }
    if (stage.advancePerGroup !== undefined && stage.groupCount !== undefined) {
      expect(stage.advancePerGroup * stage.groupCount).toBeLessThan(
        registrationCount,
      );
    }
  }
}

function swissToKos(results: PipelineSuggestion[]) {
  return results.filter((r) => r.preset === "SWISS_TO_KO");
}

describe("suggestPipeline", () => {
  it("returns [] below the minimum viable field (< 4)", () => {
    expect(suggestPipeline(0)).toEqual([]);
    expect(suggestPipeline(1)).toEqual([]);
    expect(suggestPipeline(3)).toEqual([]);
    expect(suggestPipeline(Number.NaN)).toEqual([]);
    expect(suggestPipeline(-5)).toEqual([]);
  });

  it("returns [] when the field can't beat its own KO cut (n === koSize)", () => {
    // koSizeFor(4) clamps to 4, which is not < registrationCount (4).
    expect(suggestPipeline(4)).toEqual([]);
  });

  describe("no budget (unbounded) — heuristic split, unchanged by the budget feature", () => {
    describe("27 registrations (the canonical example from the plan doc)", () => {
      const results = suggestPipeline(27);

      it("ranks SWISS_TO_KO first", () => {
        expect(results[0]?.preset).toBe("SWISS_TO_KO");
      });

      it("suggests a 5-round Swiss qualifier cutting to Top 8", () => {
        const swissToKo = results.find((r) => r.preset === "SWISS_TO_KO")!;
        expect(swissToKo.stages).toEqual([
          { system: "SWISS", rounds: 5, advanceCount: 8 },
          { system: "KNOCKOUT", rounds: 3 },
        ]);
        expect(swissToKo.totalRounds).toBe(8);
        expect(swissToKo.rationaleKey).toBe("suggestion.swissToKo");
        expect(swissToKo.rationaleParams).toEqual({
          participants: 27,
          totalRounds: 8,
          swissRounds: 5,
          koSize: 8,
          koRounds: 3,
        });
      });

      it("also offers a SWISS_TO_PLACEMENT variant with the same qualifier", () => {
        const placement = results.find(
          (r) => r.preset === "SWISS_TO_PLACEMENT",
        )!;
        expect(placement.stages).toEqual([
          { system: "SWISS", rounds: 5, advanceCount: 8 },
          { system: "PLACEMENT_BRACKET", rounds: 3 },
        ]);
        expect(placement.totalRounds).toBe(8);
        expect(placement.rationaleKey).toBe("suggestion.swissToPlacement");
      });

      it("omits GROUPS_TO_KO because 27 splits cleanly into neither 2 nor 4 groups", () => {
        expect(results.some((r) => r.preset === "GROUPS_TO_KO")).toBe(false);
        expect(results).toHaveLength(2);
      });
    });

    describe("10 registrations", () => {
      const results = suggestPipeline(10);

      it("suggests a 4-round Swiss qualifier (ceil(log2(10))) cutting to Top 4", () => {
        const swissToKo = results.find((r) => r.preset === "SWISS_TO_KO")!;
        expect(swissToKo.stages[0]).toEqual({
          system: "SWISS",
          rounds: 4,
          advanceCount: 4,
        });
        expect(swissToKo.stages[1]).toEqual({ system: "KNOCKOUT", rounds: 2 });
        expect(swissToKo.totalRounds).toBe(6);
      });

      it("includes GROUPS_TO_KO as 2 groups of 5 (10 doesn't divide by 4)", () => {
        const groups = results.find((r) => r.preset === "GROUPS_TO_KO");
        expect(groups).toBeDefined();
        expect(groups!.stages[0]).toEqual({
          system: "ROUND_ROBIN",
          rounds: 4,
          groupCount: 2,
          advancePerGroup: 2,
          advanceCount: 4,
        });
        expect(groups!.stages[1]).toEqual({ system: "KNOCKOUT", rounds: 2 });
        expect(groups!.totalRounds).toBe(6);
      });
    });

    describe("16 registrations", () => {
      const results = suggestPipeline(16);

      it("includes a GROUPS_TO_KO variant (4 groups of 4)", () => {
        const groups = results.find((r) => r.preset === "GROUPS_TO_KO");
        expect(groups).toBeDefined();
        expect(groups!.stages[0]).toEqual({
          system: "ROUND_ROBIN",
          rounds: 3,
          groupCount: 4,
          advancePerGroup: 2,
          advanceCount: 8,
        });
        expect(groups!.stages[1]).toEqual({ system: "KNOCKOUT", rounds: 3 });
        expect(groups!.totalRounds).toBe(6);
      });

      it("orders SWISS_TO_KO, GROUPS_TO_KO, SWISS_TO_PLACEMENT", () => {
        expect(results.map((r) => r.preset)).toEqual([
          "SWISS_TO_KO",
          "GROUPS_TO_KO",
          "SWISS_TO_PLACEMENT",
        ]);
      });
    });

    it("8 registrations: koSize must stay < 8, so it cuts to Top 4", () => {
      const results = suggestPipeline(8);
      const swissToKo = results.find((r) => r.preset === "SWISS_TO_KO")!;
      expect(swissToKo.rationaleParams.koSize).toBe(4);
      for (const r of results) expectNeverAdvancesEveryone(8, r);
    });

    it("100 registrations: koSize clamps to the 16 ceiling (unbounded mode never picks 2)", () => {
      const results = suggestPipeline(100);
      const swissToKo = results.find((r) => r.preset === "SWISS_TO_KO")!;
      expect(swissToKo.rationaleParams.koSize).toBe(16);
    });
  });

  describe("budgeted (opts.totalRounds) — the budget drives the split", () => {
    describe("27 registrations, totalRounds=6 (canonical example)", () => {
      const results = suggestPipeline(27, { totalRounds: 6 });
      const splits = swissToKos(results);

      it("ranks Swiss4+KO4 first", () => {
        expect(splits[0].stages).toEqual([
          { system: "SWISS", rounds: 4, advanceCount: 4 },
          { system: "KNOCKOUT", rounds: 2 },
        ]);
        expect(splits[0].totalRounds).toBe(6);
        expect(splits[0].rationaleParams).toMatchObject({
          swissRounds: 4,
          koSize: 4,
          koRounds: 2,
        });
      });

      it("offers Swiss3+KO8 as the close second choice", () => {
        expect(splits[1].rationaleParams).toMatchObject({
          swissRounds: 3,
          koSize: 8,
          koRounds: 3,
        });
      });

      it("every returned split spends the entire budget", () => {
        for (const r of splits) expect(r.totalRounds).toBe(6);
      });

      it("uses the .withBudget rationale key variant", () => {
        expect(splits[0].rationaleKey).toBe("suggestion.swissToKo.withBudget");
      });

      it("rationaleParams carries participants, totalRounds, swissRounds, koSize, koRounds", () => {
        expect(Object.keys(splits[0].rationaleParams).sort()).toEqual(
          ["koRounds", "koSize", "participants", "swissRounds", "totalRounds"].sort(),
        );
      });
    });

    it("27 registrations, totalRounds=7: Swiss4+KO8 ranks at/above Swiss5+KO4", () => {
      const splits = swissToKos(suggestPipeline(27, { totalRounds: 7 }));
      const swiss4Ko8 = splits.findIndex(
        (r) => r.rationaleParams.swissRounds === 4 && r.rationaleParams.koSize === 8,
      );
      const swiss5Ko4 = splits.findIndex(
        (r) => r.rationaleParams.swissRounds === 5 && r.rationaleParams.koSize === 4,
      );
      expect(swiss4Ko8).toBeGreaterThanOrEqual(0);
      expect(swiss5Ko4).toBeGreaterThanOrEqual(0);
      expect(swiss4Ko8).toBeLessThanOrEqual(swiss5Ko4);
      // The canonical case actually outranks it outright.
      expect(swiss4Ko8).toBe(0);
    });

    it("10 registrations, totalRounds=4: deterministic, and includes the koSize=2 option", () => {
      const splits = swissToKos(suggestPipeline(10, { totalRounds: 4 }));
      expect(splits.length).toBeGreaterThan(0);
      // Deterministic top pick: Swiss2+KO4.
      expect(splits[0].rationaleParams).toMatchObject({
        swissRounds: 2,
        koSize: 4,
        koRounds: 2,
      });
      // koSize=2 (a straight Swiss-then-final) is present as an option.
      expect(
        splits.some(
          (r) => r.rationaleParams.koSize === 2 && r.rationaleParams.swissRounds === 3,
        ),
      ).toBe(true);
      for (const r of splits) expect(r.totalRounds).toBeLessThanOrEqual(4);
    });

    it("27 registrations, totalRounds=3: few suggestions, never a nonsense one", () => {
      const results = suggestPipeline(27, { totalRounds: 3 });
      expect(results.length).toBeGreaterThan(0);
      expect(results.length).toBeLessThanOrEqual(2); // SWISS_TO_KO + SWISS_TO_PLACEMENT, 1 split each
      for (const r of results) {
        expect(r.totalRounds).toBeLessThanOrEqual(3);
        expectNeverAdvancesEveryone(27, r);
        // No split goes below the meaningful-qualifier floor.
        expect(r.rationaleParams.swissRounds as number).toBeGreaterThanOrEqual(2);
      }
    });

    it("returns [] when the budget can't fit any valid split", () => {
      expect(suggestPipeline(27, { totalRounds: 1 })).toEqual([]);
    });

    it("invalid totalRounds (<=0, non-finite) falls back to unbounded behavior", () => {
      expect(suggestPipeline(27, { totalRounds: 0 })).toEqual(suggestPipeline(27));
      expect(suggestPipeline(27, { totalRounds: -3 })).toEqual(suggestPipeline(27));
      expect(suggestPipeline(27, { totalRounds: Number.NaN })).toEqual(
        suggestPipeline(27),
      );
    });

    it("caps every family at 3 entries", () => {
      const splits = swissToKos(suggestPipeline(100, { totalRounds: 20 }));
      expect(splits.length).toBeLessThanOrEqual(3);
    });

    it("groups variant under budget: excluded once it can't fit, included once it can", () => {
      // 10 registrations' only groups split (2x5) needs 6 rounds total.
      const tooTight = suggestPipeline(10, { totalRounds: 4 });
      expect(tooTight.some((r) => r.preset === "GROUPS_TO_KO")).toBe(false);

      const roomy = suggestPipeline(10, { totalRounds: 6 });
      expect(roomy.some((r) => r.preset === "GROUPS_TO_KO")).toBe(true);
    });
  });

  describe("teams option", () => {
    it("suffixes the rationale key so i18n can render team-specific copy (unbounded)", () => {
      const [individual] = suggestPipeline(27);
      const [team] = suggestPipeline(27, { teams: true });
      expect(individual.rationaleKey).toBe("suggestion.swissToKo");
      expect(team.rationaleKey).toBe("suggestion.swissToKoTeams");
      // The underlying math is identical — only the copy changes.
      expect(team.stages).toEqual(individual.stages);
      expect(team.totalRounds).toBe(individual.totalRounds);
    });

    it("combines the teams and budget rationale-key suffixes", () => {
      const [team] = swissToKos(suggestPipeline(27, { totalRounds: 6, teams: true }));
      expect(team.rationaleKey).toBe("suggestion.swissToKoTeams.withBudget");
    });
  });

  it.each([5, 6, 7, 8, 10, 16, 27, 32, 50, 100, 200])(
    "never advances the whole field for n=%i (unbounded)",
    (n) => {
      for (const r of suggestPipeline(n)) {
        expect(r.totalRounds).toBeGreaterThan(0);
        expectNeverAdvancesEveryone(n, r);
      }
    },
  );

  it.each([5, 6, 7, 8, 10, 16, 27, 32, 50, 100, 200])(
    "computes totalRounds as the sum of its own stage rounds for n=%i (unbounded)",
    (n) => {
      for (const r of suggestPipeline(n)) {
        const sum = r.stages.reduce((acc, s) => acc + s.rounds, 0);
        expect(r.totalRounds).toBe(sum);
      }
    },
  );

  it.each([
    [27, 3],
    [27, 6],
    [27, 7],
    [27, 8],
    [10, 4],
    [10, 6],
    [16, 6],
    [100, 20],
  ])(
    "budgeted mode: n=%i, totalRounds=%i never exceeds the budget or advances everyone",
    (n, totalRounds) => {
      for (const r of suggestPipeline(n, { totalRounds })) {
        expect(r.totalRounds).toBeLessThanOrEqual(totalRounds);
        expectNeverAdvancesEveryone(n, r);
      }
    },
  );

  it("KO stage rounds equal log2(koSize) for SWISS_TO_KO and SWISS_TO_PLACEMENT (unbounded)", () => {
    for (const n of [5, 8, 10, 16, 27, 32, 100]) {
      for (const r of suggestPipeline(n)) {
        if (r.preset === "SWISS_TO_KO" || r.preset === "SWISS_TO_PLACEMENT") {
          const koSize = r.rationaleParams.koSize as number;
          const finalStage = r.stages[1];
          expect(finalStage.rounds).toBe(Math.log2(koSize));
        }
      }
    }
  });

  it("every suggestion's advanceCount is strictly less than registrationCount (unbounded)", () => {
    for (let n = 4; n <= 120; n++) {
      for (const r of suggestPipeline(n)) {
        expectNeverAdvancesEveryone(n, r);
      }
    }
  });
});
