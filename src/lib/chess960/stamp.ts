import type { Prisma } from "@/generated/prisma/client";
import { drawSp } from "./draw";
import type { Chess960Mode } from "./resolve";

export interface StampTournament {
  id: string;
  chess960: boolean;
  chess960Mode: Chess960Mode;
  chess960Sp: number | null;
}

/**
 * Draw and persist Chess960 starting positions for freshly created rounds.
 * Call inside the same transaction that created the rounds, after their
 * pairings/board pairings exist. No-op when the tournament isn't Chess960.
 *
 * TOURNAMENT mode draws the single SP once and never overwrites it;
 * ROUND mode draws one SP per round; GAME mode draws one SP per game,
 * skipping bye rows (no black player).
 */
export async function stampChess960Positions(
  tx: Prisma.TransactionClient,
  tournament: StampTournament,
  roundIds: string[],
): Promise<void> {
  if (!tournament.chess960) return;

  switch (tournament.chess960Mode) {
    case "TOURNAMENT": {
      if (tournament.chess960Sp !== null) return;
      await tx.tournament.update({
        where: { id: tournament.id },
        data: { chess960Sp: drawSp() },
      });
      return;
    }
    case "ROUND": {
      // chess960Sp null guard: a round that already has a position (e.g.
      // pairing regeneration) keeps it — redraws go through the override
      // endpoint, never through stamping.
      for (const id of roundIds) {
        await tx.round.updateMany({
          where: { id, chess960Sp: null },
          data: { chess960Sp: drawSp() },
        });
      }
      return;
    }
    case "GAME": {
      if (roundIds.length === 0) return;
      const [pairings, boardPairings] = await Promise.all([
        tx.pairing.findMany({
          where: { roundId: { in: roundIds }, chess960Sp: null },
          select: { id: true, blackPlayerId: true },
        }),
        tx.boardPairing.findMany({
          where: { teamPairing: { roundId: { in: roundIds } }, chess960Sp: null },
          select: { id: true, blackPlayerId: true },
        }),
      ]);
      for (const p of pairings) {
        if (p.blackPlayerId === null) continue;
        await tx.pairing.update({ where: { id: p.id }, data: { chess960Sp: drawSp() } });
      }
      for (const b of boardPairings) {
        if (b.blackPlayerId === null) continue;
        await tx.boardPairing.update({ where: { id: b.id }, data: { chess960Sp: drawSp() } });
      }
      return;
    }
  }
}
