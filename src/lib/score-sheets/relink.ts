/**
 * A restore writes the players anew under new ids. The score sheets and the
 * list of who took part in the survey name their player without a relation:
 * they stay, and get the new id of the player of the same name and rank (or
 * of the only one of that name).
 */
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;
type Seat = { id: string; name: string; startingRank: number | null };

const players = (tx: Tx, tournamentId: string): Promise<Seat[]> => tx.player.findMany({ where: { tournamentId }, select: { id: true, name: true, startingRank: true } });

export async function readPlayersToRelink(tx: Tx, tournamentId: string): Promise<Seat[]> {
  const some = (await tx.scoreSheet.count({ where: { tournamentId } })) + (await tx.surveyParticipant.count({ where: { survey: { tournamentId } } }));
  return some > 0 ? players(tx, tournamentId) : [];
}

export async function relinkPlayers(tx: Tx, tournamentId: string, before: readonly Seat[]): Promise<void> {
  if (before.length === 0) return;
  const now = await players(tx, tournamentId);
  const renamed = before.flatMap((p) => {
    const same = now.filter((n) => n.name === p.name);
    const next = same.find((n) => n.startingRank === p.startingRank) ?? (same.length === 1 ? same[0] : undefined);
    return next ? [{ from: p.id, to: next.id }] : [];
  });
  for (const { from, to } of renamed) {
    await tx.scoreSheet.updateMany({ where: { tournamentId, playerId: from }, data: { playerId: to } });
    await tx.surveyParticipant.updateMany({ where: { survey: { tournamentId }, playerId: from }, data: { playerId: to } });
  }
}
