import { describe, expect, it } from "vitest";
import { divisionEditorSchema } from "@/lib/validations/league";
import { ligenplanRows, parentChoices, planMovements, relegationTargetRequests, refusalParams } from "../season-logic";
import type { SeasonDivision } from "../season-logic";
import type { RolloverPlan } from "@/lib/league/rollover";

const d = (id: string, level: number | null, parent: string | null): SeasonDivision => ({
  id,
  name: id.toUpperCase(),
  type: "RR_TEAM",
  status: "SETUP",
  leagueLevel: level,
  promotionSlots: 1,
  relegationSlots: 2,
  parentDivisionId: parent,
  teamCount: 8,
});

describe("season-logic", () => {
  const season = [d("ll", 2, "ol"), d("ol", 1, null), d("kk", null, null), d("bk", 3, "ll")];

  it("groups the Ligenplan by level, top first, with each division's parent name", () => {
    const rows = ligenplanRows(season);
    expect(rows.map((r) => [r.level, r.divisions.map((x) => [x.id, x.parentName])])).toEqual([
      [1, [["ol", null]]],
      [2, [["ll", "OL"]]],
      [3, [["bk", "LL"]]],
      [null, [["kk", null]]],
    ]);
  });

  it("offers as the division above neither itself nor one below it", () => {
    expect(parentChoices(season, "ol").map((x) => x.id).sort()).toEqual(["kk"]);
    expect(parentChoices(season, "bk").map((x) => x.id).sort()).toEqual(["kk", "ll", "ol"]);
  });

  it("the division editor's schema: blank = none, whole numbers within the settings form's bounds", () => {
    const parse = (
      v: Partial<Record<"leagueLevel" | "promotionSlots" | "relegationSlots" | "parentDivisionId" | "playoffDivisionId", string>>,
    ) =>
      divisionEditorSchema.safeParse({ leagueLevel: "", promotionSlots: "", relegationSlots: "", parentDivisionId: "", playoffDivisionId: "", ...v });
    expect(parse({}).data).toEqual({ leagueLevel: null, promotionSlots: null, relegationSlots: null, parentDivisionId: null, playoffDivisionId: null });
    expect(parse({ playoffDivisionId: "rel" }).data).toMatchObject({ playoffDivisionId: "rel" });
    expect(parse({ leagueLevel: " 2 ", promotionSlots: "1", parentDivisionId: "ol" }).data).toMatchObject({ leagueLevel: 2, promotionSlots: 1, parentDivisionId: "ol" });
    for (const bad of [{ promotionSlots: "-1" }, { promotionSlots: "1.5" }, { leagueLevel: "0" }, { leagueLevel: "21" }, { relegationSlots: "51" }, { relegationSlots: "x" }]) {
      expect(parse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("summarizes the plan per division and finds the relegation-target refusals", () => {
    const team = (id: string, movement: RolloverPlan["divisions"][number]["teams"][number]["movement"]) => ({
      id,
      name: id,
      shortName: null,
      leagueClubId: null,
      clubTeamNumber: null,
      fromDivisionId: "x",
      movement,
      toDivisionId: "ol",
      rank: 1,
    });
    const plan: RolloverPlan = {
      divisions: [
        { sourceId: "ol", name: "OL", type: "RR_TEAM", leagueLevel: 1, parentSourceId: null, teams: [team("a", "STAYS"), team("b", "STAYS"), team("c", "PROMOTED")], sizeBefore: 3, sizeAfter: 3, relegationNominal: 0, relegationCount: 0, externalIn: 0, withdrawnIn: 0 },
      ],
      leaving: [],
      refusals: [
        { code: "DIVISION_NOT_FINISHED", params: { division: "OL" } },
        { code: "RELEGATION_TARGET_NEEDED", params: { division: "OL", team: "z", choices: "A, B" }, teamId: "z", choices: [] },
      ],
      substitutions: [],
      notices: [],
      extraRelegations: [],
      playoffDivisions: [],
      reprieves: [],
    };
    expect(planMovements(plan)).toEqual([
      { sourceId: "ol", name: "OL", sizeBefore: 3, sizeAfter: 3, arriving: [plan.divisions[0].teams[2]], staying: 2 },
    ]);
    expect(relegationTargetRequests(plan.refusals).map((r) => r.code)).toEqual(["RELEGATION_TARGET_NEEDED"]);
    expect(refusalParams(plan.refusals[1])).toEqual({ division: "OL", team: "z", choices: "A, B" });
  });
});

describe("season-logic: the rollover review (league WTO port, phase 6)", async () => {
  const { planSeasonRollover } = await import("@/lib/league/rollover");
  const logic = await import("../season-logic");
  const division = (id: string, level: number, parent: string | null, teams: string[], up: number, down: number, extra: object = {}) => ({
    id,
    name: id.toUpperCase(),
    type: "RR_TEAM",
    status: "COMPLETED",
    leagueLevel: level,
    promotionSlots: up,
    relegationSlots: down,
    parentDivisionId: parent,
    teams: teams.map((t) => ({ id: t, name: t, shortName: null, leagueClubId: null, clubTeamNumber: null })),
    standings: teams.map((t, i) => ({ teamId: t, rank: i + 1 })),
    ...extra,
  });
  const season = { id: "s", kind: "LEAGUE_SEASON", hasNextSeason: false };
  const divisions = [division("ol", 1, null, ["a1", "a2", "a3"], 0, 1, { targetSize: 3 }), division("ll", 2, "ol", ["b1", "b2", "b3"], 1, 0)];

  it("placementRows: sizes against the target, each team with its proposal and current division", () => {
    const plan = planSeasonRollover({ season, divisions, placements: [{ teamId: "b2", divisionId: "ol" }] });
    const rows = logic.placementRows(plan);
    expect(rows.divisions[0]).toMatchObject({ sourceId: "ol", sizeAfter: 4, targetSize: 3, sizeState: "over", relegationCount: 1 });
    expect(rows.divisions[0].teams.find((t) => t.id === "b2")).toMatchObject({ proposed: "ll", current: "ol", movement: "PLACED" });
    expect(rows.divisions[1].teams.find((t) => t.id === "a3")).toMatchObject({ proposed: "ll", current: "ll" });
  });

  it("withPlacement: picking the proposal again removes the override; OUT = does not enter", () => {
    const team = { id: "b2", proposed: "ll" };
    expect(logic.withPlacement([], team, "ol")).toEqual([{ teamId: "b2", divisionId: "ol" }]);
    expect(logic.withPlacement([{ teamId: "b2", divisionId: "ol" }], team, "ll")).toEqual([]);
    expect(logic.withPlacement([], team, logic.PLACEMENT_OUT)).toEqual([{ teamId: "b2", divisionId: null }]);
  });

  it("tie decisions: the refusal with its tied teams; a pick appends the team to the division's order", () => {
    const tied = [divisions[0], { ...divisions[1], standings: [{ teamId: "b1", rank: 1 }, { teamId: "b2", rank: 1 }, { teamId: "b3", rank: 3 }] }];
    const plan = planSeasonRollover({ season, divisions: tied });
    expect(logic.tieDecisionRequests(plan.refusals).map((r) => r.choices?.map((c) => c.id))).toEqual([["b1", "b2"]]);
    expect(logic.withTieDecision({}, "ll", "b2")).toEqual({ ll: ["b2"] });
    expect(logic.withTieDecision({ ll: ["b2"] }, "ll", "b1")).toEqual({ ll: ["b2", "b1"] });
  });

  it("reprieves: the text of each case and the teams the director may let waive staying", () => {
    const chain = [division("ol", 1, null, ["a1", "a2", "a3"], 0, 1), division("ll", 2, "ol", ["b1", "b2", "b3"], 1, 0)];
    const plan = planSeasonRollover({ season, divisions: chain, declinedPromotions: ["b1", "b2"] });
    expect(logic.reprieveText(plan.reprieves[0])).toEqual({ key: "reprieve.kept", params: { by: "b2", from: "LL", division: "OL", team: "a3" } });
    expect(logic.reprieveChoices(plan, [])).toEqual([{ id: "a3", name: "a3", division: "OL", declined: false }]);
    expect(logic.substitutionText(plan.substitutions[0]).key).toBe("substitution.DECLINEDReprieve");
  });
});
