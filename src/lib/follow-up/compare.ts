/**
 * "The 10 best runners-up": entrants of several groups compared with each
 * other (docs/plans/one-tournament-stages-weights-profile.md, 1.3). By place,
 * then by points scored of the points possible (4 of 5 beats 3 of 4), then by
 * the tiebreaks that mean the same in every group. What is still level at the
 * cut is the director's to decide. Pure, browser-safe.
 */
import type { PlacedEntrant, PlaceRule } from "./rules";

/** Averages and ratings: the same scale however many games were played. */
const ANY_SIZE: ReadonlySet<string> = new Set([
  "PERFORMANCE",
  "RATING_AVG_OPPONENTS",
  "RECURSIVE_RATING_PERFORMANCE",
  "AVG_RECURSIVE_PERFORMANCE",
  "RATING_PERFORMANCE_WITHOUT_TWO",
  "MANUALLY_INPUT",
]);
/** Meaningless between players who did not meet. */
const NEVER: ReadonlySet<string> = new Set(["DIRECT_ENCOUNTER", "TEAM_DIRECT_ENCOUNTER", "RESULTS_IN_SAME_POINT_GROUP_MATCH"]);
/** The score itself, compared already. */
const SCORE: ReadonlySet<string> = new Set(["POINTS", "MATCH_POINTS", "TEAM_MATCH_POINTS"]);

export interface ComparedEntrant {
  id: string;
  name: string;
  group: number | null;
  place: number;
  points: number;
  possible: number;
  tiebreaks: { type: string; value: number }[];
  /** Among the best. */
  in: boolean;
  /** Level with somebody on the other side of the cut: undecided. */
  tied: boolean;
}

export interface GroupComparison {
  /** Its index in the rules. */
  rule: number;
  from: number;
  to: number | null;
  best: number;
  targetId: string | null;
  rows: ComparedEntrant[];
  /** Tiebreaks shown, in order. */
  counted: string[];
  /** Tiebreaks of the tournament left out: not comparable between these groups. */
  skipped: string[];
}

const EPS = 1e-9;
const ratio = (e: Pick<ComparedEntrant, "points" | "possible">) => (e.possible > 0 ? e.points / e.possible : 0);

/** The comparisons of the rules that take only the best of a place, in the rules' order; who is taken by one is out of the next. */
export function compareGroups(entrants: readonly PlacedEntrant[], rules: readonly PlaceRule[], targetIds: readonly string[]): GroupComparison[] {
  const taken = new Set<string>();
  return rules.flatMap((rule, index) => {
    if (!rule.best || (rule.targetId !== null && !targetIds.includes(rule.targetId))) return [];
    const field = entrants.filter((e) => !e.withdrawn && e.place !== null && e.place >= rule.from && e.place <= (rule.to ?? Infinity) && !taken.has(e.id));
    const comparison = { rule: index, from: rule.from, to: rule.to, best: rule.best, targetId: rule.targetId, ...rank(field, rule.best) };
    for (const row of comparison.rows) if (row.in) taken.add(row.id);
    return [comparison];
  });
}

function rank(field: readonly PlacedEntrant[], best: number): Pick<GroupComparison, "rows" | "counted" | "skipped"> {
  const types = [...new Set(field.flatMap((e) => (e.tiebreaks ?? []).map((t) => t.type)))].filter((t) => !SCORE.has(t));
  const sameSize = new Set(field.map((e) => e.possible ?? 0)).size <= 1;
  const counted = types.filter((t) => !NEVER.has(t) && (sameSize || ANY_SIZE.has(t)));
  const rows = field.map((e) => ({
    id: e.id,
    name: e.name,
    group: e.group,
    place: e.place!,
    points: e.points ?? e.score ?? 0,
    possible: e.possible ?? 0,
    tiebreaks: counted.map((type) => ({ type, value: e.tiebreaks?.find((t) => t.type === type)?.value ?? 0 })),
  }));
  const compare = (a: (typeof rows)[number], b: (typeof rows)[number]): number => {
    if (a.place !== b.place) return a.place - b.place;
    const score = ratio(b) - ratio(a);
    if (Math.abs(score) > EPS) return score;
    for (const [i, t] of a.tiebreaks.entries()) {
      const d = b.tiebreaks[i].value - t.value;
      if (Math.abs(d) > EPS) return d;
    }
    return 0;
  };
  const sorted = [...rows].sort((a, b) => compare(a, b) || (a.group ?? 0) - (b.group ?? 0));
  const level = best < sorted.length && compare(sorted[best - 1], sorted[best]) === 0 ? sorted[best] : null;
  return {
    rows: sorted.map((r, i) => ({ ...r, in: i < best, tied: level !== null && compare(r, level) === 0 })),
    counted,
    skipped: types.filter((t) => !counted.includes(t)),
  };
}

/** Lots for the places left open: who of the level entrants goes on. `random`: 0 ≤ x < 1. */
export function drawLots(comparison: GroupComparison, random: () => number = Math.random): Set<string> {
  const tied = comparison.rows.filter((r) => r.tied);
  const places = tied.filter((r) => r.in).length;
  const pool = tied.map((r) => r.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return new Set(pool.slice(0, places));
}
