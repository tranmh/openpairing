/**
 * The next stage while this one is still played: who would go where by the
 * table of this moment (docs/plans/live-preview-group-knockout-slips-stats.md).
 * Reads only; binding is the transfer alone. Loaded once per request.
 */
import { cache } from "react";
import { db } from "@/lib/db";
import { generateBracketFromPlayerIds } from "@/lib/knockout";
import { bracketView, type BracketView, type MatchViewGame, type MatchViewRound } from "@/lib/knockout/match-view";
import { nextPowerOf2 } from "@/lib/knockout/bracket";
import type { StartBracket } from "@/lib/knockout/split-start";
import { groupCountFromConfig, snakeGroupAssignment } from "@/lib/stages/groups";
import { isKnockoutSystem, isRoundRobinSystem } from "@/lib/tournament-types";
import { loadFollowUps, type FinalView, type FollowUpView } from "./load";
import { previewFinal, type FinalPreview } from "./preview";
import { compareGroups, type GroupComparison } from "./compare";
import { assignByRules, inRule, type Assignment, type PlacedEntrant } from "./rules";

const load = cache((tournamentId: string, publicView: boolean) => loadFollowUps(tournamentId, { publicView }));

export interface PlaceWay {
  /** Null: out. */
  name: string | null;
  bracket: StartBracket | null;
}

/** Who goes where now: by the rules, after the transfer as transferred. */
export function currentWays(view: Pick<FollowUpView, "entrants" | "rules" | "finals" | "transferred">): { assigned: Map<string, Assignment>; provisional: boolean } {
  if (view.finals.some((f) => f.filledAt)) return { assigned: new Map(Object.entries(view.transferred)), provisional: false };
  return { assigned: assignByRules(view.entrants, view.rules, view.finals.map((f) => f.id)), provisional: true };
}

/** Whether a rule sends anybody on: without one there is nothing to show. */
function named(view: FollowUpView): boolean {
  return view.finals.some((f) => f.filledAt || view.rules.some((r) => r.targetId === f.id));
}

export interface PlaceMarks {
  provisional: boolean;
  /** Per entrant after the transfer, else by the place in the table (from 1). */
  of: (id: string, place: number) => PlaceWay;
}

/** The ways on, for the rows of this tournament's own table. Null: no further stage. */
export const loadPlaceMarks = cache(async (tournamentId: string, publicView: boolean): Promise<PlaceMarks | null> => {
  if ((await countFinals(tournamentId)) === 0) return null;
  const view = await load(tournamentId, publicView);
  if (!view || !named(view)) return null;
  const { assigned, provisional } = currentWays(view);
  const withdrawn = new Set(view.entrants.filter((e) => e.withdrawn).map((e) => e.id));
  return {
    provisional,
    of: (id, place) => {
      // "The best of a place" depends on the other groups: only the whole table knows.
      const way = provisional && !view.rules.some((r) => r.best && inRule(r, place))
        ? assignByRules([{ id, name: "", group: null, place, rank: place, withdrawn: withdrawn.has(id) }], view.rules, view.finals.map((f) => f.id)).get(id)
        : assigned.get(id);
      return { name: view.finals.find((f) => f.id === way?.targetId)?.name ?? null, bracket: way?.bracket ?? null };
    },
  };
});

const countFinals = cache((tournamentId: string) => db.tournamentFollowUp.count({ where: { sourceId: tournamentId } }));

export interface LiveTable {
  /** A round under way has results the standings do not count yet. */
  ahead: boolean;
  team: boolean;
  groups: string[];
  rows: (PlacedEntrant & { way: PlaceWay })[];
}

export interface ComparisonView extends Omit<GroupComparison, "targetId"> {
  /** The stage the best go on to; empty: not published yet. */
  target: string | null;
  groups: string[];
  provisional: boolean;
}

/** The tables "best runners-up" of a grouped stage with such a rule, as things stand; none after the transfer. */
export async function loadGroupComparisons(tournamentId: string, publicView: boolean): Promise<ComparisonView[]> {
  if ((await countFinals(tournamentId)) === 0) return [];
  const view = await load(tournamentId, publicView);
  if (!view || view.groups.length < 2) return [];
  const provisional = !view.finals.some((f) => f.filledAt);
  return compareGroups(view.entrants, view.rules, view.finals.map((f) => f.id)).map(({ targetId, ...c }) => ({
    ...c,
    // After the transfer: who really went on.
    rows: provisional ? c.rows : c.rows.map((r) => ({ ...r, in: view.transferred[r.id]?.targetId === targetId, tied: false })),
    target: view.finals.find((f) => f.id === targetId)?.name ?? null,
    groups: view.groups,
    provisional: provisional && !view.finished,
  }));
}

