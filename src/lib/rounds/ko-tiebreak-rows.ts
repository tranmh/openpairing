/**
 * The rows of a knockout tiebreak sub-round that already exists: games added
 * for another level match, unplayed games taken back after a correction
 * (src/lib/pairing/round-generation/ko-tiebreak-auto.ts decides which). A new
 * sub-round is created by `persistGeneratedRound`, never here.
 *
 * Lock order (./lock.ts): the round rows first, then their games; the
 * Tournament row last, before an emptied round is deleted.
 */
import { db } from "@/lib/db";
import type { GameResult, Tournament } from "@/generated/prisma/client";
import { stampChess960Positions } from "@/lib/chess960";
import { summarizeKoRoundStatus } from "@/lib/knockout";
import { gamesForStage } from "@/lib/knockout/tiebreak-policy";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { lockRound, lockRounds, lockTournamentRow } from "./lock";

export interface TiebreakRow {
  boardNumber: number;
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult;
  koBracketSlot?: number;
  koMatchNumber?: number;
}

/** Add games to a tiebreak sub-round; a match that has its games already gets none twice. */
export async function extendTiebreakRound(
  tournament: Pick<Tournament, "id" | "chess960" | "chess960Mode" | "chess960Sp">,
  roundId: string,
  rows: readonly TiebreakRow[],
): Promise<void> {
  await db.$transaction(async (tx) => {
    const status = await lockRound(tx, roundId);
    if (status === null) return;
    const present = await tx.pairing.findMany({ where: { roundId }, select: { koBracketSlot: true } });
    const taken = new Set(present.map((p) => p.koBracketSlot));
    const fresh = rows.filter((r) => !taken.has(r.koBracketSlot ?? null));
    if (fresh.length === 0) return;
    await tx.pairing.createMany({ data: fresh.map((r) => ({ ...r, roundId })) });
    // Only a position per game is drawn here: the round's own one stands.
    if (tournament.chess960 && tournament.chess960Mode === "GAME") await stampChess960Positions(tx, tournament, [roundId]);
    if (status === "COMPLETED") await tx.round.update({ where: { id: roundId }, data: { status: "IN_PROGRESS" } });
  }, ROUND_WRITE_TX);
}

/**
 * Take back unplayed tiebreak games. Re-read under the lock: one that got a
 * result (or an online game) meanwhile stays. An emptied sub-round goes, one
 * whose other matches are all settled is complete.
 */
export async function deleteTiebreakGames(tournamentId: string, roundIds: readonly string[], pairingIds: readonly string[]): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockRounds(tx, roundIds);
    await tx.pairing.deleteMany({
      where: { id: { in: [...pairingIds] }, roundId: { in: [...roundIds] }, result: "NOT_PLAYED", onlineGame: { is: null } },
    });
    const rounds = await tx.round.findMany({
      where: { id: { in: [...roundIds] } },
      select: { id: true, status: true, koTiebreakStage: true, pairings: true },
    });
    const empty = rounds.filter((r) => r.koTiebreakStage !== null && r.pairings.length === 0);
    for (const r of rounds) {
      if (r.koTiebreakStage === null || r.pairings.length === 0 || r.status === "COMPLETED") continue;
      if (summarizeKoRoundStatus(r.pairings, gamesForStage(r.koTiebreakStage)).isCompleted) {
        await tx.round.update({ where: { id: r.id }, data: { status: "COMPLETED" } });
      }
    }
    if (empty.length > 0) {
      await lockTournamentRow(tx, tournamentId);
      await tx.round.deleteMany({ where: { id: { in: empty.map((r) => r.id) } } });
    }
  }, ROUND_WRITE_TX);
}
