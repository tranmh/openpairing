/**
 * Pure decisions of the season screens (season-panel.tsx,
 * rollover-dialog.tsx): the division rows of the Ligenplan, the parent
 * choices of a division, the rollover plan as the dialog shows it.
 */
import { ligenplanLevels, parentDivisionProblem, type DivisionSummary } from "@/lib/league/season";
import type {
  RolloverPlacementInput,
  RolloverPlan,
  RolloverRefusal,
  RolloverReprieve,
  RolloverSubstitution,
  RolloverTeamPlan,
} from "@/lib/league/rollover";

export interface SeasonDivision extends DivisionSummary {
  status: string;
  teamCount: number;
}

/** The divisions grouped by level for the Ligenplan, with each one's parent name. */
export function ligenplanRows(divisions: readonly SeasonDivision[]) {
  const byId = new Map(divisions.map((d) => [d.id, d]));
  return ligenplanLevels(divisions).map((level) => ({
    level: level.level,
    divisions: level.divisions.map((d) => ({
      ...d,
      parentName: d.parentDivisionId ? (byId.get(d.parentDivisionId)?.name ?? null) : null,
    })),
  }));
}

/** The divisions a division may name as the one above it (not itself, not one below it). */
export function parentChoices(divisions: readonly SeasonDivision[], divisionId: string) {
  return divisions.filter((d) => parentDivisionProblem(divisions, divisionId, d.id) === null);
}

/** The plan's teams that change division, per division of the next season. */
export function planMovements(plan: RolloverPlan) {
  return plan.divisions.map((d) => ({
    sourceId: d.sourceId,
    name: d.name,
    sizeBefore: d.sizeBefore,
    sizeAfter: d.sizeAfter,
    arriving: d.teams.filter((t) => t.movement === "PROMOTED" || t.movement === "RELEGATED" || t.movement === "PLACED"),
    staying: d.teams.filter((t) => t.movement === "STAYS").length,
  }));
}

/**
 * The review list of the dialog (league WTO port, phase 6): per division of
 * the next season its size against its target and relegation count, and
 * every team that plays there; then the teams leaving the season. Each team
 * with the division the proposal gives it (`proposed`, null = it leaves) and
 * the one it ends up in (`current`).
 */
export function placementRows(plan: RolloverPlan) {
  const row = (t: RolloverTeamPlan) => ({
    id: t.id,
    name: t.name,
    movement: t.movement,
    withdrawn: t.withdrawn === true,
    from: t.fromDivisionId,
    proposed: t.proposedMovement !== undefined ? (t.proposedDivisionId ?? null) : t.toDivisionId,
    current: t.toDivisionId,
  });
  return {
    divisions: plan.divisions.map((d) => ({
      sourceId: d.sourceId,
      name: d.name,
      sizeBefore: d.sizeBefore,
      sizeAfter: d.sizeAfter,
      targetSize: d.targetSize ?? null,
      /** Off target: above (`over`) or below (`under`) it. */
      sizeState: !d.targetSize || d.sizeAfter === d.targetSize ? ("ok" as const) : d.sizeAfter > d.targetSize ? ("over" as const) : ("under" as const),
      relegationNominal: d.relegationNominal,
      relegationCount: d.relegationCount,
      externalIn: d.externalIn,
      teams: d.teams.map(row),
    })),
    leaving: plan.leaving.map(row),
  };
}

/** The select value of a placement: a division id, or `OUT` for "does not enter". */
export const PLACEMENT_OUT = "__out";

/**
 * The placements after the director picked `value` for a team: picking the
 * proposal again removes the override; anything else replaces it.
 */
export function withPlacement(
  placements: readonly RolloverPlacementInput[],
  team: { id: string; proposed: string | null },
  value: string,
): RolloverPlacementInput[] {
  const divisionId = value === PLACEMENT_OUT ? null : value;
  const rest = placements.filter((p) => p.teamId !== team.id);
  return divisionId === team.proposed ? rest : [...rest, { teamId: team.id, divisionId }];
}

/** The undecided ties the director can settle in the review: the refusal with its tied teams. */
export function tieDecisionRequests(refusals: readonly RolloverRefusal[]) {
  return refusals.filter((r) => r.code === "ZONE_UNDECIDED" && r.divisionId && (r.choices?.length ?? 0) > 1);
}

