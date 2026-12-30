import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { LANDING_CACHE_TAGS } from "@/lib/landing/loaders";
import { getPortalEmail } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { resultConfirmSchema } from "@/lib/validations/result-submission";
import { getTranslations } from "next-intl/server";
import { detectHighlights, priorResultsForPlayer } from "@/lib/highlights/detect";
import type { GameResult } from "@/generated/prisma/client";
import { logAudit } from "@/lib/audit";
import { exit, route } from "@/lib/api/route";
import { lockRoundForResultWrite } from "@/lib/results/apply";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { identityActor, identityIsSubmitter, identityOwnsPlayer, portalIdentity } from "@/lib/access-slips/portal-identity";
import { ENCOUNTER_PLAYER_RESULTS_CODE, ENCOUNTER_PLAYER_RESULTS_KEY, isEncounterRound } from "@/lib/encounter/player-results";
import { acceptsPlayerResults, ONLINE_PLAY_RESULTS_CODE, ONLINE_PLAY_RESULTS_KEY } from "@/lib/online/player-results";

/**
 * Thrown inside the transaction when a conditional write loses a race
 * (the friendly pre-checks above the transaction already returned 409 for
 * the common cases; these in-tx guards are the authoritative ones).
 */
class ConflictError extends Error {
  constructor(
    readonly messageKey: "submissionAlreadyProcessed" | "resultAlreadyEntered",
  ) {
    super(messageKey);
    this.name = "ConflictError";
  }
}

