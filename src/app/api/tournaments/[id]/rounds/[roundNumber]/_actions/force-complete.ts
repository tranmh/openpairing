/**
 * `PATCH /api/tournaments/[id]/rounds/[roundNumber]` `{ action: "forceComplete" }`.
 * The rules live in src/lib/results/force-complete.ts, the transaction body in
 * src/lib/results/force-complete-tx.ts.
 */
import { KO_GAMES_SELECT } from "@/lib/knockout/round-games";
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { forceCompleteRoundSchema } from "@/lib/validations/round";
import { requireConfigPermission } from "@/lib/auth-helpers";
import { createAutoBackup } from "@/lib/backup";
import { isTeamTournament } from "@/lib/tournament-types";
import { loadStagePairingSystem } from "@/lib/results/round-system";
import { logAudit, userActor } from "@/lib/audit";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { blocked, pass, validate } from "@/lib/api/route";
import { ackSearchParams, parseAcknowledgements } from "@/lib/blocks/acks";
import { ENCOUNTER_SELECT } from "@/lib/encounter/config";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { awaitingMatchNames, loadMatchesAwaitingLineups } from "@/lib/league/awaiting-lineups";
import { loadStruckTeamsOfRound, NO_STRUCK, notStruckMatchWhere } from "@/lib/league/struck-matches";
import {
  DEFAULT_FORCE_COMPLETE_RESULT,
  forceCompleteBlock,
  forceCompleteMissingLineupsBlock,
  forceCompleteNeedsAck,
  forceCompleteNeedsLineupAck,
  forceCompleteTournament,
  openIndividualGames,
  openTeamBoards,
  type ForceCompleteResult,
} from "@/lib/results/force-complete";
import { forceCompleteRoundTx } from "@/lib/results/force-complete-tx";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { getRound, refuse, type PatchContext } from "./shared";

/**
 * Complete a stuck round (docs/plans/arbiter-flexibility.md, Phase 1): every
 * game still open gets the chosen result (default DOUBLE_FORFEIT — 0–0, both
 * sides lose by forfeit), and the normal round-status rule of the type
 * completes the round. KNOCKOUT forces only the open games of undecided
 * matches; team types every open board (bye boards never).
 *
 * Open games make it the explained, acknowledgeable FORCE_COMPLETE_ROUND
 * block (409 until `acknowledge: ["FORCE_COMPLETE_ROUND"]` / `?ack=`). A round
 * whose games all have a result but that sits IN_PROGRESS anyway only has its
 * status recomputed — nothing to accept. Config permission, like reopen.
 *
 * Same writers and lock as result entry: the round lock first, the open games
 * re-read under it (a result entered meanwhile is kept, not overwritten).
 * Auto-backup before the transaction; ROUND_STATUS_FORCED (and, when games
 * were forced, BLOCK_OVERRIDDEN) inside it.
 */
