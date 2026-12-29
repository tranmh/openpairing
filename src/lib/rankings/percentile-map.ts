import { MIN_COHORT_SIZE } from "./percentile";

/**
 * Pure, db-free shaping for the "Percentile map" fan chart (client-importable,
 * mirrors the ranking-types.ts split so no Prisma/pg leaks into the browser).
 *
 * The chart is the INVERSE of the stored per-player percentile rank: for each
 * age (birth-year cohort) it plots the rating VALUE at 7 percentiles. The DB
 * query returns one raw row per cohort with the 7 percentile_cont values;
 * `assemblePercentileMap` applies the MIN_COHORT_SIZE gate (counting — never
 * silently dropping — sparse cohorts), derives age, and sorts by age.
 * `toFanChartData` turns each cohort into the [low, high] band tuples recharts
 * renders as shaded areas plus the flat median series.
 */

/** The 7 percentile series, ascending. */
export const MAP_PERCENTILES = [5, 10, 25, 50, 75, 90, 95] as const;
export type MapPercentile = (typeof MAP_PERCENTILES)[number];

/** Adjacent-percentile pairs — 7 series ⇒ 6 shaded bands (band0..band5). */
export const FAN_BANDS = [
  [5, 10],
  [10, 25],
  [25, 50],
  [50, 75],
  [75, 90],
  [90, 95],
] as const satisfies readonly (readonly [MapPercentile, MapPercentile])[];

export interface RawCohortPercentiles {
  birthYear: number;
  cohortSize: number;
  /** 7 rating values aligned 1:1 with MAP_PERCENTILES (percentile_cont array). */
  percentiles: number[];
}

export interface CohortPercentileRow {
  birthYear: number;
  age: number;
  cohortSize: number;
  values: Record<MapPercentile, number>;
}

export interface PercentileMapResult {
  /** Kept cohorts (size ≥ MIN_COHORT_SIZE), ascending by age. */
  rows: CohortPercentileRow[];
  referenceYear: number;
  /** Cohorts excluded for being below MIN_COHORT_SIZE — surfaced, never silent. */
  droppedCohorts: number;
  /** Players inside the kept cohorts only. */
  totalPlayers: number;
}

/**
 * Gate + derive + sort. Cohorts below MIN_COHORT_SIZE are excluded and counted
 * (a "median rating for age 3" over 4 kids would be noise, not signal). Age is
 * derived, not stored: `age = referenceYear − birthYear`.
 */
export function assemblePercentileMap(
  raw: RawCohortPercentiles[],
  referenceYear: number,
): PercentileMapResult {
  const rows: CohortPercentileRow[] = [];
  let droppedCohorts = 0;
  let totalPlayers = 0;

  for (const cohort of raw) {
    if (cohort.percentiles.length !== MAP_PERCENTILES.length) {
      throw new Error(
        `percentile array length ${cohort.percentiles.length} != ${MAP_PERCENTILES.length} for birthYear ${cohort.birthYear}`,
      );
    }
    if (cohort.cohortSize < MIN_COHORT_SIZE) {
      droppedCohorts += 1;
      continue;
    }
    const values = {} as Record<MapPercentile, number>;
    MAP_PERCENTILES.forEach((p, i) => {
      values[p] = cohort.percentiles[i];
    });
    rows.push({
      birthYear: cohort.birthYear,
      age: referenceYear - cohort.birthYear,
      cohortSize: cohort.cohortSize,
      values,
    });
    totalPlayers += cohort.cohortSize;
  }

  rows.sort((a, b) => a.age - b.age);
  return { rows, referenceYear, droppedCohorts, totalPlayers };
}

export interface FanChartPoint {
  age: number;
  birthYear: number;
  cohortSize: number;
  p5: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
  band0: [number, number];
  band1: [number, number];
  band2: [number, number];
  band3: [number, number];
  band4: [number, number];
  band5: [number, number];
}

/**
 * Shape rows for recharts: flat p5..p95 keys (median line + tooltip/table) and
 * band0..band5 [low, high] tuples (the shaded Areas). Degenerate ties (e.g.
 * p5 === p10 at a rating floor) yield a zero-height band, which renders fine.
 * Ages are left as-is: a dropped middle cohort leaves a gap, not interpolation.
 */
export function toFanChartData(rows: CohortPercentileRow[]): FanChartPoint[] {
  return rows.map((row) => {
    const v = row.values;
    const bands = FAN_BANDS.map(
      ([low, high]) => [v[low], v[high]] as [number, number],
    );
    return {
      age: row.age,
      birthYear: row.birthYear,
      cohortSize: row.cohortSize,
      p5: v[5],
      p10: v[10],
      p25: v[25],
      p50: v[50],
      p75: v[75],
      p90: v[90],
      p95: v[95],
      band0: bands[0],
      band1: bands[1],
      band2: bands[2],
      band3: bands[3],
      band4: bands[4],
      band5: bands[5],
    };
  });
}
