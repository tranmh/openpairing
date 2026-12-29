/**
 * Moving a team to another division of the same league season (league WTO
 * port, phase 6; docs/plans/league-wto-port.md): the director's correction
 * of the season's placements after the rollover (a division planned with one
 * team too many, a team placed into the wrong group of a level) — before
 * either division has a round.
 *
 * The team keeps its row (id, name, club and club number, second club,
 * officials, invitations, participation, push followers): its squad team
 * numbers stay valid, the squad list being the club's of the season. Its
 * members' Player rows move with it (ranked after the target's players);
 * what belonged to the source division only is dropped: the team's and its
 * players' stage slots, its draw number (a Berger position of the source),
 * forbidden pairs, round exclusions and check-ins of its players. The
 * team's penalties, registration and push follows go along.
 *
 * `teamMoveRefusal` (pure) is the rule; `moveTeamTx` takes `tx` and writes,
 * in the global lock order (src/lib/CLAUDE.md, src/lib/rounds/lock.ts): the
 * rounds of both tournaments (id order), every player of both, every team
 * of both (one statement each, id order), then both Tournament rows
 * (`lockTournamentRows`, id order) — and under them "no round" checked
 * again (a round-1 generation takes the Tournament row at its Tournament
 * step: it committed before, or it waits and refuses on the changed
 * participant set). No audit, no backup: the route writes the audit.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { lockTournamentPlayers, lockTournamentRounds, lockTournamentRows, lockTournamentTeams } from "@/lib/rounds/lock";
import { nextTeamStartingRank, settleStartingRanks } from "@/lib/starting-rank";
import { buildMovedPlayerData } from "@/lib/player-move";
import { isLeagueDivisionType } from "@/lib/tournament-types";

type Tx = Prisma.TransactionClient;

export interface TeamMoveDivision {
  id: string;
  name: string;
  type: string;
  eventId: string | null;
  /** The season fact: the event is a LEAGUE_SEASON. */
  leagueSeason: boolean;
  isTestCopy: boolean;
  /** The division has a round (any status). */
  hasRound: boolean;
}

/**
 * Why the move is refused, or null. TEAM_MOVE_OTHER_SEASON: the target is no
 * other division of the same league season (a team tournament of the same
 * LEAGUE_SEASON event, no test copy). TEAM_MOVE_STARTED: a division has a
 * round — its schedule counts the team (the director deletes the rounds, or
 * withdraws the team, § 8 (2)).
 */
export function teamMoveRefusal(source: TeamMoveDivision, target: TeamMoveDivision, team: { name: string }): BlockInstance | null {
  const division = (d: TeamMoveDivision) => isLeagueDivisionType(d.type) && d.leagueSeason && !d.isTestCopy && d.eventId !== null;
  if (!division(source) || !division(target) || source.eventId !== target.eventId || source.id === target.id) {
    return {
      code: "TEAM_MOVE_OTHER_SEASON",
      error: { ns: "leagueApi", key: "teamMoveOtherSeason" },
      params: { team: team.name, target: target.name },
    };
  }
  const started = source.hasRound ? source : target.hasRound ? target : null;
  if (started) {
    return {
      code: "TEAM_MOVE_STARTED",
      error: { ns: "leagueApi", key: "teamMoveStarted" },
      params: { team: team.name, division: started.name },
    };
  }
  return null;
}

export type TeamMoveOutcome =
  | { kind: "moved"; players: number }
  | { kind: "gone" }
  | { kind: "started"; divisionId: string };

/** The writes of a move, under the locks; `started` / `gone` roll nothing back by themselves (nothing written before them). */
export async function moveTeamTx(tx: Tx, input: { sourceId: string; targetId: string; teamId: string }): Promise<TeamMoveOutcome> {
  const { sourceId, targetId, teamId } = input;
  const both = [sourceId, targetId].sort();
  for (const id of both) await lockTournamentRounds(tx, id);
  for (const id of both) await lockTournamentPlayers(tx, id);
  for (const id of both) await lockTournamentTeams(tx, id);
  await lockTournamentRows(tx, both);
  for (const id of both) {
    if ((await tx.round.count({ where: { tournamentId: id } })) > 0) return { kind: "started", divisionId: id };
  }
  const team = await tx.team.findFirst({
    where: { id: teamId, tournamentId: sourceId },
    select: { id: true, members: { orderBy: { boardNumber: "asc" }, select: { playerId: true } } },
  });
  if (!team) return { kind: "gone" };
  const playerIds = team.members.map((m) => m.playerId);

  // Rows of the source division only.
  await tx.stageSlot.deleteMany({ where: { OR: [{ teamId }, { playerId: { in: playerIds } }] } });
  if (playerIds.length > 0) {
    await tx.forbiddenPair.deleteMany({ where: { tournamentId: sourceId, OR: [{ player1Id: { in: playerIds } }, { player2Id: { in: playerIds } }] } });
    await tx.excludedRound.deleteMany({ where: { playerId: { in: playerIds } } });
    await tx.checkIn.deleteMany({ where: { playerId: { in: playerIds } } });
    for (const playerId of playerIds) {
      await tx.player.update({ where: { id: playerId }, data: buildMovedPlayerData({ destinationTournamentId: targetId, startingRank: 0 }) });
    }
    await tx.registration.updateMany({ where: { playerId: { in: playerIds } }, data: { tournamentId: targetId } });
  }
  // The team after the target's own (read under the target's Tournament row, held already).
  const startingRank = await nextTeamStartingRank(tx, targetId);
  await tx.team.update({ where: { id: teamId }, data: { tournamentId: targetId, startingRank, drawNumber: null } });
  await tx.teamPenalty.updateMany({ where: { teamId }, data: { tournamentId: targetId } });
  await tx.teamRegistration.updateMany({ where: { teamId }, data: { tournamentId: targetId } });
  await tx.pushFollow.updateMany({
    where: { tournamentId: sourceId, OR: [{ teamId }, ...(playerIds.length > 0 ? [{ playerId: { in: playerIds } }] : [])] },
    data: { tournamentId: targetId },
  });
  // The players after the target's own, in board order (under the target's Tournament row).
  await settleStartingRanks(tx, targetId, playerIds);
  return { kind: "moved", players: playerIds.length };
}
