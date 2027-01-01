/**
 * Place and points of a profile's tournaments
 * (docs/plans/one-tournament-stages-weights-profile.md, 5.2): the place of a
 * finished tournament as its public tables give it (the final table of one in
 * several stages), the points as the player's card adds them up.
 */
import { db } from "@/lib/db";
import { loadFinalTable } from "@/lib/follow-up/final-table";
import { loadPlayerStages } from "@/lib/follow-up/player-stages";
import { loadPlayerCard } from "@/lib/player-card";
import { loadFinalRanking } from "@/lib/stages/final-ranking";
import { isStageError } from "@/lib/stages/types";
import type { AggregatedTournament } from "./aggregate";

export interface FinalPlace {
  place: number;
  total: number;
  /** The place is the one in this group. */
  group: string | null;
  /** The place is the team's. */
  team: boolean;
}

export interface TournamentOutcome {
  /** Null: still running, or not in the final table. */
  place: FinalPlace | null;
  points: number | null;
}

export async function loadOutcome(entry: Pick<AggregatedTournament, "tournamentId" | "playerId" | "completed" | "movedOut">): Promise<TournamentOutcome> {
  const [place, card] = await Promise.all([
    entry.completed && !entry.movedOut ? loadFinalPlace(entry.tournamentId, entry.playerId) : null,
    loadPlayerCard(entry.tournamentId, entry.playerId, { publicView: true }),
  ]);
  return { place, points: card?.points ?? null };
}

async function loadFinalPlace(tournamentId: string, playerId: string): Promise<FinalPlace | null> {
  const table = await loadFinalTable(tournamentId, true);
  if (table) {
    const rows = (await loadPlayerStages(tournamentId, playerId, true)).map((s) => s.playerId);
    const own = new Set(table.team ? await teamsOf(rows) : rows);
    const row = table.rows.find((r) => own.has(r.entrantId));
    return row && !table.provisional ? { place: row.place, total: table.rows.length, group: null, team: table.team } : null;
  }
  try {
    const ranking = await loadFinalRanking(await db.tournament.findUniqueOrThrow({ where: { id: tournamentId } }), db, { publicView: true });
    const team = ranking.kind === "team";
    const own = new Set(team ? await teamsOf([playerId]) : [playerId]);
    const row = ranking.entries.find((e) => own.has(e.entrantId));
    // A single stage stays open when its tournament finishes: the tournament's status (checked by the caller) decides.
    if (!row || (ranking.multiStage && ranking.status !== "FINAL")) return null;
    // Groups never played each other: the place is the one in the group.
    const grouped = !ranking.multiStage && row.groupIndex != null;
    const table = grouped ? ranking.entries.filter((e) => e.groupIndex === row.groupIndex) : ranking.entries;
    return { place: grouped ? 1 + table.filter((e) => e.rank < row.rank).length : row.rank, total: table.length, group: grouped ? (row.groupLabel ?? null) : null, team };
  } catch (err) {
    if (!isStageError(err)) throw err;
    return null;
  }
}

async function teamsOf(playerIds: readonly string[]): Promise<string[]> {
  const rows = await db.teamMember.findMany({ where: { playerId: { in: [...playerIds] } }, select: { teamId: true } });
  return rows.map((r) => r.teamId);
}