/** The table of this moment with the ways on, while the stage is played. */
export async function loadLiveTable(tournamentId: string, publicView: boolean): Promise<LiveTable | null> {
  if ((await countFinals(tournamentId)) === 0) return null;
  const view = await load(tournamentId, publicView);
  if (!view || view.finished || view.entrants.length === 0 || !named(view)) return null;
  const { assigned, provisional } = currentWays(view);
  if (!provisional) return null;
  const under = { roundId: { in: (await db.round.findMany({ where: { tournamentId, status: { notIn: ["PENDING", "COMPLETED"] } }, select: { id: true } })).map((r) => r.id) } };
  const decided = { result: { not: "NOT_PLAYED" as const } };
  const ahead = view.team
    ? (await db.boardPairing.count({ where: { ...decided, teamPairing: under } })) > 0
    : (await db.pairing.count({ where: { ...decided, ...under, blackPlayerId: { not: null } } })) > 0;
  return {
    ahead,
    team: view.team,
    groups: view.groups,
    rows: view.entrants.map((e) => {
      const way = assigned.get(e.id);
      return { ...e, way: { name: view.finals.find((f) => f.id === way?.targetId)?.name ?? null, bracket: way?.bracket ?? null } };
    }),
  };
}

export interface ExpectedField {
  /** The stage before. */
  source: string;
  provisional: boolean;
  bracket: BracketView | null;
  /** No bracket: the entrants, per group where the stage has groups. */
  groups: { label: string | null; names: string[] }[];
}

/** Who would play in a further stage that has no round yet. Null: no such stage, or nobody known. */
export async function loadExpectedField(tournamentId: string, publicView: boolean): Promise<ExpectedField | null> {
  const link = await db.tournamentFollowUp.findUnique({
    where: { targetId: tournamentId },
    select: {
      sourceId: true,
      source: { select: { name: true, visibility: true } },
      target: { select: { koThirdPlaceMatch: true, koGrandFinalMode: true, koDropTogether: true, stages: { select: { config: true, groups: { orderBy: { index: "asc" }, select: { label: true } } } } } },
    },
  });
  if (!link || (publicView && link.source.visibility !== "PUBLISHED")) return null;
  const view = await load(link.sourceId, publicView);
  const final = view?.finals.find((f) => f.id === tournamentId);
  if (!view || !final || final.started) return null;
  const { assigned, provisional } = currentWays(view);
  const field = previewFinal(final, view.entrants, assigned);
  if (field.entrants.length === 0) return null;
  const source = link.source.name;
  if (isKnockoutSystem(final.type)) return { source, provisional, bracket: expectedBracket(final, field, link.target), groups: [] };
  const names = field.entrants.map((e) => e.name);
  const stage = link.target.stages.length === 1 ? link.target.stages[0] : null;
  const count = isRoundRobinSystem(final.type) && stage ? groupCountFromConfig(stage.config) : 0;
  if (count < 2 || names.length < count) return { source, provisional, bracket: null, groups: [{ label: null, names }] };
  const group = snakeGroupAssignment(names.length, count);
  return {
    source,
    provisional,
    bracket: null,
    groups: Array.from({ length: count }, (_, g) => ({ label: stage!.groups[g]?.label ?? String(g + 1), names: names.filter((_n, i) => group[i] === g) })),
  };
}

/** The bracket as its first round will be paired from this field. */
export function expectedBracket(
  final: Pick<FinalView, "doubleElimination">,
  field: FinalPreview,
  settings: { koThirdPlaceMatch: boolean; koGrandFinalMode: "SINGLE_FINAL" | "BRACKET_RESET" | null; koDropTogether: boolean },
): BracketView | null {
  const upper = field.split ? field.entrants.filter((e) => field.split!.upper.has(e.id)) : field.entrants;
  const lower = field.split ? field.entrants.filter((e) => field.split!.lower.has(e.id)) : [];
  if (upper.length < 2 || (field.split && lower.length < 2)) return null;
  const rounds: MatchViewRound[] = [round("WINNER", 1, upper), ...(field.split ? [round("LOSER", 2, lower)] : [])];
  return bracketView(rounds, {
    koTotalRounds: Math.max(1, Math.log2(nextPowerOf2(upper.length))),
    doubleElimination: final.doubleElimination,
    grandFinalMode: settings.koGrandFinalMode,
    thirdPlaceMatch: settings.koThirdPlaceMatch,
    dropTogether: settings.koDropTogether,
  });
}

function round(koBracketType: "WINNER" | "LOSER", roundNumber: number, seeded: readonly PlacedEntrant[]): MatchViewRound {
  const byId = new Map(seeded.map((e) => [e.id, { id: e.id, name: e.name, seed: 0 }]));
  const slots = generateBracketFromPlayerIds(seeded.map((e) => e.id));
  const games: MatchViewGame[] = [];
  for (let i = 0; i < slots.length; i += 2) {
    const [a, b] = [slots[i], slots[i + 1]].map((s) => (s?.playerId ? byId.get(s.playerId)! : null));
    if (!a && !b) continue;
    games.push({ id: `${koBracketType}-${i}`, boardNumber: i / 2 + 1, result: a && b ? "NOT_PLAYED" : "BYE", koBracketSlot: i / 2 + 1, koMatchNumber: 1, white: a ?? b, black: a ? b : null });
  }
  return { roundNumber, status: "PAIRED", koBracketType, koRoundIndex: 0, koTiebreakStage: null, koParentRoundNumber: null, koManualResolutions: null, games };
}
