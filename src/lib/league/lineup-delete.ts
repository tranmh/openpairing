/**
 * Deleting players a lineup names (docs/plans/team-leagues.md, Phase 4 review
 * finding m5). A lineup's entries are JSON (no foreign key): a player named
 * only in a one-sided lineup has no board, so the games guard
 * (`countPlayerGames`) lets the delete through, and the other side's lineup
 * would later build a board for a player that no longer exists. The delete is
 * refused with the explained DELETE_PLAYER_IN_LINEUP block (class ii): change
 * the lineup first, or withdraw the player.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";

type Client = Pick<Prisma.TransactionClient, "matchLineup">;

/**
 * The round numbers of the lineups that name `playerId` (null: any player of
 * the tournament — the mass delete). One query, by `tournamentId` first.
 */
export async function lineupRoundsNaming(client: Client, tournamentId: string, playerId: string | null): Promise<number[]> {
  const rows = await client.matchLineup.findMany({
    where: {
      tournamentId,
      ...(playerId === null ? { entries: { not: [] } } : { entries: { array_contains: [{ playerId }] } }),
    },
    select: { teamPairing: { select: { round: { select: { roundNumber: true } } } } },
  });
  return [...new Set(rows.map((r) => r.teamPairing.round.roundNumber))].sort((a, b) => a - b);
}

/** DELETE_PLAYER_IN_LINEUP for the rounds whose lineups name the player (null: none). */
export function deletePlayerInLineupBlock(name: string | null, rounds: readonly number[]): BlockInstance | null {
  if (rounds.length === 0) return null;
  return {
    code: "DELETE_PLAYER_IN_LINEUP",
    error: { ns: "tournamentApi", key: name === null ? "cannotDeletePlayersInLineups" : "cannotDeletePlayerInLineup" },
    params: { name: name ?? "", rounds: rounds.join(", ") },
  };
}
