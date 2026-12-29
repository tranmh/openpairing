import { describe, expect, it } from "vitest";
import {
  childDivisions,
  compareDivisions,
  isLeagueSeason,
  ligenplanLevels,
  ligenplanTree,
  parentDivisionProblem,
  seasonDivisions,
  type DivisionSummary,
} from "../season";

const div = (id: string, name: string, leagueLevel: number | null, parentDivisionId: string | null = null): DivisionSummary => ({
  id,
  name,
  type: "RR_TEAM",
  leagueLevel,
  promotionSlots: null,
  relegationSlots: null,
  parentDivisionId,
});

describe("season and divisions", () => {
  it("a season is an event of kind LEAGUE_SEASON", () => {
    expect(isLeagueSeason({ kind: "LEAGUE_SEASON" })).toBe(true);
    expect(isLeagueSeason({ kind: "STANDARD" })).toBe(false);
    expect(isLeagueSeason(null)).toBe(false);
  });

  it("orders by level, then by name with numbers as numbers; no level last", () => {
    const list = [div("a", "Staffel 10", 2), div("b", "Oberliga", 1), div("c", "Staffel 2", 2), div("d", "Pokal", null)];
    expect([...list].sort(compareDivisions).map((d) => d.name)).toEqual(["Oberliga", "Staffel 2", "Staffel 10", "Pokal"]);
  });

  it("only the team tournaments are divisions", () => {
    const list = [{ type: "RR_TEAM" }, { type: "SWISS" }, { type: "KNOCKOUT_TEAM" }, { type: "SWISS_TEAM" }, { type: "WAM" }];
    expect(seasonDivisions(list).map((t) => t.type)).toEqual(["RR_TEAM", "KNOCKOUT_TEAM", "SWISS_TEAM"]);
  });

  it("groups by level, top first", () => {
    const levels = ligenplanLevels([div("a", "B-Klasse", 3), div("b", "Oberliga", 1), div("c", "A-Klasse", 2), div("d", "A-Klasse Ost", 2)]);
    expect(levels.map((l) => [l.level, l.divisions.map((d) => d.name)])).toEqual([
      [1, ["Oberliga"]],
      [2, ["A-Klasse", "A-Klasse Ost"]],
      [3, ["B-Klasse"]],
    ]);
  });

  it("builds the tree under the parents; a parent outside the season counts as none", () => {
    const tree = ligenplanTree([
      div("ol", "Oberliga", 1),
      div("ll2", "Landesliga 2", 2, "ol"),
      div("ll1", "Landesliga 1", 2, "ol"),
      div("bk", "Bezirksklasse", 3, "ll1"),
      div("x", "Orphan", 3, "elsewhere"),
    ]);
    expect(tree.map((n) => n.division.id)).toEqual(["ol", "x"]);
    expect(tree[0].children.map((n) => n.division.id)).toEqual(["ll1", "ll2"]);
    expect(tree[0].children[0].children.map((n) => n.division.id)).toEqual(["bk"]);
  });

  it("a cycle is broken, every division shown once", () => {
    const tree = ligenplanTree([div("a", "A", 1, "b"), div("b", "B", 2, "a")]);
    const ids: string[] = [];
    const walk = (nodes: typeof tree) => nodes.forEach((n) => (ids.push(n.division.id), walk(n.children)));
    walk(tree);
    expect(ids.sort()).toEqual(["a", "b"]);
  });

  it("lists the children of a division", () => {
    const list = [div("ol", "Oberliga", 1), div("b", "Staffel B", 2, "ol"), div("a", "Staffel A", 2, "ol")];
    expect(childDivisions(list, "ol").map((d) => d.id)).toEqual(["a", "b"]);
  });

  it("explains a parent that cannot be the division above", () => {
    const list = [div("ol", "Oberliga", 1), div("ll", "Landesliga", 2, "ol"), div("bk", "Bezirksklasse", 3, "ll")];
    expect(parentDivisionProblem(list, "ll", null)).toBeNull();
    expect(parentDivisionProblem(list, "ll", "ol")).toBeNull();
    expect(parentDivisionProblem(list, "ll", "ll")).toBe("PARENT_IS_SELF");
    expect(parentDivisionProblem(list, "ll", "other")).toBe("PARENT_NOT_IN_SEASON");
    expect(parentDivisionProblem(list, "ol", "bk")).toBe("PARENT_IS_DESCENDANT");
  });
});
