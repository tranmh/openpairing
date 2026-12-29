/**
 * Career DWZ chain — pure function that takes a flat list of per-tournament
 * rating data and produces a chronologically-ordered series for chart
 * rendering across tournaments. Tournaments without a final rating
 * (`ratingNew = null`, e.g. unrated player or insufficient games) are
 * dropped. `cumulativeDelta` runs from the earliest tournament's `ratingOld`.
 */

export interface CareerDwzInput {
  tournamentId: string;
  tournamentName: string;
  tournamentDate: Date | null;
  ratingOld: number;
  ratingNew: number | null;
  delta: number | null;
}

export interface CareerDwzPoint {
  tournamentId: string;
  tournamentName: string;
  tournamentDate: Date | null;
  ratingOld: number;
  ratingNew: number;
  delta: number;
  /** Cumulative delta from the earliest tournament's `ratingOld`. */
  cumulativeDelta: number;
  /** The earliest tournament's `ratingOld`, repeated on every point for ergonomic charting. */
  careerStart: number;
}

function compareByDate(a: CareerDwzInput, b: CareerDwzInput): number {
  // null dates sort before dated entries (treated as oldest, e.g. an
  // imported historical tournament without a date).
  const aTs = a.tournamentDate?.getTime() ?? Number.NEGATIVE_INFINITY;
  const bTs = b.tournamentDate?.getTime() ?? Number.NEGATIVE_INFINITY;
  return aTs - bTs;
}

export function buildCareerDwzSeries(input: CareerDwzInput[]): CareerDwzPoint[] {
  const sorted = [...input].sort(compareByDate);
  const rated = sorted.filter(
    (t): t is CareerDwzInput & { ratingNew: number; delta: number } =>
      t.ratingNew !== null && t.delta !== null
  );
  if (rated.length === 0) return [];

  const careerStart = rated[0].ratingOld;
  let cumulative = 0;

  return rated.map((t) => {
    cumulative += t.delta;
    return {
      tournamentId: t.tournamentId,
      tournamentName: t.tournamentName,
      tournamentDate: t.tournamentDate,
      ratingOld: t.ratingOld,
      ratingNew: t.ratingNew,
      delta: t.delta,
      cumulativeDelta: cumulative,
      careerStart,
    };
  });
}