export async function forceCompleteRound(
  ctx: PatchContext,
  permission: Parameters<typeof requireConfigPermission>[0],
  body: unknown,
  request: Request,
) {
  const { id, roundNumber, session, tApi, round } = ctx;
  const parsed = validate(forceCompleteRoundSchema, body, { ns: "common", key: "validationFailed" });
  const forcedResult: ForceCompleteResult = parsed.result ?? DEFAULT_FORCE_COMPLETE_RESULT;

  if (round.status === "COMPLETED") {
    return NextResponse.json({ error: tApi("roundAlreadyCompleted") }, { status: 400 });
  }
  if (round.status === "PENDING") {
    return NextResponse.json({ error: tApi("roundNotPaired", { roundNumber }) }, { status: 400 });
  }
  // Writing results for games nobody reported is a config-level decision,
  // like reopening a round: OPERATIONS collaborators are refused.
  pass(await requireConfigPermission(permission));

  const tournament = await db.tournament.findUnique({
    where: { id },
    select: { type: true, ...KO_GAMES_SELECT, leagueLineups: true, leagueStrikeWithdrawnPercent: true, ...ENCOUNTER_SELECT },
  });
  const team = tournament?.type ? isTeamTournament(tournament.type) : false;
  // Team leagues (Phase 4 review finding M1): in league mode a match without
  // boards waits for its lineups; forcing the round decides it (accepted
  // separately: FORCE_COMPLETE_MISSING_LINEUPS).
  const lineupDivision = team && tournament !== null && isLineupDivision(tournament);
  const individualTournament = forceCompleteTournament(tournament);
  // A knockout stage of a Swiss pipeline keeps tournament.type SWISS: the
  // round's own system decides which games are open (round-system.ts).
  const roundSystem = { ...round, stagePairingSystem: team ? null : await loadStagePairingSystem(db, round) };

  const acks = parseAcknowledgements({ searchParams: ackSearchParams(request), body });
  const tBlocks = await getTranslations("blocks");
  const resultLabel = tBlocks(`result.${forcedResult}`);

  // League WTO port, phase 5: a struck team's matches are neither open nor
  // forced (struck-matches.ts); read only in a division with a threshold.
  const struck = team && tournament?.leagueStrikeWithdrawnPercent ? await loadStruckTeamsOfRound(db, round.id) : NO_STRUCK;
  const openBefore = team
    ? openTeamBoards(
        await db.boardPairing.findMany({
          where: { teamPairing: struck.size > 0 ? { roundId: round.id, ...notStruckMatchWhere(struck) } : { roundId: round.id } },
          select: { id: true, result: true, blackPlayerId: true },
        }),
      )
    : openIndividualGames(round.pairings, roundSystem, individualTournament);
  if (forceCompleteNeedsAck(openBefore.length, acks)) {
    blocked(forceCompleteBlock(roundNumber, openBefore.length, resultLabel), id);
  }
  const awaitingBefore = lineupDivision ? await loadMatchesAwaitingLineups(db, round.id, struck) : [];
  if (forceCompleteNeedsLineupAck(awaitingBefore.length, acks)) {
    blocked(forceCompleteMissingLineupsBlock(roundNumber, awaitingBefore.length, awaitingMatchNames(awaitingBefore)), id);
  }

  if (openBefore.length > 0 || awaitingBefore.length > 0) {
    await createAutoBackup(id, "ROUND_FORCE_COMPLETED", roundNumber);
  }

  const completed = await db.$transaction(async (tx) => {
    // The round lock, the open games re-read under it, the forced results
    // and the round status (lib); a game open now that nobody accepted to
    // force is the block again (rolls back).
    const forced = await forceCompleteRoundTx(tx, {
      round: roundSystem,
      roundNumber,
      team,
      tournament,
      individualTournament,
      forcedResult,
      acks,
      resultLabel,
      lineupDivision,
    });
    if (!forced.ok) return refuse(ctx, forced);
    const { lockedStatus, afterStatus, forcedIds, awaitingLineupMatchIds = [] } = forced;

    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: "ROUND_STATUS_FORCED",
        entity: { type: "round", id: String(roundNumber) },
        before: { status: lockedStatus },
        after: { status: afterStatus },
        meta: {
          roundNumber,
          result: forcedResult,
          forcedCount: forcedIds.length,
          ...(team ? { boardPairingIds: forcedIds, teamPlay: true } : { pairingIds: forcedIds }),
          ...(awaitingLineupMatchIds.length > 0 ? { awaitingLineupMatchIds } : {}),
        },
      },
      tx,
    );
    if (forcedIds.length > 0) {
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "BLOCK_OVERRIDDEN",
          entity: { type: "round", id: String(roundNumber) },
          meta: { block: "FORCE_COMPLETE_ROUND", action: "forceComplete", roundNumber, result: forcedResult },
        },
        tx,
      );
    }
    if (awaitingLineupMatchIds.length > 0) {
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "BLOCK_OVERRIDDEN",
          entity: { type: "round", id: String(roundNumber) },
          meta: { block: "FORCE_COMPLETE_MISSING_LINEUPS", action: "forceComplete", roundNumber, teamPairingIds: awaitingLineupMatchIds },
        },
        tx,
      );
    }
    return forced.lockedStatus !== "COMPLETED" && forced.afterStatus === "COMPLETED";
  }, ROUND_WRITE_TX);

  // The final round completed by force can finish the tournament (no-op for
  // knockout, which manages its own status).
  await syncTournamentStatus(id);
  if (completed) fireNextRoundPaired(id, roundNumber);

  const updatedRound = await getRound(id, roundNumber);
  return NextResponse.json(updatedRound);
}
