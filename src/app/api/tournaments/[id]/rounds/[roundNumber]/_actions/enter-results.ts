/**
 * `PATCH /api/tournaments/[id]/rounds/[roundNumber]` with `boardResults` (team
 * types) or `results` (individual types). Validation lives in
 * src/lib/results/validate.ts, the transaction bodies in
 * src/lib/results/entry.ts.
 */
import type { KoGamesConfig } from "@/lib/knockout/round-games";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { updateResultsSchema, updateTeamResultsSchema } from "@/lib/validations/round";
import type { TournamentType } from "@/generated/prisma/client";
import { createAutoBackup } from "@/lib/backup";
import { classifyChanges, validateIndividualResults, validateTeamBoardResults } from "@/lib/results/validate";
import { loadStagePairingSystem } from "@/lib/results/round-system";
import { enterIndividualResultsTx, enterTeamResultsTx, TEAM_RESULT_PAIRING_INCLUDE } from "@/lib/results/entry";
import { planResultEntries } from "@/lib/results/encounter-entry";
import { encounterConfigOfRound, type EncounterColumns } from "@/lib/encounter/config";
import { logAudit, userActor } from "@/lib/audit";
import { syncTournamentStatus } from "@/lib/tournament-status";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { approveMatchesOfDirectorEntry, logReport, type DirectorEntryReportChange } from "@/lib/league/match-report-apply";
import { recheckSameDayPartnersOfBoards, recordReportFindingsOfBoards } from "@/lib/league/report-findings";
import { fireMatchResult } from "@/lib/push/change";
import { syncKoTiebreaks } from "@/lib/pairing/round-generation/ko-tiebreak-auto";
import { isAcknowledged, parseAcknowledgements } from "@/lib/blocks/acks";
import type { RecalculateRequest } from "@/lib/results/ko-recalculate";
import { getRound, refuse, refusePreCheck, type PatchContext } from "./shared";

/** The user id of the PATCH's session (null: none). */
function userActorId(session: PatchContext["session"]): string | null {
  const actor = userActor(session);
  return actor.kind === "USER" ? actor.userId : null;
}

/**
 * Team tournaments: enter or override board results. In a division in league
 * mode (`lineupDivision`) the director's entry approves the match report of
 * every match it completes (Phase 5, `approveMatchesOfDirectorEntry`: straight
 * to APPROVED, the captains' open disputes settled; a match left with an open
 * board goes back to OPEN). Outside league mode the report is not touched.
 */
export async function enterTeamResults(ctx: PatchContext, body: unknown, options: { lineupDivision?: boolean } = {}) {
  const { id, roundNumber, session, round } = ctx;
  const { boardResults } = updateTeamResultsSchema.parse(body);

  const teamPairings = await db.teamPairing.findMany({
    where: { roundId: round.id },
    include: TEAM_RESULT_PAIRING_INCLUDE,
  });

  const boardResultError = validateTeamBoardResults(teamPairings, boardResults);
  if (boardResultError) {
    return refusePreCheck(ctx, { ok: false, code: "INVALID", error: boardResultError });
  }

  const beforeBoardResults = await db.boardPairing.findMany({
    where: { id: { in: boardResults.map((r) => r.boardPairingId) } },
    select: { id: true, result: true },
  });
  const beforeMap = new Map(beforeBoardResults.map((b) => [b.id, b.result]));

  // An override is a result change after a non-NOT_PLAYED state was already
  // in place; only overrides snapshot the tournament first. This read decides
  // the backup only; validation, classification and audit are repeated on
  // the boards as locked inside the transaction.
  const teamChanges = classifyChanges(
    beforeMap,
    boardResults.map((r) => ({ id: r.boardPairingId, result: r.result })),
  );
  if (teamChanges.overrideCount > 0) {
    await createAutoBackup(id, "RESULT_OVERRIDDEN", roundNumber);
  }

  let reportChanges: DirectorEntryReportChange[] = [];
  const completed = await db.$transaction(async (tx) => {
    // The round lock, the boards re-validated and classified as locked, the
    // writes, the match scores and the round status (lib); a refusal rolls back.
    const lockedChanges = await enterTeamResultsTx(tx, {
      roundId: round.id,
      boardResults,
      overridesBefore: teamChanges.overrideCount,
      lineupDivision: options.lineupDivision,
    });
    if (!lockedChanges.ok) return refuse(ctx, lockedChanges);

    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: lockedChanges.overrideCount > 0 ? "RESULT_OVERRIDDEN" : "RESULT_ENTERED",
        entity: { type: "round", id: String(roundNumber) },
        meta: {
          roundNumber,
          boardCount: boardResults.length,
          overrideCount: lockedChanges.overrideCount,
          changes: lockedChanges.changes.map((c) => ({
            boardPairingId: c.id,
            from: c.from,
            to: c.to,
          })),
          teamPlay: true,
        },
      },
      tx,
    );
    if (options.lineupDivision) {
      const now = new Date();
      // League WTO port, phase 4: the rules judged with the results (findings; § 15 (3) under WARN).
      await recordReportFindingsOfBoards(tx, { tournamentId: id, boardIds: boardResults.map((r) => r.boardPairingId), now });
      reportChanges = await approveMatchesOfDirectorEntry(tx, {
        roundId: round.id,
        boardIds: boardResults.map((r) => r.boardPairingId),
        userId: userActorId(session),
        now,
        resolution: "directorEntry",
      });
      for (const c of reportChanges) {
        await logReport(tx, {
          tournamentId: id,
          actor: userActor(session),
          matchId: c.id,
          roundNumber,
          step: c.after === "APPROVED" ? "approved" : "corrected",
          action: c.after === "APPROVED" ? "approve" : "correct",
          before: c.before,
          after: c.after,
          via: "resultEntry",
        });
      }
    }
    return lockedChanges.completed;
  }, ROUND_WRITE_TX);

  // League WTO port, phase 4: the matches sharing a Spieltag nomination with the written ones, judged again.
  if (options.lineupDivision) await recheckSameDayPartnersOfBoards(db, { tournamentId: id, boardIds: boardResults.map((r) => r.boardPairingId), now: new Date() });
  for (const c of reportChanges) {
    if (c.after === "APPROVED") fireMatchResult(round.id, { homeTeamId: c.homeTeamId, awayTeamId: c.awayTeamId, score: `${c.homeScore} : ${c.awayScore}` }, "approved");
  }

  // Auto-finish the tournament once the final team round is complete (or
  // revert if results were cleared). No-op for knockout.
  await syncTournamentStatus(id);
  // The next round of a schedule is announced when this one completes.
  if (completed) fireNextRoundPaired(id, roundNumber);

  const updatedRound = await getRound(id, roundNumber);
  return NextResponse.json(updatedRound);
}

