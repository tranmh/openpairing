/**
 * The reads of a player move (`POST /api/tournaments/[id]/players/move`):
 * both tournaments and the movers, the rows a move back reactivates, the
 * movers' open games. Pure rules: `src/lib/player-move.ts`; the `tx`
 * writers: `./apply.ts`.
 */
import { db } from "@/lib/db";
import { MOVABLE_PLAYER_SELECT, findReactivationCandidate, moveLinkedRowIds, startedWhere } from "@/lib/player-move";

type Client = Pick<typeof db, "round" | "pairing" | "boardPairing">;

/**
 * Both tournaments' event and name, each one's started-round count
 * (PENDING rounds are placeholders and don't count as "started"), and
 * the requested players that actually live in the source.
 */
export async function loadMoveSides(sourceId: string, destinationTournamentId: string, playerIds: string[]) {
  return Promise.all([
    db.tournament.findUnique({
      where: { id: sourceId },
      select: { id: true, eventId: true, name: true, rrHostPlayerId: true },
    }),
    db.tournament.findUnique({
      where: { id: destinationTournamentId },
      select: { id: true, eventId: true, name: true, status: true, type: true },
    }),
    db.round.count({ where: startedWhere(sourceId) }),
    db.round.count({ where: startedWhere(destinationTournamentId) }),
    db.player.findMany({
      where: { tournamentId: sourceId, id: { in: playerIds } },
      select: { id: true, startingRank: true, ...MOVABLE_PLAYER_SELECT },
    }),
  ]);
}

/**
 * Moving back: the withdrawn rows the target still holds for these
 * people (B → A after A → B) — the recorded move link first. Mover id →
 * the target row reactivated for them; a target row goes to one mover only.
 */
export async function findMoveReactivations(
  sourceId: string,
  destinationTournamentId: string,
  ordered: readonly {
    id: string;
    userId: string | null;
    fideId: string | null;
    nationalId: string | null;
    name?: string | null;
    birthDate?: Date | null;
  }[],
): Promise<Map<string, string>> {
  const reactivate = new Map<string, string>();
  const [candidates, moveAudits] = await Promise.all([
    db.player.findMany({
      where: { tournamentId: destinationTournamentId, active: false },
      select: { id: true, active: true, userId: true, fideId: true, nationalId: true, name: true, birthDate: true },
    }),
    db.tournamentAuditEvent.findMany({
      where: { tournamentId: sourceId, type: "PLAYER_MOVED" },
      select: { payload: true },
    }),
  ]);
  for (const p of ordered) {
    const linked = moveLinkedRowIds(moveAudits, destinationTournamentId, p.id);
    const match = findReactivationCandidate(p, candidates, linked);
    if (match && ![...reactivate.values()].includes(match)) reactivate.set(p.id, match);
  }
  return reactivate;
}

/**
 * Games of the moved players without a result in a round of the source that
 * is not completed — moving would leave them open (MOVE_OPEN_GAME).
 */
export async function openGames(client: Client, sourceId: string, playerIds: readonly string[]) {
  const open = { tournamentId: sourceId, status: { in: ["PAIRED" as const, "IN_PROGRESS" as const] } };
  const ids = [...playerIds];
  const [games, boards] = await Promise.all([
    client.pairing.findMany({
      where: {
        round: open,
        result: "NOT_PLAYED",
        OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }],
      },
      select: { whitePlayerId: true, blackPlayerId: true, round: { select: { roundNumber: true } } },
    }),
    client.boardPairing.findMany({
      where: {
        teamPairing: { round: open },
        result: "NOT_PLAYED",
        OR: [{ whitePlayerId: { in: ids } }, { blackPlayerId: { in: ids } }],
      },
      select: { whitePlayerId: true, blackPlayerId: true, teamPairing: { select: { round: { select: { roundNumber: true } } } } },
    }),
  ]);
  const players = new Set<string>();
  let round = Infinity;
  for (const g of games) {
    for (const p of [g.whitePlayerId, g.blackPlayerId]) if (p && ids.includes(p)) players.add(p);
    round = Math.min(round, g.round.roundNumber);
  }
  for (const b of boards) {
    for (const p of [b.whitePlayerId, b.blackPlayerId]) if (p && ids.includes(p)) players.add(p);
    round = Math.min(round, b.teamPairing.round.roundNumber);
  }
  return { players: [...players], round };
}
