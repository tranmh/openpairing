// Arbiter cases: the columns of the customizable reports (column-defaults.ts,
// layout.ts) and the optional start-list columns (player-list-extras.ts).
import { describe, expect, it } from "vitest";
import {
  getDefaultColumns,
  isCustomizable,
  isRightAligned,
  type LayoutColumn,
} from "../column-defaults";
import {
  getAllColumns,
  getPlayerListVisibleColumns,
  getVisibleColumns,
  parseLayoutColumns,
} from "../layout";
import { playerListExtrasFor, playerListOptionalColumns } from "../player-list-extras";
import { REPORT_TYPES } from "../format";

const keys = (cols: LayoutColumn[]) => cols.map((c) => c.key);
const col = (key: string, visible = true, label = key): LayoutColumn => ({ key, label, visible });

describe("isCustomizable", () => {
  it("exactly the seven list reports can be customized", () => {
    expect(REPORT_TYPES.map((r) => r.key).filter(isCustomizable).sort()).toEqual(
      ["alphabetical", "norm-list", "pairings", "results", "standings", "standings-2col", "starting-rank"],
    );
  });

  it.each(["", "Standings", "standings ", "crosstable", "toString", "constructor"])(
    "%j is not customizable",
    (type) => {
      expect(isCustomizable(type)).toBe(false);
    },
  );
});

describe("default columns an arbiter sees before saving a layout", () => {
  it("start lists: rank, name, title, rating, FIDE ID, federation, club", () => {
    expect(keys(getVisibleColumns(null, "starting-rank"))).toEqual([
      "startingRank", "name", "title", "rating", "fideId", "federation", "club",
    ]);
  });

  it("pairings: board, white, black (no result column before the round is played)", () => {
    expect(keys(getVisibleColumns(null, "pairings"))).toEqual(["boardNumber", "whiteName", "blackName"]);
  });

  it("results: board, white, result, black", () => {
    expect(keys(getVisibleColumns(null, "results"))).toEqual(["boardNumber", "whiteName", "result", "blackName"]);
  });

  it("both standings reports: rank, name, rating, score", () => {
    expect(keys(getVisibleColumns(null, "standings"))).toEqual(["rank", "name", "rating", "score"]);
    expect(keys(getVisibleColumns(null, "standings-2col"))).toEqual(["rank", "name", "rating", "score"]);
  });

  it("norm list: all nine columns visible", () => {
    expect(getVisibleColumns(null, "norm-list")).toHaveLength(9);
  });

  it("start lists never show the staff-only columns by default (national id, birth date)", () => {
    const visible = keys(getVisibleColumns(null, "alphabetical"));
    expect(visible).not.toContain("nationalId");
    expect(visible).not.toContain("birthDate");
    expect(visible).not.toContain("publicRemark");
  });

  it("every default list has unique keys", () => {
    for (const type of ["starting-rank", "pairings", "results", "standings", "norm-list"] as const) {
      const k = keys(getDefaultColumns(type));
      expect(new Set(k).size, type).toBe(k.length);
    }
  });

  it("a non-customizable report without a layout has no column list", () => {
    expect(getVisibleColumns(null, "crosstable")).toEqual([]);
  });

  it("editing the returned defaults does not change the next call's defaults", () => {
    const first = getDefaultColumns("standings");
    first[0].visible = false;
    first.push(col("hack"));
    expect(getDefaultColumns("standings")).toHaveLength(4);
    expect(getDefaultColumns("standings")[0].visible).toBe(true);
  });
});

describe("a saved layout", () => {
  it("keeps the saved order and labels, only the visible columns", () => {
    const saved = [col("score", true, "Pkt."), col("name", true, "Name"), col("rank", false), col("rating", true, "DWZ")];
    expect(getVisibleColumns(saved, "standings")).toEqual([
      col("score", true, "Pkt."),
      col("name", true, "Name"),
      col("rating", true, "DWZ"),
    ]);
  });

  it("a saved layout with everything hidden prints no columns (the arbiter's choice)", () => {
    expect(getVisibleColumns([col("rank", false), col("name", false)], "standings")).toEqual([]);
  });

  it("a saved layout for a non-customizable type is still honoured", () => {
    expect(getVisibleColumns([col("x")], "crosstable")).toEqual([col("x")]);
  });

  it("getAllColumns appends the defaults the saved layout does not know yet, hidden", () => {
    const all = getAllColumns([col("name", true, "Spieler"), col("rank", true)], "standings");
    expect(all).toEqual([
      col("name", true, "Spieler"),
      col("rank", true),
      { key: "rating", label: "Rating", visible: false },
      { key: "score", label: "Score", visible: false },
    ]);
  });

  it("getAllColumns keeps an unknown saved column (an old key) rather than dropping it", () => {
    expect(keys(getAllColumns([col("legacyKey")], "standings"))).toEqual(["legacyKey", "rank", "name", "rating", "score"]);
  });

  it("getAllColumns returns copies: editing the result leaves the saved layout untouched", () => {
    const saved = [col("rank")];
    const all = getAllColumns(saved, "standings");
    all[0].visible = false;
    expect(saved[0].visible).toBe(true);
  });

  it("getAllColumns of a non-customizable type is empty, also with a saved layout", () => {
    expect(getAllColumns([col("x")], "statistics")).toEqual([]);
  });

  it("getAllColumns without a layout: the defaults, visibility as defined", () => {
    expect(getAllColumns(null, "pairings").filter((c) => c.visible)).toHaveLength(3);
    expect(getAllColumns(null, "pairings")).toHaveLength(9);
  });
});

