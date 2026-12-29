/**
 * The readiness notice of a league division's first round (league WTO port,
 * phase 3): the active teams without a participation confirmation for the
 * season (TEAM_PARTICIPATION_UNCONFIRMED, a notice — never a block: the
 * director confirms for them or asks the teams; SVW WTO § 12 (1): the clubs
 * enter their teams with the lists). Lineup divisions of a live league season
 * only, round 1 only; anything else reads nothing (non-league tournaments
 * make no extra query).
 */
import { db } from "@/lib/db";
import type { BlockInstance } from "@/lib/blocks/response";
import { isLineupDivision } from "./lineup-mode";

export async function loadParticipationNotices(
  tournament: { id: string; type: string; leagueLineups: boolean | null; eventId: string | null; isTestCopy: boolean; status: string },
  nextRoundNumber: number,
): Promise<BlockInstance[]> {
  if (nextRoundNumber !== 1 || tournament.status === "COMPLETED" || !tournament.eventId || tournament.isTestCopy) return [];
  if (!isLineupDivision({ type: tournament.type, leagueLineups: tournament.leagueLineups })) return [];
  const event = await db.event.findUnique({ where: { id: tournament.eventId }, select: { kind: true } });
  if (event?.kind !== "LEAGUE_SEASON") return [];
  const teams = await db.team.findMany({
    where: { tournamentId: tournament.id, active: true, participationConfirmedAt: null },
    orderBy: { startingRank: "asc" },
    select: { id: true, name: true },
  });
  if (teams.length === 0) return [];
  const params = { teams: teams.map((t) => t.name).join(", "), count: teams.length };
  return [{ code: "TEAM_PARTICIPATION_UNCONFIRMED", error: { ns: "blocks", key: "reason.TEAM_PARTICIPATION_UNCONFIRMED", params }, params, extra: { teams } }];
}
