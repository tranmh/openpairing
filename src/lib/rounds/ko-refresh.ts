/**
 * The open bracket rounds after a change of the match rules ("play every
 * game" switched on or off): a round whose matches are all decided under the
 * new rule is complete, a level match gets its tiebreak game. No result is
 * written. Players only: a team round completes with its next entry.
 */
import { db } from "@/lib/db";
import { KO_GAMES_SELECT } from "@/lib/knockout/round-games";
import { syncKoTiebreaks } from "@/lib/pairing/round-generation/ko-tiebreak-auto";
import { loadRoundPairings, writeRoundStatus } from "@/lib/results/apply";
import { disputeIndividualRoundStatus } from "@/lib/results/round-status";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { lockRound } from "./lock";

export async function refreshKoRounds(tournamentId: string): Promise<void> {
  const [tournament, rounds] = await Promise.all([
    db.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { type: true, ...KO_GAMES_SELECT } }),
    db.round.findMany({
      where: { tournamentId, status: "IN_PROGRESS", koBracketType: { not: null }, koTiebreakStage: null, pairings: { some: {} } },
      orderBy: { roundNumber: "asc" },
    }),
  ]);
  for (const round of rounds) {
    await db.$transaction(async (tx) => {
      const status = await lockRound(tx, round.id);
      if (status === null) return;
      await writeRoundStatus(tx, round.id, disputeIndividualRoundStatus({ ...round, status }, tournament, await loadRoundPairings(tx, round.id)));
    }, ROUND_WRITE_TX);
    await syncKoTiebreaks(tournamentId, round.roundNumber);
  }
}