/** Individual tournaments (SWISS, ROUND_ROBIN, WAM, KNOCKOUT): enter or override game results. */
export async function enterIndividualResults(
  ctx: PatchContext,
  tournament: ({ type: TournamentType } & KoGamesConfig & Partial<EncounterColumns>) | null,
  body: unknown,
  searchParams: URLSearchParams | null = null,
) {
  const { id, roundNumber, session, round } = ctx;
  const { results } = updateResultsSchema.parse(body);

  // Validate all pairingIds belong to this round and are not byes
  const resultError = validateIndividualResults(round.pairings, results);
  if (resultError) {
    return refusePreCheck(ctx, { ok: false, code: "INVALID", error: resultError });
  }

  // A knockout stage of a Swiss pipeline keeps tournament.type SWISS: the
  // round's own system decides the completion rule (round-system.ts) and
  // whether its pairings are encounters (docs/plans/swiss-encounters.md).
  const stagePairingSystem = await loadStagePairingSystem(db, round);

  // Classify against the prior results to decide the auto-backup (overrides
  // only). Validation, classification and the audit are repeated on the
  // games as locked inside the transaction.
  const individualChanges = planResultEntries(
    round.pairings,
    results,
    encounterConfigOfRound(tournament, { ...round, stagePairingSystem }),
  );
  if (!individualChanges.ok) {
    return refusePreCheck(ctx, { ok: false, code: "INVALID", error: individualChanges.error });
  }
  if (individualChanges.overrideCount > 0) {
    await createAutoBackup(id, "RESULT_OVERRIDDEN", roundNumber);
  }

  const recalculate: RecalculateRequest = { accepted: isAcknowledged("KO_RESULT_RECALCULATE", parseAcknowledgements({ searchParams, body })) };
  const completed = await db.$transaction(async (tx) => {
    // The round lock, the games re-validated and classified as locked, the
    // writes and the round status (lib); a refusal rolls back.
    const lockedChanges = await enterIndividualResultsTx(tx, {
      round,
      stagePairingSystem,
      tournament,
      results,
      overridesBefore: individualChanges.overrideCount,
      recalculate,
    });
    if (!lockedChanges.ok) return refuse(ctx, lockedChanges);

    await logAudit(
      {
        tournamentId: id,
        actor: userActor(session),
        type: lockedChanges.overrideCount > 0 ? "RESULT_OVERRIDDEN" : "RESULT_ENTERED",
        entity: { type: "round", id: String(roundNumber) },
        meta: {
          roundNumber,
          count: results.length,
          overrideCount: lockedChanges.overrideCount,
          changes: lockedChanges.changes.map((c) => ({
            pairingId: c.id,
            ...(c.game === undefined ? {} : { game: c.game }),
            from: c.from,
            to: c.to,
          })),
          ...(recalculate.done ? { bracketsRecalculated: { ...recalculate.done } } : {}),
        },
      },
      tx,
    );
    return lockedChanges.completed;
  }, ROUND_WRITE_TX);

  // Auto-finish the tournament once the final round's results are all in (or
  // revert if a result was cleared). No-op for knockout.
  await syncTournamentStatus(id);
  // A level knockout match gets its tiebreak games at once (none elsewhere).
  await syncKoTiebreaks(id, roundNumber);
  // The next round of a schedule is announced when this one completes.
  if (completed) fireNextRoundPaired(id, roundNumber);

  // Return updated round data
  const updatedRound = await getRound(id, roundNumber);
  return NextResponse.json(updatedRound);
}
