/**
 * The further stages as the create wizard collects them
 * (docs/plans/one-tournament-stages-weights-profile.md, 3): what is wrong or
 * unlikely in them, and the requests that write them once the tournament
 * exists. Pure.
 */
import { checkRules, type PlaceRule } from "@/lib/follow-up/rules";
import { canHaveStageGroups, isRoundRobinSystem, isSwissSystem, isSystem, isTeamTournament } from "@/lib/tournament-types";
import type { TournamentFormValues } from "@/lib/validations/tournament";

export interface WizardStage {
  /** Stands for the stage's id until it exists; the rules name it. */
  key: string;
  name: string;
  type: TournamentFormValues["type"];
  doubleElimination: boolean;
  rounds: number;
}

export interface StagePlan {
  /** Groups of the first stage; 1 = none. */
  groups: number;
  /** A Swiss: how the field is split. By hand only once there are players. */
  groupMode: "MIXED" | "STRENGTH";
  stages: WizardStage[];
  rules: PlaceRule[];
}

export const NO_STAGES: StagePlan = { groups: 1, groupMode: "MIXED", stages: [], rules: [] };
export const MAX_GROUPS = 26;

/** A 1-against-1 match has no stages. */
export const offersStages = (v: Pick<TournamentFormValues, "isMatch">): boolean => !v.isMatch;
/** Not in a round robin paired by hand: it has no schedule to split. */
export const offersGroups = (v: Pick<TournamentFormValues, "type" | "rrMode">): boolean => canHaveStageGroups(v.type) && !(isRoundRobinSystem(v.type) && v.rrMode === "manual");

/** The plan that fits the tournament: none for a match, no groups where there are none, no stage of the other kind. */
export function planFor(v: Pick<TournamentFormValues, "type" | "isMatch" | "rrMode">, plan: StagePlan): StagePlan {
  if (!offersStages(v)) return NO_STAGES;
  const stages = plan.stages.filter((s) => isTeamTournament(s.type) === isTeamTournament(v.type));
  const kept = new Set(stages.map((s) => s.key));
  return { groups: offersGroups(v) ? plan.groups : 1, groupMode: plan.groupMode, stages, rules: plan.rules.filter((r) => r.targetId === null || kept.has(r.targetId)) };
}

export const needsRounds = (type: WizardStage["type"]): boolean => isSwissSystem(type);

/** The places a table has: of the expected field, else the highest place a rule names. */
export function planPlaces(plan: StagePlan, expected: number | null): number {
  const named = Math.max(1, ...plan.rules.flatMap((r) => [r.from, r.to ?? r.from]));
  return expected ? Math.max(named, Math.ceil(expected / Math.max(1, plan.groups))) : named;
}

export type WizardStep = "basics" | "type" | "scoring" | "registration";
export interface WizardIssue {
  step: WizardStep;
  key: "stageName" | "ruleRange" | "overlap" | "groupRange" | "stageUnused" | "tooManyRounds" | "groupsTooSmall" | "maxBelowPlaces" | "deadlineAfterStart";
  params?: Record<string, string | number>;
  /** True: it cannot be created like this. False: possible, but probably not meant. */
  blocking: boolean;
}

/** What contradicts itself beyond a single field. `expected`: the number of participants, if stated. */
export function wizardIssues(v: TournamentFormValues, given: StagePlan, expected: number | null): WizardIssue[] {
  const plan = planFor(v, given);
  const issues: WizardIssue[] = [];
  const add = (step: WizardStep, key: WizardIssue["key"], blocking: boolean, params?: WizardIssue["params"]) => issues.push({ step, key, blocking, ...(params ? { params } : {}) });

  const groupsFit = Number.isInteger(plan.groups) && plan.groups >= 1 && plan.groups <= MAX_GROUPS;
  if (!groupsFit) add("type", "groupRange", true);
  if (plan.stages.some((s) => !s.name.trim())) add("type", "stageName", true);
  const inRange = plan.rules.every((r) => r.from >= 1 && (r.to === null || r.to >= r.from) && (r.best == null || r.best >= 1));
  if (!inRange) add("type", "ruleRange", true);
  else if (plan.stages.length > 0) {
    for (const p of checkRules(plan.rules, planPlaces(plan, expected), plan.stages.map((s) => s.key))) {
      add("type", "overlap", true, { places: p.from === p.to ? String(p.from) : `${p.from}–${p.to}` });
    }
  }
  for (const s of plan.stages) if (s.name.trim() && !plan.rules.some((r) => r.targetId === s.key)) add("type", "stageUnused", false, { stage: s.name });

  const groups = groupsFit ? plan.groups : 1;
  if (expected && groups > 1 && expected < groups * 2) add("type", "groupsTooSmall", false, { players: expected, groups });
  else if (expected && expected >= 2 && isSystem(v.type, "SWISS", "SWISS_TEAM")) {
    // The smallest group decides; an odd one plays one round more, each with a bye.
    const players = Math.floor(expected / groups);
    const max = players % 2 === 0 ? players - 1 : players;
    if (v.rounds > max) add("type", "tooManyRounds", false, { players, max, rounds: v.rounds });
  }

  if (v.registrationOpen) {
    const places = plan.stages.length > 0 && inRange ? planPlaces(plan, null) * groups : 0;
    if (v.registrationMaxPlayers && !isTeamTournament(v.type) && places > v.registrationMaxPlayers) add("registration", "maxBelowPlaces", false, { max: v.registrationMaxPlayers, places });
    if (v.registrationDeadline && v.dateFrom && v.registrationDeadline.slice(0, 10) > v.dateFrom) add("registration", "deadlineAfterStart", false);
  }
  return issues;
}

/** What `POST …/follow-ups` is sent for a stage. */
export function stageBody(s: WizardStage) {
  return { name: s.name.trim(), type: s.type, ...(needsRounds(s.type) ? { rounds: s.rounds } : {}), ...(s.doubleElimination && isSystem(s.type, "KNOCKOUT") ? { doubleElimination: true } : {}) };
}

/** The rules with the ids the stages got. */
export function rulesWithIds(rules: readonly PlaceRule[], ids: ReadonlyMap<string, string>): PlaceRule[] {
  return rules.flatMap((r) => (r.targetId === null ? [r] : ids.has(r.targetId) ? [{ ...r, targetId: ids.get(r.targetId)! }] : []));
}
