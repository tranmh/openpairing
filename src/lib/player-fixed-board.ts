/**
 * A player's fixed board (`Player.boardNumberPair`, docs/plans/knockout-live-tree.md)
 * belongs to one active player of the tournament: two players with the same
 * one could only both keep it when they meet.
 */
import type { Prisma } from "@/generated/prisma/client";

/** The other active player who has this fixed board already, or null. */
export async function fixedBoardOwner(
  client: Pick<Prisma.TransactionClient, "player">,
  tournamentId: string,
  board: number | null | undefined,
  exceptPlayerId?: string,
): Promise<string | null> {
  if (board == null) return null;
  const owner = await client.player.findFirst({
    where: {
      tournamentId,
      active: true,
      boardNumberPair: board,
      ...(exceptPlayerId ? { id: { not: exceptPlayerId } } : {}),
    },
    select: { name: true },
  });
  return owner?.name ?? null;
}
