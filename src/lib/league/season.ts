/**
 * A league season and its divisions (docs/plans/team-leagues.md, Phase 2).
 *
 * A season is an `Event` of kind LEAGUE_SEASON; its team tournaments are the
 * divisions. The Ligenplan is the divisions by level (1 = top), each with the
 * division above it (`parentDivisionId`): a tree, usually one top division
 * with several parallel groups ("Staffeln") below.
 *
 * Pure: no database access.
 */
import { isLeagueDivisionType } from "@/lib/tournament-types";

export const EVENT_KINDS = ["STANDARD", "LEAGUE_SEASON"] as const;
export type EventKindValue = (typeof EVENT_KINDS)[number];

export function isLeagueSeason(event: { kind?: string | null } | null | undefined): boolean {
  return event?.kind === "LEAGUE_SEASON";
}

export interface DivisionSummary {
  id: string;
  name: string;
  type: string;
  leagueLevel: number | null;
  promotionSlots: number | null;
  relegationSlots: number | null;
  parentDivisionId: string | null;
  /** Phase 2b: the play-off division whose result decides a play-off place. */
  playoffDivisionId?: string | null;
}

/**
 * The order of divisions: by level (1 first; a division without a level
 * last), then by name (German collation, numbers as numbers: "Staffel 2"
 * before "Staffel 10").
 */
export function compareDivisions(
  a: Pick<DivisionSummary, "leagueLevel" | "name">,
  b: Pick<DivisionSummary, "leagueLevel" | "name">,
): number {
  const la = a.leagueLevel ?? Number.POSITIVE_INFINITY;
  const lb = b.leagueLevel ?? Number.POSITIVE_INFINITY;
  if (la !== lb) return la < lb ? -1 : 1;
  return a.name.localeCompare(b.name, "de", { numeric: true, sensitivity: "base" });
}

export function sortDivisions<T extends Pick<DivisionSummary, "leagueLevel" | "name">>(divisions: readonly T[]): T[] {
  return [...divisions].sort(compareDivisions);
}

/** The divisions of a season: its tournaments of a team type. */
export function seasonDivisions<T extends { type: string }>(tournaments: readonly T[]): T[] {
  return tournaments.filter((t) => isLeagueDivisionType(t.type));
}

export interface LigenplanLevel<T> {
  /** `null`: the divisions without a level. */
  level: number | null;
  divisions: T[];
}

/** The divisions grouped by level, top first (`compareDivisions` order inside). */
export function ligenplanLevels<T extends Pick<DivisionSummary, "leagueLevel" | "name">>(
  divisions: readonly T[],
): LigenplanLevel<T>[] {
  const out: LigenplanLevel<T>[] = [];
  for (const d of sortDivisions(divisions)) {
    const level = d.leagueLevel ?? null;
    const last = out[out.length - 1];
    if (last && last.level === level) last.divisions.push(d);
    else out.push({ level, divisions: [d] });
  }
  return out;
}

export interface LigenplanNode<T> {
  division: T;
  children: LigenplanNode<T>[];
}

/**
 * The Ligenplan tree: roots are the divisions without a parent in the season
 * (a parent outside the given divisions counts as none), children under their
 * parent; siblings in `compareDivisions` order. A cycle (only possible through
 * hand-edited data) is broken: a division already placed is not placed again.
 */
export function ligenplanTree<T extends DivisionSummary>(divisions: readonly T[]): LigenplanNode<T>[] {
  const sorted = sortDivisions(divisions);
  const ids = new Set(sorted.map((d) => d.id));
  const childrenOf = new Map<string | null, T[]>();
  for (const d of sorted) {
    const parent = d.parentDivisionId && ids.has(d.parentDivisionId) && d.parentDivisionId !== d.id ? d.parentDivisionId : null;
    const list = childrenOf.get(parent) ?? [];
    list.push(d);
    childrenOf.set(parent, list);
  }
  const placed = new Set<string>();
  const build = (d: T): LigenplanNode<T> => {
    placed.add(d.id);
    const children = (childrenOf.get(d.id) ?? []).filter((c) => !placed.has(c.id)).map(build);
    return { division: d, children };
  };
  const roots = (childrenOf.get(null) ?? []).map(build);
  // Divisions only reachable through a cycle: shown as roots.
  for (const d of sorted) if (!placed.has(d.id)) roots.push(build(d));
  return roots;
}

/** The children of a division among `divisions` (`compareDivisions` order). */
export function childDivisions<T extends DivisionSummary>(divisions: readonly T[], parentId: string): T[] {
  return sortDivisions(divisions.filter((d) => d.parentDivisionId === parentId && d.id !== parentId));
}

/**
 * Why a division cannot have `parentId` as the division above, or null:
 * itself, a division outside the season, or one of its own descendants (a
 * cycle). `divisions` are the season's divisions as stored.
 */
export function parentDivisionProblem(
  divisions: readonly Pick<DivisionSummary, "id" | "parentDivisionId">[],
  divisionId: string,
  parentId: string | null,
): "PARENT_IS_SELF" | "PARENT_NOT_IN_SEASON" | "PARENT_IS_DESCENDANT" | null {
  if (parentId === null) return null;
  if (parentId === divisionId) return "PARENT_IS_SELF";
  const byId = new Map(divisions.map((d) => [d.id, d]));
  if (!byId.has(parentId)) return "PARENT_NOT_IN_SEASON";
  // Walk up from the proposed parent: reaching the division is a cycle.
  const seen = new Set<string>();
  let cur: string | null = parentId;
  while (cur !== null && !seen.has(cur)) {
    if (cur === divisionId) return "PARENT_IS_DESCENDANT";
    seen.add(cur);
    cur = byId.get(cur)?.parentDivisionId ?? null;
  }
  return null;
}

/** A division as the play-off rule reads it (`playoffDivisionIsDivision`). */
export interface PlayoffRuleRow {
  id: string;
  parentDivisionId: string | null;
  playoffDivisionId?: string | null;
  leagueLevel: number | null;
  relegationSlots: number | null;
  targetSize?: number | null;
  promotionPlayoff?: boolean;
  relegationPlayoff?: boolean;
}

/**
 * Whether a tournament named as a play-off division is a regular division of
 * the season (review finding 4 of Phase 2b): the rollover drops every
 * division named as a play-off division from the next season and reads only
 * its winners, so a play-off division stands outside the division tree — no
 * division above or below it, no play-off division, level, relegation places,
 * target size or play-off places of its own. Its promotion places are
 * allowed: they name its winners. Pure; the one definition of the settings
 * rule (`division-settings.ts`) and the rollover planner.
 */
export function playoffDivisionIsDivision(divisions: readonly PlayoffRuleRow[], p: PlayoffRuleRow): boolean {
  return (
    p.parentDivisionId !== null ||
    divisions.some((d) => d.parentDivisionId === p.id) ||
    Boolean(p.playoffDivisionId) ||
    p.leagueLevel !== null ||
    (p.relegationSlots ?? 0) > 0 ||
    (p.targetSize ?? null) !== null ||
    Boolean(p.promotionPlayoff) ||
    Boolean(p.relegationPlayoff)
  );
}
