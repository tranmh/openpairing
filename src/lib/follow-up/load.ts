/** What the "Stages" page shows: the table of the stage, the rules, and the further stages. */
import { readSwissGroups, type GroupedPlayer, type SwissGroupMode } from "@/lib/swiss-groups/assign";
import { loadSwissField } from "@/lib/swiss-groups/round";
import { db } from "@/lib/db";
import { readStartBracket } from "@/lib/knockout/split-start";
import { ensureImplicitStage } from "@/lib/stages/ensure-stage";
import { loadStageContext } from "@/lib/stages/active-stage";
import { groupCountFromConfig } from "@/lib/stages/groups";
import { getStageEngine } from "@/lib/stages/registry";
import { isStageError, type StageRanking } from "@/lib/stages/types";
import { slotEntrantId } from "@/lib/stages/slot-entrant";
import { canHaveStageGroups, isSystem, isTeamTournament } from "@/lib/tournament-types";
import type { TournamentType } from "@/generated/prisma/client";
import { shortStageName } from "./links";
import { loadRelativeScores } from "./relative";
import type { Assignment, PlacedEntrant, PlaceRule } from "./rules";

export interface FinalView {
  id: string;
  /** Deleting a tournament names it by its address. */
  slug: string;
  name: string;
  type: TournamentType;
  isMatch?: boolean;
  /** A round exists: no more changes from here. */
  started: boolean;
  filledAt: string | null;
  doubleElimination: boolean;
  allUpper: boolean;
  upper: number | null;
  lower: number | null;
}

export interface FollowUpView {
  team: boolean;
  /** Every planned round is completed. */
  finished: boolean;
  /** Round robin and individual Swiss: groups can be set until round 1 is paired. */
  groupSetting: {
    stageId: string;
    pairingSystem: string;
    count: number;
    editable: boolean;
    /** A Swiss: how the field is split, for the preview. */
    swiss?: { mode: SwissGroupMode; rounds: number; field: (GroupedPlayer & { name: string })[] };
  } | null;
  groups: string[];
  /** The places a rule can name: the largest group, else the field. */
  places: number;
  entrants: PlacedEntrant[];
  rules: PlaceRule[];
  finals: FinalView[];
  /** The last transfer; empty before the first. */
  transferred: Record<string, Assignment>;
}

/** The table of a stage as places 1, 2, 3 … per group. */
export function placeEntrants(ranking: StageRanking, names: ReadonlyMap<string, string>): { groups: string[]; entrants: PlacedEntrant[] } {
  const groups = [...new Map(ranking.filter((e) => e.groupIndex != null).map((e) => [e.groupIndex!, e.groupLabel ?? ""])).entries()].sort(([a], [b]) => a - b);
  const grouped = groups.length > 0;
  const next = new Map<number | null, number>();
  const entrants = [...ranking]
    .sort((a, b) => a.rank - b.rank)
    .flatMap((e) => {
      const id = slotEntrantId(e);
      if (id === null) return [];
      const group = e.groupIndex ?? null;
      const inTable = !e.outsideGroups && (!grouped || group !== null);
      const place = inTable ? (next.get(group) ?? 0) + 1 : null;
      if (place !== null) next.set(group, place);
      return [{ id, name: names.get(id) ?? "", group, place, rank: e.rank, score: e.score, tiebreaks: e.tiebreaks, withdrawn: e.withdrawn === true }];
    });
  return { groups: groups.map(([, label]) => label), entrants };
}