describe("parseLayoutColumns — the stored JSON", () => {
  it.each([null, undefined, "[]", 42, { key: "rank" }, true])("a non-array (%j) gives no columns", (value) => {
    expect(parseLayoutColumns(value)).toEqual([]);
  });

  it("missing fields become empty strings / hidden", () => {
    expect(parseLayoutColumns([{}])).toEqual([{ key: "", label: "", visible: false }]);
  });

  it("numbers are stringified, truthy visibility counts as visible", () => {
    expect(parseLayoutColumns([{ key: 1, label: 2, visible: 1 }])).toEqual([
      { key: "1", label: "2", visible: true },
    ]);
  });

  it("extra stored fields are dropped", () => {
    expect(parseLayoutColumns([{ key: "rank", label: "Rk", visible: true, width: 40 }])).toEqual([
      { key: "rank", label: "Rk", visible: true },
    ]);
  });

  it("a damaged entry (null, a string) is skipped instead of crashing the report page", () => {
    expect(parseLayoutColumns([null, "rank", { key: "name", label: "Name", visible: true }])).toEqual([
      { key: "name", label: "Name", visible: true },
    ]);
  });
});

describe("isRightAligned — numeric columns", () => {
  it.each([
    "startingRank", "rating", "ratingNational", "ratingInternational", "kFactor", "clubNumber",
    "rank", "score", "whiteRating", "blackRating", "gamesPlayed", "performanceRating",
  ])("%s is right-aligned", (key) => {
    expect(isRightAligned(key)).toBe(true);
  });

  it.each(["name", "club", "federation", "fideId", "title", "result", "whiteName", "normType", ""])(
    "%j is left-aligned",
    (key) => {
      expect(isRightAligned(key)).toBe(false);
    },
  );
});

// ─── Start list extras ─────────────────────────────────────────────────────

const T = (ageGroups: string | null, cutoffDate: Date | null = null, dateFrom: Date | null = new Date(Date.UTC(2026, 4, 1))) => ({
  ageGroups,
  cutoffDate,
  dateFrom,
});
const born = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

describe("playerListExtrasFor — the age class column (cutoff 1 Jan of the start year)", () => {
  const extras = playerListExtrasFor(T("U10, U12, U14"));
  it.each([
    [born(2016, 1, 1), "U10"],
    [born(2015, 12, 31), "U12"],
    [born(2014, 1, 1), "U12"],
    [born(2013, 12, 31), "U14"],
    [born(2012, 1, 1), "U14"],
    [born(2011, 12, 31), null],
    [born(1960, 6, 15), null],
    [null, null],
  ])("born %s → %s", (birthDate, expected) => {
    expect(extras({ birthDate, publicRemark: null }).ageClass).toBe(expected);
  });

  it("a stored cutoff (e.g. 1 Sep) moves the class boundary", () => {
    const e = playerListExtrasFor(T("U12", born(2026, 9, 1)));
    expect(e({ birthDate: born(2014, 9, 1), publicRemark: null }).ageClass).toBe("U12");
    expect(e({ birthDate: born(2014, 8, 31), publicRemark: null }).ageClass).toBeNull();
  });

  it("classes given out of order and in lower case are read as one sorted set", () => {
    const e = playerListExtrasFor(T("u14,U10,  U12 ,Open"));
    expect(e({ birthDate: born(2017, 3, 3), publicRemark: null }).ageClass).toBe("U10");
  });

  it("no classes configured: no age class even for a child", () => {
    expect(playerListExtrasFor(T(null))({ birthDate: born(2020, 1, 1), publicRemark: null }).ageClass).toBeNull();
    expect(playerListExtrasFor(T("Open, Senioren"))({ birthDate: born(2020, 1, 1), publicRemark: null }).ageClass).toBeNull();
  });
});

describe("playerListExtrasFor — the public remark column", () => {
  const extras = playerListExtrasFor(T(null));
  it.each([
    ["  vegetarisch  ", "vegetarisch"],
    ["", null],
    ["   ", null],
    [null, null],
    ["\tspät\n", "spät"],
    ["Ünïcödé — بعد", "Ünïcödé — بعد"],
  ])("%j → %j", (remark, expected) => {
    expect(extras({ birthDate: null, publicRemark: remark }).publicRemark).toBe(expected);
  });
});

describe("playerListOptionalColumns / getPlayerListVisibleColumns", () => {
  it("no player has a remark (blank only) and no classes: no optional column", () => {
    expect(playerListOptionalColumns(T(null), [{ publicRemark: "  " }, { publicRemark: null }])).toEqual({
      ageClass: false,
      publicRemark: false,
    });
  });

  it("classes configured but nobody young: the age class column still shows (the rule reads the tournament)", () => {
    expect(playerListOptionalColumns(T("U18"), []).ageClass).toBe(true);
  });

  it("zero players: no remark column", () => {
    expect(playerListOptionalColumns(T(null), []).publicRemark).toBe(false);
  });

  it("without a layout both optional columns are inserted at their default place (after club no.)", () => {
    const cols = keys(getPlayerListVisibleColumns(null, "starting-rank", { ageClass: true, publicRemark: true }));
    expect(cols.slice(-3)).toEqual(["club", "ageClass", "publicRemark"]);
  });

  it("without a layout and without optional data: exactly the defaults", () => {
    expect(keys(getPlayerListVisibleColumns(null, "alphabetical", undefined))).toEqual(
      keys(getVisibleColumns(null, "alphabetical")),
    );
  });

  it("a saved layout that hides the age class column wins over the data", () => {
    const saved = [col("name"), col("ageClass", false)];
    expect(keys(getPlayerListVisibleColumns(saved, "starting-rank", { ageClass: true, publicRemark: true }))).toEqual([
      "name",
    ]);
  });
});