type Params = { slugOrId: string };

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/results/confirm",
  {
    ns: "common",
    // The schema .parse() below answers 400 without details, as before.
    validation: { ns: "apiError", key: "invalidData", details: false },
    onError: async (err) => {
      if (err instanceof ConflictError) {
        const t = await getTranslations("apiError");
        return NextResponse.json({ error: t(err.messageKey) }, { status: 409 });
      }
    },
  },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");

    const tournament = await resolvePublicTournamentForApi(slugOrId, { checkout: true });
    if (!tournament) {
      return NextResponse.json(
        { error: t("tournamentNotFound") },
        { status: 404 }
      );
    }
    // Run on site with the offline app: the laptop is the one writer.
    if (isRunOnSite(tournament)) {
      return NextResponse.json({ error: t("tournamentRunOnSite"), code: RUN_ON_SITE_CODE }, { status: 409 });
    }

    // Online play: the game itself produces the result (docs/plans/online-play.md).
    if (!acceptsPlayerResults(tournament)) {
      return NextResponse.json(
        { error: t(ONLINE_PLAY_RESULTS_KEY), code: ONLINE_PLAY_RESULTS_CODE },
        { status: 409 },
      );
    }

    if (tournament.resultEntryMode !== "BOTH_CONFIRM") {
      return NextResponse.json(
        { error: t("confirmOnlyBothConfirm") },
        { status: 400 }
      );
    }

    // Phase 4 D: the e-mail session, else an access slip's (one player).
    const identity = await portalIdentity(tournament.id, await getPortalEmail(tournament.id));
    if (!identity) {
      return NextResponse.json(
        { error: t("notAuthenticated") },
        { status: 401 }
      );
    }

    // Malformed JSON throws a SyntaxError the catch-all would turn into a
    // 500 — coalesce it to null so the Zod parse below answers 400.
    const body = await request.json().catch(() => null);
    const { resultSubmissionId } = resultConfirmSchema.parse(body);

    const submission = await db.resultSubmission.findUnique({
      where: { id: resultSubmissionId },
      include: {
        pairing: {
          include: {
            whitePlayer: { select: { id: true, email: true } },
            blackPlayer: { select: { id: true, email: true } },
            round: { select: { id: true, tournamentId: true, status: true, roundNumber: true, pairingSystem: true, stageId: true, koRoundIndex: true } },
          },
        },
      },
    });

    // Treat submissions from other tournaments as not found: every policy
    // check above (resultEntryMode, portal cookie) ran against the
    // tournament resolved from the URL, so a cross-tournament submission id
    // must not be actionable here.
    if (!submission || submission.pairing.round.tournamentId !== tournament.id) {
      return NextResponse.json(
        { error: t("submissionNotFound") },
        { status: 404 }
      );
    }

    if (submission.status !== "PENDING") {
      return NextResponse.json(
        { error: t("submissionAlreadyProcessed") },
        { status: 409 }
      );
    }

    // Encounters are entered game by game, by the arbiter (docs/plans/swiss-encounters.md).
    if (await isEncounterRound(db, tournament, submission.pairing.round)) {
      return NextResponse.json(
        { error: t(ENCOUNTER_PLAYER_RESULTS_KEY), code: ENCOUNTER_PLAYER_RESULTS_CODE },
        { status: 409 },
      );
    }

    // Mirror the submit route's state checks: a stale confirm must never
    // overwrite a result the arbiter already entered or reopen a completed
    // round.
    if (submission.pairing.round.status === "COMPLETED") {
      return NextResponse.json(
        { error: t("roundAlreadyCompleted") },
        { status: 409 }
      );
    }

    if (submission.pairing.result !== "NOT_PLAYED") {
      return NextResponse.json(
        { error: t("resultAlreadyEntered") },
        { status: 409 }
      );
    }

    // Verify the confirming user is the opponent (not the submitter)
    const isWhitePlayer = identityOwnsPlayer(identity, submission.pairing.whitePlayer);
    const isBlackPlayer = !!submission.pairing.blackPlayer && identityOwnsPlayer(identity, submission.pairing.blackPlayer);

    if (!isWhitePlayer && !isBlackPlayer) {
      return NextResponse.json(
        { error: t("notPartOfGame") },
        { status: 403 }
      );
    }

    // The confirmer must be the opponent, not the original submitter
    if (identityIsSubmitter(identity, submission.submittedByEmail, submission.submittedForPlayerId)) {
      return NextResponse.json(
        { error: t("cannotConfirmOwnSubmission") },
        { status: 403 }
      );
    }

    // Confirm and write result. The pre-checks above give friendly errors,
    // but they are check-then-write: a concurrent confirm or arbiter result
    // entry can land in between. The conditional updateMany writes below are
    // the authoritative guards — count 0 means we lost the race, so abort
    // the whole transaction with a 409.
    let highlightsCreated = false;
    // The round was not COMPLETED under the lock: a COMPLETED write here completes it.
    let roundCompleted = false;
    await db.$transaction(async (tx) => {
      // First: serialize with concurrent result writers of this round, so the
      // round status below sees their committed games (lockRoundForResultWrite),
      // and repeat the COMPLETED pre-check on the status as locked — the round
      // may have been completed while this confirmation waited (same 409; the
      // exit rolls back).
      const lockedStatus = await lockRoundForResultWrite(tx, submission.pairing.roundId);
      // The round — and with it this submission — is gone: the pre-check's 404.
      if (lockedStatus === null) {
        exit(NextResponse.json({ error: t("submissionNotFound") }, { status: 404 }));
      }
      if (lockedStatus === "COMPLETED") {
        exit(
          NextResponse.json(
            { error: t("roundAlreadyCompleted") },
            { status: 409 }
          ),
        );
      }
      const confirmedCount = await tx.resultSubmission.updateMany({
        where: { id: resultSubmissionId, status: "PENDING" },
        data: { status: "CONFIRMED" },
      });
      if (confirmedCount.count === 0) {
        throw new ConflictError("submissionAlreadyProcessed");
      }

      const pairingWrite = await tx.pairing.updateMany({
        where: { id: submission.pairingId, result: "NOT_PLAYED" },
        data: { result: submission.claimedResult as never },
      });
      if (pairingWrite.count === 0) {
        throw new ConflictError("resultAlreadyEntered");
      }

      await logAudit(
        {
          tournamentId: tournament.id,
          actor: identityActor(identity),
          type: "RESULT_SUBMISSION_DECIDED",
          entity: { type: "pairing", id: submission.pairingId },
          before: { status: "PENDING" },
          after: { status: "CONFIRMED", result: submission.claimedResult },
          meta: { submissionId: resultSubmissionId, decidedBy: "portal-confirm" },
        },
        tx,
      );

      // Auto-update round status using roundId from the already-loaded pairing
      const roundId = submission.pairing.roundId;
      const allPairings = await tx.pairing.findMany({
        where: { roundId },
      });
      const allDone = allPairings.every((p) => p.result !== "NOT_PLAYED");
      if (allDone) {
        await tx.round.update({
          where: { id: roundId },
          data: { status: "COMPLETED" },
        });
        roundCompleted = true;
      } else {
        const someHaveResults = allPairings.some(
          (p) => p.result !== "NOT_PLAYED"
        );
        if (someHaveResults) {
          await tx.round.update({
            where: { id: roundId },
            data: { status: "IN_PROGRESS" },
          });
        }
      }

      // Highlight detection for the winning player (if any).
      // Best-effort: failures here must not block result confirmation, so
      // wrap any non-data-integrity work in try/catch outside the tx.
      const result = submission.claimedResult as GameResult;
      const winnerSide: "white" | "black" | null =
        result === "WHITE_WIN" || result === "WHITE_WIN_FORFEIT"
          ? "white"
          : result === "BLACK_WIN" || result === "BLACK_WIN_FORFEIT"
            ? "black"
            : null;

      if (winnerSide) {
        const winnerPlayerId =
          winnerSide === "white"
            ? submission.pairing.whitePlayerId
            : submission.pairing.blackPlayerId;
        if (winnerPlayerId) {
          const [winner, opponent, currentRound, priorPairings, priorBoardPairings] = await Promise.all([
            tx.player.findUnique({
              where: { id: winnerPlayerId },
              select: { id: true, ratingNational: true, clubNumber: true },
            }),
            tx.player.findUnique({
              where: {
                id:
                  winnerSide === "white"
                    ? submission.pairing.blackPlayerId ?? winnerPlayerId
                    : submission.pairing.whitePlayerId,
              },
              select: { id: true, ratingNational: true, clubNumber: true },
            }),
            tx.round.findUnique({
              where: { id: roundId },
              select: { roundNumber: true, tournament: { select: { rounds: true } } },
            }),
            tx.pairing.findMany({
              where: {
                round: { tournamentId: tournament.id },
                OR: [{ whitePlayerId: winnerPlayerId }, { blackPlayerId: winnerPlayerId }],
                NOT: { id: submission.pairingId },
              },
              select: {
                result: true,
                whitePlayerId: true,
                round: { select: { roundNumber: true } },
              },
              orderBy: { round: { roundNumber: "asc" } },
            }),
            tx.boardPairing.findMany({
              where: {
                teamPairing: { round: { tournamentId: tournament.id } },
                OR: [{ whitePlayerId: winnerPlayerId }, { blackPlayerId: winnerPlayerId }],
              },
              select: {
                result: true,
                whitePlayerId: true,
                teamPairing: { select: { round: { select: { roundNumber: true } } } },
              },
            }),
          ]);

          if (winner && opponent && currentRound) {
            const priorResults = priorResultsForPlayer(
              [
                ...priorPairings.map((p) => ({ result: p.result, whitePlayerId: p.whitePlayerId, roundNumber: p.round.roundNumber })),
                ...priorBoardPairings.map((p) => ({
                  result: p.result,
                  whitePlayerId: p.whitePlayerId,
                  roundNumber: p.teamPairing.round.roundNumber,
                })),
              ],
              winnerPlayerId,
              currentRound.roundNumber,
            );
            const sameClub = !!(winner.clubNumber && opponent.clubNumber && winner.clubNumber === opponent.clubNumber);
            const highlights = detectHighlights({
              playerRating: winner.ratingNational,
              opponentRating: opponent.ratingNational,
              playerWon: true,
              sameClub,
              roundNumber: currentRound.roundNumber,
              totalRounds: currentRound.tournament.rounds,
              priorResults,
              isOnlyTeamWin: false,
            });
            for (const h of highlights) {
              await tx.highlight.create({
                data: {
                  playerId: winnerPlayerId,
                  type: h.type,
                  payload: JSON.parse(JSON.stringify(h.payload)),
                },
              });
              highlightsCreated = true;
            }
          }
        }
      }
    });

    if (roundCompleted) fireNextRoundPaired(tournament.id, submission.pairing.round.roundNumber);

    // Best-effort cache invalidation for the public landing highlights reel.
    // Must never block or throw into result confirmation, so swallow any error
    // (e.g. called outside a static-generation context).
    if (highlightsCreated) {
      try {
        // Next.js 16: revalidateTag now requires a cache-life profile; "max"
        // purges the on-demand unstable_cache tag immediately.
        revalidateTag(LANDING_CACHE_TAGS.highlights, "max");
      } catch {
        // ignore — confirmation already succeeded
      }
    }

    return NextResponse.json({ status: "CONFIRMED" });
  },
);
