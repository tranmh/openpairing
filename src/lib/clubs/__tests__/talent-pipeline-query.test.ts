import { describe, it, expect } from "vitest";
import {
  MIN_PIPELINE_YOUTH_COUNT,
  PIPELINE_SORTS,
  PIPELINE_ORDER_BY,
  parsePipelineSort,
  buildPipelineWhere,
} from "../talent-pipeline-query";

describe("parsePipelineSort", () => {
  it("round-trips every valid sort", () => {
    for (const sort of PIPELINE_SORTS) {
      expect(parsePipelineSort(sort)).toBe(sort);
    }
  });

  it("defaults unknown / null / empty to youthDelta_desc (the development signal)", () => {
    expect(parsePipelineSort("bogus")).toBe("youthDelta_desc");
    expect(parsePipelineSort(null)).toBe("youthDelta_desc");
    expect(parsePipelineSort(undefined)).toBe("youthDelta_desc");
    expect(parsePipelineSort("")).toBe("youthDelta_desc");
  });
});

describe("buildPipelineWhere", () => {
  const empty = { q: "", state: "", lv: "", bezirk: "" };

  it("always gates on members present AND the youth threshold", () => {
    const where = buildPipelineWhere(empty);
    expect(where.memberCount).toEqual({ gt: 0 });
    expect(where.youthCount).toEqual({ gte: MIN_PIPELINE_YOUTH_COUNT });
  });

  it("adds a case-insensitive name contains only when q is non-empty", () => {
    expect(buildPipelineWhere(empty).name).toBeUndefined();
    expect(buildPipelineWhere({ ...empty, q: "Stuttgart" }).name).toEqual({
      contains: "Stuttgart",
      mode: "insensitive",
    });
  });

  it("adds an exact state match only when state is non-empty", () => {
    expect(buildPipelineWhere(empty).state).toBeUndefined();
    expect(buildPipelineWhere({ ...empty, state: "Bayern" }).state).toBe(
      "Bayern",
    );
  });

  it("lv maps to the club's resolved lvCode column only when non-empty", () => {
    expect(buildPipelineWhere(empty).lvCode).toBeUndefined();
    expect(buildPipelineWhere({ ...empty, lv: "C00" }).lvCode).toBe("C00");
  });

  it("bezirk maps to the club's resolved bezirkCode column only when non-empty", () => {
    expect(buildPipelineWhere(empty).bezirkCode).toBeUndefined();
    expect(buildPipelineWhere({ ...empty, bezirk: "C03" }).bezirkCode).toBe(
      "C03",
    );
  });

  it("combines q and state filters", () => {
    const where = buildPipelineWhere({ ...empty, q: "SC", state: "Hessen" });
    expect(where.name).toEqual({ contains: "SC", mode: "insensitive" });
    expect(where.state).toBe("Hessen");
    expect(where.memberCount).toEqual({ gt: 0 });
    expect(where.youthCount).toEqual({ gte: MIN_PIPELINE_YOUTH_COUNT });
  });
});

describe("PIPELINE_ORDER_BY", () => {
  it("has an entry for every sort", () => {
    for (const sort of PIPELINE_SORTS) {
      expect(PIPELINE_ORDER_BY[sort]).toBeTruthy();
    }
  });

  it("every metric sort carries a name tiebreak for stable pagination", () => {
    for (const sort of PIPELINE_SORTS) {
      if (sort === "name_asc") continue;
      const order = PIPELINE_ORDER_BY[sort];
      const last = order[order.length - 1];
      expect(last).toEqual({ name: "asc" });
    }
  });

  it("sorts the nullable median columns NULLs-last so a no-data club never outranks a measured one", () => {
    expect(PIPELINE_ORDER_BY.youthDelta_desc[0]).toEqual({
      youthDeltaMedian12m: { sort: "desc", nulls: "last" },
    });
    expect(PIPELINE_ORDER_BY.youthAgeAdjusted_desc[0]).toEqual({
      youthAgeAdjustedMedian: { sort: "desc", nulls: "last" },
    });
  });

  it("sorts the NOT-NULL Int columns descending (no nulls option — Prisma rejects it there)", () => {
    expect(PIPELINE_ORDER_BY.youthCount_desc[0]).toEqual({ youthCount: "desc" });
    expect(PIPELINE_ORDER_BY.youthTop10_desc[0]).toEqual({
      youthTop10Count: "desc",
    });
  });

  it("name_asc is a plain ascending name sort", () => {
    expect(PIPELINE_ORDER_BY.name_asc).toEqual([{ name: "asc" }]);
  });
});
