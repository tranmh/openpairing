/**
 * Teams short of boards (final review, finding 12).
 *
 * A team whose active members cannot staff every board is paired anyway by
 * all three team systems: each board it cannot staff is lost by forfeit
 * (`buildMatchBoards`). A Swiss / round-robin team without any active player
 * is not paired (a knockout team keeps its bracket slot and loses every
 * board). Neither blocks the next round; the readiness GET names the teams
 * as notices with the ways out (add a reserve, reinstate a member).
 */
import type { StagePairingSystem, TournamentStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { BlockInstance } from "@/lib/blocks/response";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { hasSeatableMember, missingBoards } from "@/lib/pairing/team-board-generator";
import { isKnockoutSystem, isTeamSystem } from "@/lib/tournament-types";

export interface RosterTeam {
  id: string;
  name: string;
  active: boolean;
  members: readonly { boardNumber: number; player: { active: boolean } }[];
}

export interface ShortTeamReport {
  /** Paired with each missing board lost by forfeit. */
  short: { id: string; name: string; missingBoards: number }[];
  /** Not paired: no active player (Swiss / round-robin team only). */
  empty: { id: string; name: string }[];
}

/** Which active teams cannot staff every board, and which cannot seat anyone. */
export function shortTeamReport(
  teams: readonly RosterTeam[],
  boardCount: number,
  system: StagePairingSystem,
): ShortTeamReport {
  const report: ShortTeamReport = { short: [], empty: [] };
  const knockout = isKnockoutSystem(system);
  for (const team of teams) {
    if (!team.active) continue;
    const lineup = team.members.map((m) => ({ boardNumber: m.boardNumber, active: m.player.active }));
    const missing = missingBoards(lineup, boardCount);
    if (missing === 0) continue;
    if (!knockout && !hasSeatableMember(lineup)) report.empty.push({ id: team.id, name: team.name });
    else report.short.push({ id: team.id, name: team.name, missingBoards: missing });
  }
  return report;
}

/** The readiness notices of a report: `teams` names them in the answer. */
export function shortTeamNotices(report: ShortTeamReport): BlockInstance[] {
  const notices: BlockInstance[] = [];
  if (report.short.length > 0) {
    const params = { teams: report.short.map((t) => `${t.name} (${t.missingBoards})`).join(", ") };
    notices.push({
      code: "TEAM_SHORT_OF_BOARDS",
      error: { ns: "blocks", key: "reason.TEAM_SHORT_OF_BOARDS", params },
      params,
      extra: { teams: report.short },
    });
  }
  if (report.empty.length > 0) {
    const params = { teams: report.empty.map((t) => t.name).join(", ") };
    notices.push({
      code: "TEAM_NO_ACTIVE_PLAYERS",
      error: { ns: "blocks", key: "reason.TEAM_NO_ACTIVE_PLAYERS", params },
      params,
      extra: { teams: report.empty },
    });
  }
  return notices;
}

/** The notices for the next round of a team system (none for an individual one or a finished tournament). */
export async function loadShortTeamNotices(
  tournament: { id: string; status: TournamentStatus; boardCount: number; type?: string; leagueLineups?: boolean | null },
  system: StagePairingSystem | null,
): Promise<BlockInstance[]> {
  if (!system || !isTeamSystem(system) || tournament.status === "COMPLETED") return [];
  // League mode (Phase 4): a team fields its players by lineup, match by
  // match; its roster says nothing about the next round's boards.
  if (tournament.type !== undefined && isLineupDivision({ type: tournament.type, leagueLineups: tournament.leagueLineups })) return [];
  const teams = await db.team.findMany({
    where: { tournamentId: tournament.id },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      name: true,
      active: true,
      members: { select: { boardNumber: true, player: { select: { active: true } } } },
    },
  });
  return shortTeamNotices(shortTeamReport(teams, tournament.boardCount, system));
}
