// Online play (docs/plans/online-play.md): a finished game writes its result
// through the existing result entry, so standings, round status and the next
// round work unchanged. Idempotent; the sweeper retries a settle that failed.
//
// Lock order: the Round row first (`lockRound`, then the result entry's own
// round lock — the same row, already held), then the pairing rows, then the
// OnlineGame row (`settledAt`).

import { KO_GAMES_SELECT } from "@/lib/knockout/round-games";
import type { GameResult } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { logAudit, systemActor } from "@/lib/audit";
import { enterIndividualResultsTx, enterTeamResultsTx } from "@/lib/results/entry";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { loadStagePairingSystem } from "@/lib/results/round-system";
import { lockRound } from "@/lib/rounds/lock";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { syncKoTiebreaks } from "@/lib/pairing/round-generation/ko-tiebreak-auto";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

export const SETTLE_ACTOR_LABEL = "online-play";

/**
 * - `written`: the result was entered (and the round completed by it, or not).
 * - `refused`: nothing to write — the result was entered by hand, the round is
 *   completed or gone, the result entry refused; the game is marked settled.
 * - `skipped`: the game is not finished, has no result, is settled already or gone.
 */
export type SettleOutcome =
  | { status: "written"; completed: boolean }
  | { status: "refused"; code: string }
  | { status: "skipped" };

/** Rolls the settle transaction back; `code` says why. */
class SettleRefused extends Error {
  constructor(readonly code: string) {
    super(`settle refused: ${code}`);
  }
}

const SETTLE_SELECT = {
  id: true,
  status: true,
  result: true,
  settledAt: true,
  tournamentId: true,
  pairingId: true,
  boardPairingId: true,
  tournament: { select: { type: true, ...KO_GAMES_SELECT, leagueLineups: true } },
  round: {
    select: {
      id: true,
      roundNumber: true,
      koTiebreakStage: true,
      koRoundIndex: true,
      koBracketType: true,
      wamPhase: true,
      pairingSystem: true,
      stageId: true,
    },
  },
} as const;

/** Marks the game settled (only once). */
async function markSettled(gameId: string): Promise<void> {
  await db.onlineGame.updateMany({ where: { id: gameId, settledAt: null }, data: { settledAt: new Date() } });
}

export async function settleGame(gameId: string): Promise<SettleOutcome> {
  const game = await db.onlineGame.findUnique({ where: { id: gameId }, select: SETTLE_SELECT });
  if (!game || game.status !== "FINISHED" || game.result === null || game.settledAt !== null) {
    return { status: "skipped" };
  }
  const result: GameResult = game.result;
  const { round, tournamentId } = game;
  const team = game.boardPairingId !== null;
  const stagePairingSystem = team ? null : await loadStagePairingSystem(db, round);

  let completed: boolean;
  try {
    completed = await db.$transaction(async (tx) => {
      // The Round row first; the result entry's own lock is then a re-lock.
      const status = await lockRound(tx, round.id);
      if (status === null) throw new SettleRefused("ROUND_GONE");
      if (status === "COMPLETED") throw new SettleRefused("ROUND_COMPLETED");

      // A result already on the game (entered by hand meanwhile) wins.
      const current = team
        ? await tx.boardPairing.findUnique({ where: { id: game.boardPairingId! }, select: { result: true } })
        : await tx.pairing.findUnique({ where: { id: game.pairingId! }, select: { result: true } });
      if (!current) throw new SettleRefused("PAIRING_GONE");
      if (current.result !== "NOT_PLAYED") throw new SettleRefused("RESULT_ALREADY_ENTERED");

      const entered = team
        ? await enterTeamResultsTx(tx, {
            roundId: round.id,
            boardResults: [{ boardPairingId: game.boardPairingId!, result }],
            overridesBefore: 0,
            // League mode: a match still waiting for its lineups keeps the round open.
            lineupDivision: isLineupDivision(game.tournament),
          })
        : await enterIndividualResultsTx(tx, {
            round,
            stagePairingSystem,
            tournament: game.tournament,
            results: [{ pairingId: game.pairingId!, result }],
            overridesBefore: 0,
          });
      if (!entered.ok) throw new SettleRefused(entered.code);

      // Only once: a concurrent settle that got here first leaves nothing to stamp.
      const stamped = await tx.onlineGame.updateMany({
        where: { id: gameId, settledAt: null },
        data: { settledAt: new Date() },
      });
      if (stamped.count === 0) throw new SettleRefused("ALREADY_SETTLED");

      await logAudit(
        {
          tournamentId,
          actor: systemActor(SETTLE_ACTOR_LABEL),
          type: "RESULT_ENTERED",
          entity: { type: "round", id: String(round.roundNumber) },
          meta: {
            roundNumber: round.roundNumber,
            ...(team ? { boardPairingId: game.boardPairingId, teamPlay: true } : { pairingId: game.pairingId }),
            result,
            onlineGameId: gameId,
            online: true,
          },
        },
        tx,
      );
      return entered.completed;
    }, ROUND_WRITE_TX);
  } catch (err) {
    if (!(err instanceof SettleRefused)) throw err;
    if (err.code === "ALREADY_SETTLED") return { status: "skipped" };
    await markSettled(gameId);
    return { status: "refused", code: err.code };
  }

  await syncTournamentStatus(tournamentId);
  if (!team) await syncKoTiebreaks(tournamentId, round.roundNumber);
  if (completed) fireNextRoundPaired(tournamentId, round.roundNumber);
  return { status: "written", completed };
}