/** The tie decisions after the director placed `teamId` first of the remaining tied teams of `divisionId`. */
export function withTieDecision(
  decisions: Readonly<Record<string, readonly string[]>>,
  divisionId: string,
  teamId: string,
): Record<string, string[]> {
  const list = (decisions[divisionId] ?? []).filter((id) => id !== teamId);
  return { ...Object.fromEntries(Object.entries(decisions).map(([k, v]) => [k, [...v]])), [divisionId]: [...list, teamId] };
}

/** A reprieve's text key and params (`leagueRollover.reprieve.*`, SVW WTO § 11 (4)). */
export function reprieveText(r: RolloverReprieve): { key: string; params: Record<string, string> } {
  const params: Record<string, string> = { by: r.byTeam, from: r.fromDivision };
  if (r.division) params.division = r.division;
  if (r.team) params.team = r.team;
  if (!r.divisionId) return { key: "reprieve.outside", params };
  if (!r.team) return { key: "reprieve.noTeam", params };
  return { key: r.declined ? "reprieve.declined" : "reprieve.kept", params };
}

/** The teams a reduction kept up (or that waived it): the director may tick "waives staying" for each. */
export function reprieveChoices(plan: RolloverPlan, declined: readonly string[]) {
  const seen = new Set<string>();
  const out: { id: string; name: string; division: string; declined: boolean }[] = [];
  for (const r of plan.reprieves) {
    if (!r.teamId || seen.has(r.teamId)) continue;
    seen.add(r.teamId);
    out.push({ id: r.teamId, name: r.team ?? r.teamId, division: r.division ?? "", declined: declined.includes(r.teamId) });
  }
  return out;
}

/** The refusals that name a team's relegation target (the dialog offers a select for each). */
export function relegationTargetRequests(refusals: readonly RolloverRefusal[]) {
  return refusals.filter((r) => r.code === "RELEGATION_TARGET_NEEDED" || r.code === "RELEGATION_TARGET_INVALID");
}

/** The refusal's params as next-intl values (strings and numbers only). */
export function refusalParams(refusal: RolloverRefusal): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(refusal.params)) {
    if (typeof v === "string" || typeof v === "number") out[k] = v;
  }
  return out;
}

/**
 * The teams the director may enter a promotion waiver for: every team the
 * plan moves up (into the division above, or out of the top division), and
 * the ones already waived (they stay now), in division order.
 */
export function promotionChoices(plan: RolloverPlan, declined: readonly string[]) {
  const divisionName = new Map(plan.divisions.map((d) => [d.sourceId, d.name]));
  const all = [...plan.divisions.flatMap((d) => d.teams), ...plan.leaving];
  const seen = new Set<string>();
  const out: { id: string; name: string; division: string; declined: boolean }[] = [];
  for (const team of all) {
    const up = team.movement === "PROMOTED" || team.movement === "LEAVES_UP";
    const waived = declined.includes(team.id);
    if ((!up && !waived) || seen.has(team.id)) continue;
    seen.add(team.id);
    out.push({ id: team.id, name: team.name, division: divisionName.get(team.fromDivisionId) ?? "", declined: waived });
  }
  const order = new Map(plan.divisions.map((d, i) => [d.name, i]));
  return out.sort((a, b) => (order.get(a.division) ?? 0) - (order.get(b.division) ?? 0) || a.name.localeCompare(b.name));
}

/** A substitution's text key and its params (`leagueRollover.substitution.*`). */
export function substitutionText(sub: RolloverSubstitution): { key: string; params: Record<string, string> } {
  const params: Record<string, string> = { team: sub.team, division: sub.division };
  if (sub.other) params.other = sub.other;
  if (sub.target) params.target = sub.target;
  if (sub.substitute) params.substitute = sub.substitute;
  // § 11 (4) S. 2: the place closed by a reduction of the division above, not left free.
  const reduced = (sub.reprieves ?? []).some((r) => !r.declined);
  const outcome = sub.substitute ? "" : reduced ? "Reprieve" : "NoSubstitute";
  return { key: `substitution.${sub.reason}${outcome}`, params };
}
