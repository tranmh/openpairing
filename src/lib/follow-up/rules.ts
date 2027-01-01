/**
 * Which places of a tournament go into which further stage
 * (docs/plans/follow-up-stages-and-wam-groups.md). With groups a place counts
 * in each group. Pure, browser-safe: the page previews with the same
 * functions the tests pin.
 */
import type { StartBracket } from "@/lib/knockout/split-start";
import { compareGroups } from "./compare";

export interface PlaceRule {
  from: number;
  /** Null: to the end, however many play. */
  to: number | null;
  /** Only the best so many of these places, all groups compared (`compare.ts`). Absent: all of them. */
  best?: number | null;
  /** The further stage; null: eliminated. */
  targetId: string | null;
  /** Double elimination: where they start. */
  bracket?: StartBracket | null;
}

/** An entrant with the place in the table (in the group's table when there are groups). */
export interface PlacedEntrant {
  id: string;
  name: string;
  /** Index of the group; null: no groups, or in none. */
  group: number | null;
  /** 1, 2, 3 … without gaps; null: in no table. */
  place: number | null;
  /** The table's rank: equal for entrants the table does not separate. */
  rank: number;
  /** Points; absent or 0 in a bracket. */
  score?: number;
  /** Points scored and possible in the group, for the comparison between groups. */
  points?: number;
  possible?: number;
  tiebreaks?: readonly { type: string; value: number }[];
  withdrawn: boolean;
}

export interface Assignment {
  targetId: string;
  bracket: StartBracket | null;
}

/** Whether a place is one of the rule's. */
export const inRule = (rule: Pick<PlaceRule, "from" | "to">, place: number) => rule.from <= place && place <= (rule.to ?? Infinity);

export type RuleProblem = { kind: "overlap"; from: number; to: number };

/**
 * Places two rules name. A place no rule names (or only a deleted stage's) is
 * out: no problem. A rule for the best of a place leaves the others to the next rule.
 */
export function checkRules(rules: readonly PlaceRule[], places: number, targetIds: readonly string[]): RuleProblem[] {
  const problems: RuleProblem[] = [];
  for (let place = 1; place <= places; place++) {
    const count = rules.filter((r) => !r.best && inRule(r, place) && (r.targetId === null || targetIds.includes(r.targetId))).length;
    if (count <= 1) continue;
    const last = problems[problems.length - 1];
    if (last && last.to === place - 1) last.to = place;
    else problems.push({ kind: "overlap", from: place, to: place });
  }
  return problems;
}

/** Who goes where by the rules. Withdrawn entrants and entrants without a place go nowhere. */
export function assignByRules(entrants: readonly PlacedEntrant[], rules: readonly PlaceRule[], targetIds: readonly string[]): Map<string, Assignment> {
  const assigned = new Map<string, Assignment>();
  const best = new Map(compareGroups(entrants, rules, targetIds).flatMap((c) => c.rows.filter((r) => r.in).map((r) => [r.id, rules[c.rule]] as const)));
  for (const e of entrants) {
    if (e.withdrawn || e.place === null) continue;
    const rule = best.get(e.id) ?? rules.find((r) => !r.best && inRule(r, e.place!) && (r.targetId === null || targetIds.includes(r.targetId)));
    if (rule?.targetId) assigned.set(e.id, { targetId: rule.targetId, bracket: rule.bracket ?? null });
  }
  return assigned;
}

/** Seeding of a further stage: by place, then by group (A1, B1, A2, B2). */
export function bySeed(a: Pick<PlacedEntrant, "place" | "group">, b: Pick<PlacedEntrant, "place" | "group">): number {
  return (a.place ?? Infinity) - (b.place ?? Infinity) || (a.group ?? 0) - (b.group ?? 0) || 0;
}

/** Entrants the table does not separate who would go different ways: the director decides. */
export function splitTies(entrants: readonly PlacedEntrant[], assigned: ReadonlyMap<string, Assignment>): Set<string> {
  const way = (e: PlacedEntrant) => {
    const a = assigned.get(e.id);
    return a ? `${a.targetId}/${a.bracket ?? ""}` : "";
  };
  const active = entrants.filter((e) => !e.withdrawn && e.place !== null);
  return new Set(active.filter((e) => active.some((o) => o.id !== e.id && o.group === e.group && o.rank === e.rank && way(o) !== way(e))).map((e) => e.id));
}
