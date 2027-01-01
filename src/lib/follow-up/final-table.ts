/**
 * The final table of a tournament in several stages
 * (docs/plans/one-tournament-stages-weights-profile.md, 1.2): the finals in
 * the order of the places they play for, each by its own result, and who went
 * no further by the place in the stage they left. Every entrant once, at any
 * moment; provisional until the last stage is over.
 */
import { cache } from "react";
import { db } from "@/lib/db";
import { isTeamTournament } from "@/lib/tournament-types";
import { loadStageLinks } from "./links";
import { loadFollowUps, type FollowUpView } from "./load";

/** One stage as the table reads it. */
export interface StageResult {
  id: string;
  name: string;
  /** Best first. `rank`: shared by entrants the stage does not separate; `place`: in the group, else in the table. */
  entrants: { id: string; name: string; rank: number; place: number | null; group: number | null; score?: number; points?: number; possible?: number }[];
  /** The further stages and who went there: own entrant id → id there. */
  next: { stageId: string; entrants: Record<string, string> }[];
  over: boolean;
}

export interface FinalRow {
  /** Equal for entrants no stage separates. */
  place: number;
  name: string;
  /** The last stage reached and the entrant's row there. */
  stageId: string;
  stageName: string;
  entrantId: string;
  score: number | null;
}

interface Ranked extends Omit<FinalRow, "place"> {
  /** Equal key = not separated. */
  tie: string;
}

/** The table from the first stage on. Pure. */
export function buildFinalTable(stages: ReadonlyMap<string, StageResult>, firstId: string): FinalRow[] {
  const ranked = (stageId: string): { rows: Ranked[]; covers: ReadonlySet<string> } => {
    const stage = stages.get(stageId);
    if (!stage) return { rows: [], covers: new Set() };
    const ratio = (e: StageResult["entrants"][number]) => (e.possible ? (e.points ?? 0) / e.possible : 0);
    const grouped = stage.entrants.some((e) => e.group !== null);
    // Groups never played each other: by place, then by points of the possible ones.
    const own = grouped ? [...stage.entrants].sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || ratio(b) - ratio(a)) : stage.entrants;
    const order = new Map(own.map((e, i) => [e.id, i]));
    const tieOf = (e: StageResult["entrants"][number]) => (grouped ? `${e.place}/${ratio(e).toFixed(6)}` : String(e.rank));
    const gone = new Set<string>();
    /** Replaced in a final: behind everybody who played it. */
    const replaced = new Map<string, number>();
    const blocks: { from: number; rows: Ranked[] }[] = [];
    for (const next of stage.next) {
      const { rows, covers } = ranked(next.stageId);
      if (rows.length === 0) continue;
      const from = Object.entries(next.entrants).filter(([, id]) => covers.has(id)).map(([id]) => id);
      for (const id of from) gone.add(id);
      const first = Math.min(own.length, ...Object.keys(next.entrants).map((id) => order.get(id) ?? own.length));
      for (const [id, there] of Object.entries(next.entrants)) if (!covers.has(there)) replaced.set(id, first);
      blocks.push({ from: first, rows });
    }
    for (const e of own) {
      if (gone.has(e.id)) continue;
      blocks.push({ from: replaced.get(e.id) ?? order.get(e.id)!, rows: [{ name: e.name, stageId, stageName: stage.name, entrantId: e.id, score: e.score ?? null, tie: `${stageId}/${tieOf(e)}` }] });
    }
    return { rows: blocks.sort((a, b) => a.from - b.from).flatMap((b) => b.rows), covers: new Set(own.map((e) => e.id)) };
  };
  const { rows } = ranked(firstId);
  let place = 0;
  return rows.map(({ tie, ...row }, i) => {
    if (i === 0 || rows[i - 1].tie !== tie) place = i + 1;
    return { place, ...row };
  });
}

export interface FinalTable {
  team: boolean;
  rows: FinalRow[];
  /** A stage is still to be played. */
  provisional: boolean;
  stages: { id: string; name: string; over: boolean }[];
}

/** Null: a tournament of one stage. `publicView`: published stages, held results left open. */
export const loadFinalTable = cache(async (tournamentId: string, publicView: boolean): Promise<FinalTable | null> => {
  const links = await loadStageLinks(tournamentId, publicView);
  if (links.length < 2) return null;
  const rows = await db.tournamentFollowUp.findMany({ where: { targetId: { in: links.map((l) => l.id) } }, select: { sourceId: true, targetId: true, entrants: true }, orderBy: { number: "asc" } });
  const type = (await db.tournament.findUniqueOrThrow({ where: { id: links[0].id }, select: { type: true } })).type;
  const stages = new Map<string, StageResult>();
  for (const link of links) {
    const view = await loadFollowUps(link.id, { publicView });
    stages.set(link.id, {
      id: link.id,
      name: link.name,
      entrants: view && view.entrants.length > 0 ? view.entrants : await fieldOf(link.id, view),
      next: rows.filter((r) => r.sourceId === link.id).map((r) => ({ stageId: r.targetId, entrants: r.entrants as Record<string, string> })),
      over: link.status === "COMPLETED",
    });
  }
  return {
    team: isTeamTournament(type),
    rows: buildFinalTable(stages, links[0].id),
    provisional: links.some((l) => l.status !== "COMPLETED"),
    stages: links.map((l) => ({ id: l.id, name: l.name, over: l.status === "COMPLETED" })),
  };
});

/** Before the first result: the starting list. */
async function fieldOf(tournamentId: string, view: FollowUpView | null): Promise<StageResult["entrants"]> {
  const query = { where: { tournamentId, active: true }, orderBy: { startingRank: "asc" as const }, select: { id: true, name: true } };
  const field = view?.team ? await db.team.findMany(query) : await db.player.findMany(query);
  return field.map((e, i) => ({ ...e, rank: i + 1, place: i + 1, group: null }));
}