/** `publicView`: captain results held back stay open. The table counts the results of the round under way too. */
export async function loadFollowUps(tournamentId: string, options: { publicView?: boolean } = {}): Promise<FollowUpView | null> {
  const tournament = await db.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament) return null;
  await ensureImplicitStage(tournament);
  const team = isTeamTournament(tournament.type);
  const [stages, plan, links, rounds, field] = await Promise.all([
    db.stage.findMany({ where: { tournamentId }, orderBy: { index: "asc" } }),
    db.tournamentFollowUpPlan.findUnique({ where: { tournamentId } }),
    db.tournamentFollowUp.findMany({
      where: { sourceId: tournamentId },
      orderBy: [{ position: "asc" }, { id: "asc" }],
      include: {
        target: {
          select: {
            id: true,
            publicSlug: true,
            name: true,
            visibility: true,
            type: true,
            isMatch: true,
            koBracketFormat: true,
            koAllStartUpper: true,
            koUpperStartCount: true,
            koLowerStartCount: true,
            players: { select: { id: true, koBracket: true } },
            _count: { select: { roundsList: { where: { status: { not: "PENDING" } } } } },
          },
        },
      },
    }),
    db.round.count({ where: { tournamentId, status: { not: "PENDING" } } }),
    team
      ? db.team.findMany({ where: { tournamentId }, select: { id: true, name: true, active: true } })
      : db.player.findMany({ where: { tournamentId }, select: { id: true, name: true, active: true } }),
  ]);

  const stage = stages[stages.length - 1];
  let ranking: StageRanking = [];
  let complete = false;
  if (stage && rounds > 0) {
    const ctx = { ...(await loadStageContext(tournament, stage)), ...(options.publicView ? { publicView: true } : {}) };
    const engine = getStageEngine(stage.pairingSystem);
    try {
      complete = tournament.status === "COMPLETED" || (await engine.isComplete(ctx));
      ranking = await engine.rankStage(complete ? ctx : { ...ctx, live: true });
    } catch (err) {
      if (!isStageError(err)) throw err;
    }
  }
  const active = new Map(field.map((e) => [e.id, e.active]));
  // A team's ranking entry has no withdrawal of its own.
  const placed = placeEntrants(ranking.map((e) => (active.get(slotEntrantId(e) ?? "") === false ? { ...e, withdrawn: true } : e)), new Map(field.map((e) => [e.id, e.name])));

  // Groups are compared by what was scored of what was possible.
  if (placed.groups.length > 1) {
    const relative = await loadRelativeScores(tournament, stage, !complete);
    placed.entrants = placed.entrants.map((e) => ({ ...e, points: 0, possible: 0, ...relative.get(e.id) }));
  }

  const groupable = stages.length === 1 && canHaveStageGroups(stage.pairingSystem);
  const count = groupable ? groupCountFromConfig(stage.config) : 0;
  const perGroup = Math.max(0, ...placed.groups.map((_, g) => placed.entrants.filter((e) => e.group === g).length));
  const activeCount = field.filter((e) => e.active).length;
  const transferred: Record<string, Assignment> = {};
  for (const link of links) {
    const bracketOf = new Map(link.target.players.map((p) => [p.id, readStartBracket(p.koBracket)]));
    for (const [from, to] of Object.entries(link.entrants as Record<string, string>)) transferred[from] = { targetId: link.targetId, bracket: bracketOf.get(to) ?? null };
  }

  return {
    team,
    finished: complete,
    groupSetting:
      groupable
        ? {
            stageId: stage.id,
            pairingSystem: stage.pairingSystem,
            count: Math.max(1, count),
            editable: rounds === 0 && tournament.status === "SETUP",
            ...(isSystem(stage.pairingSystem, "SWISS")
              ? { swiss: { mode: readSwissGroups(stage.config)?.mode ?? "STRENGTH", rounds: tournament.rounds, field: rounds === 0 ? await loadSwissField(tournament) : [] } }
              : {}),
          }
        : null,
    groups: placed.groups,
    places: placed.groups.length > 0 ? perGroup : placed.entrants.length > 0 ? placed.entrants.length : count > 1 ? Math.ceil(activeCount / count) : activeCount,
    entrants: placed.entrants,
    rules: (plan?.rules as unknown as PlaceRule[] | undefined) ?? [],
    finals: links.map((l) => ({
      id: l.targetId,
      slug: l.target.publicSlug ?? "",
      // The name of a stage not published yet stays with the director.
      name: options.publicView && l.target.visibility !== "PUBLISHED" ? "" : shortStageName(l.target.name, tournament.name),
      type: l.target.type,
      isMatch: l.target.isMatch,
      started: l.target._count.roundsList > 0,
      filledAt: l.filledAt?.toISOString() ?? null,
      doubleElimination: l.target.koBracketFormat === "DOUBLE_ELIMINATION",
      allUpper: l.target.koAllStartUpper,
      upper: l.target.koUpperStartCount,
      lower: l.target.koLowerStartCount,
    })),
    transferred,
  };
}
