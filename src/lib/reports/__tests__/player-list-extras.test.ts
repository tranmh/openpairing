import { describe, expect, test } from "vitest";
import { playerListExtrasFor, playerListOptionalColumns } from "@/lib/reports/player-list-extras";
import { getAllColumns, getPlayerListVisibleColumns } from "@/lib/reports/layout";

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const T = { ageGroups: "U18,U12", cutoffDate: null, dateFrom: utc(2026, 12, 19) };

describe("start-list extras", () => {
  test("age class (default cutoff 1 Jan of the start year) and trimmed public remark", () => {
    const of = playerListExtrasFor(T);
    expect(of({ birthDate: utc(2014, 1, 1), publicRemark: "  late " })).toEqual({ ageClass: "U12", publicRemark: "late" });
    expect(of({ birthDate: utc(2008, 1, 1), publicRemark: "" })).toEqual({ ageClass: "U18", publicRemark: null });
    expect(of({ birthDate: utc(2007, 12, 31), publicRemark: null })).toEqual({ ageClass: null, publicRemark: null });
    expect(of({ birthDate: null, publicRemark: null }).ageClass).toBeNull();
  });

  test("a stored cutoff is used", () => {
    const of = playerListExtrasFor({ ...T, cutoffDate: utc(2026, 9, 1) });
    expect(of({ birthDate: utc(2014, 8, 31), publicRemark: null }).ageClass).toBe("U18");
    expect(of({ birthDate: utc(2014, 9, 1), publicRemark: null }).ageClass).toBe("U12");
  });

  test("no classes configured: no age class", () => {
    expect(playerListExtrasFor({ ...T, ageGroups: "Open" })({ birthDate: utc(2015, 1, 1), publicRemark: null }).ageClass).toBeNull();
  });

  test("optional columns: age class when classes exist, remark when a row has one", () => {
    expect(playerListOptionalColumns(T, [{ publicRemark: null }])).toEqual({ ageClass: true, publicRemark: false });
    expect(playerListOptionalColumns({ ...T, ageGroups: null }, [{ publicRemark: " x " }])).toEqual({ ageClass: false, publicRemark: true });
    expect(playerListOptionalColumns(T, [{ publicRemark: "   " }]).publicRemark).toBe(false);
  });
});

describe("getPlayerListVisibleColumns", () => {
  const keys = (cols: { key: string }[]) => cols.map((c) => c.key);

  test("no layout: defaults, plus the optional columns the data calls for", () => {
    const base = keys(getPlayerListVisibleColumns(null, "starting-rank", undefined));
    expect(base).toEqual(["startingRank", "name", "title", "rating", "fideId", "federation", "club"]);
    expect(keys(getPlayerListVisibleColumns(null, "alphabetical", { ageClass: true, publicRemark: true }))).toEqual([
      ...base,
      "ageClass",
      "publicRemark",
    ]);
    expect(keys(getPlayerListVisibleColumns(null, "starting-rank", { ageClass: false, publicRemark: true }))).toEqual([
      ...base,
      "publicRemark",
    ]);
  });

  test("a saved layout decides; the new columns are offered hidden", () => {
    const saved = [{ key: "name", label: "Name", visible: true }];
    expect(keys(getPlayerListVisibleColumns(saved, "starting-rank", { ageClass: true, publicRemark: true }))).toEqual(["name"]);
    const all = getAllColumns(saved, "starting-rank");
    expect(all.find((c) => c.key === "ageClass")).toMatchObject({ visible: false });
    expect(all.find((c) => c.key === "publicRemark")).toMatchObject({ visible: false });
  });
});
