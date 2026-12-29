import { describe, test, expect } from "vitest";
import {
  assemblePercentileMap,
  toFanChartData,
  FAN_BANDS,
  MAP_PERCENTILES,
  type RawCohortPercentiles,
} from "../percentile-map";
import { MIN_COHORT_SIZE } from "../percentile";

function raw(
  birthYear: number,
  cohortSize: number,
  percentiles: number[] = [500, 600, 800, 1000, 1200, 1400, 1500],
): RawCohortPercentiles {
  return { birthYear, cohortSize, percentiles };
}

describe("assemblePercentileMap", () => {
  test("empty input yields an empty result", () => {
    expect(assemblePercentileMap([], 2026)).toEqual({
      rows: [],
      referenceYear: 2026,
      droppedCohorts: 0,
      totalPlayers: 0,
    });
  });

  test("MIN_COHORT_SIZE boundary: 29 dropped, 30 and 31 kept", () => {
    const result = assemblePercentileMap(
      [
        raw(2016, MIN_COHORT_SIZE - 1),
        raw(2015, MIN_COHORT_SIZE),
        raw(2014, MIN_COHORT_SIZE + 1),
      ],
      2026,
    );
    // Ascending age: 2015 → age 11 before 2014 → age 12.
    expect(result.rows.map((r) => r.birthYear)).toEqual([2015, 2014]);
    expect(result.droppedCohorts).toBe(1);
    expect(result.totalPlayers).toBe(MIN_COHORT_SIZE + (MIN_COHORT_SIZE + 1));
  });

  test("derives age = referenceYear − birthYear and sorts ascending by age", () => {
    const result = assemblePercentileMap(
      [raw(2000, 40), raw(2016, 40), raw(2010, 40)],
      2026,
    );
    expect(result.rows.map((r) => r.age)).toEqual([10, 16, 26]);
    expect(result.rows.map((r) => r.birthYear)).toEqual([2016, 2010, 2000]);
  });

  test("maps the 7 percentile values onto the right keys", () => {
    const result = assemblePercentileMap(
      [raw(2010, 40, [510, 620, 830, 1040, 1250, 1460, 1570])],
      2026,
    );
    expect(result.rows[0].values).toEqual({
      5: 510,
      10: 620,
      25: 830,
      50: 1040,
      75: 1250,
      90: 1460,
      95: 1570,
    });
  });

  test("throws on a percentile array of the wrong length (data invariant)", () => {
    expect(() =>
      assemblePercentileMap([raw(2010, 40, [1, 2, 3])], 2026),
    ).toThrow();
  });
});

describe("toFanChartData", () => {
  test("produces 6 band tuples of adjacent percentiles + flat median", () => {
    const { rows } = assemblePercentileMap(
      [raw(2010, 40, [500, 600, 800, 1000, 1200, 1400, 1500])],
      2026,
    );
    const [point] = toFanChartData(rows);
    expect(point.p50).toBe(1000);
    expect([
      point.band0,
      point.band1,
      point.band2,
      point.band3,
      point.band4,
      point.band5,
    ]).toEqual([
      [500, 600],
      [600, 800],
      [800, 1000],
      [1000, 1200],
      [1200, 1400],
      [1400, 1500],
    ]);
    expect(FAN_BANDS).toHaveLength(6);
    expect(MAP_PERCENTILES).toHaveLength(7);
  });

  test("degenerate ties (p5 === p10) yield a zero-height band", () => {
    const { rows } = assemblePercentileMap(
      [raw(2010, 40, [700, 700, 800, 1000, 1200, 1400, 1500])],
      2026,
    );
    const [point] = toFanChartData(rows);
    expect(point.band0).toEqual([700, 700]);
  });

  test("keeps non-contiguous ages as-is (no interpolation of a dropped middle age)", () => {
    const { rows } = assemblePercentileMap(
      [raw(2016, 40), raw(2014, 40)],
      2026,
    );
    const data = toFanChartData(rows);
    // Ages 10 and 12 — age 11 (birthYear 2015) is simply absent, not filled in.
    expect(data.map((d) => d.age)).toEqual([10, 12]);
  });

  test("empty rows yield empty chart data", () => {
    expect(toFanChartData([])).toEqual([]);
  });
});
