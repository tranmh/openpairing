import { NextResponse } from "next/server";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { resultSubmissionApprovalSchema } from "@/lib/validations/result-submission";
import { getTranslations } from "next-intl/server";
import { logAudit, userActor } from "@/lib/audit";
import {
  applyIndividualResults,
  loadRoundPairings,
  lockRoundForResultWrite,
  writeRoundStatus,
} from "@/lib/results/apply";
import { submissionRoundStatus } from "@/lib/results/round-status";
import { koOutcomeChangeBlock, snapshotKoOutcome } from "@/lib/results/ko-later-round";
import { fireNextRoundPaired, roundCompletedBy } from "@/lib/push/next-round";
import { authed, blocked, exit, parseBody, route } from "@/lib/api/route";
import { syncKoTiebreaks } from "@/lib/pairing/round-generation/ko-tiebreak-auto";

type Params = { id: string; submissionId: string };

export const PATCH = route<Params>(
  "PATCH /api/tournaments/[id]/result-submissions/[submissionId]",
  { ns: "common", validation: { ns: "apiError", key: "invalidData", details: false } },
  async (request, { id, submissionId }) => {
    const tApi = await getTranslations("tournamentApi");

    const authResult = authed(await requireTournamentAccess(id));

    const { action, result } = await parseBody(request, resultSubmissionApprovalSchema, {
      ns: "apiError",
      key: "invalidData",
      details: false,
    });

    const submission = await db.resultSubmission.findUnique({
      where: { id: submissionId },
      include: {
        pairing: {
          include: {
            round: { select: { id: true, roundNumber: true, tournamentId: true } },
          },
        },
      },
    });

    if (
      !submission ||
      submission.pairing.round.tournamentId !== id
    ) {
      return NextResponse.json(
        { error: tApi("submissionNotFound") },
        { status: 404 }
      );
    }

    if (submission.status === "APPROVED") {
      return NextResponse.json(
        { error: tApi("submissionAlreadyApproved") },
        { status: 409 }
      );
    }

    const finalResult =
      action === "OVERRIDE" && result
        ? result
        : submission.claimedResult;

    // Atomic: update submission + pairing + round status in one transaction
    const completed = await db.$transaction(async (tx) => {
      // First: serialize with concurrent result writers of this round
      // (lockRoundForResultWrite) — every decision on this submission takes
      // the same round lock, so the re-read below is authoritative: a second
      // approval that passed the check above while the first was running
      // sees APPROVED here and answers the same 409 (the exit rolls back), and
      // the audit's `before` is the game result as it is now.
      const lockedRound = await lockRoundForResultWrite(tx, submission.pairing.round.id);
      const locked = await tx.resultSubmission.findUnique({
        where: { id: submissionId },
        select: { status: true, pairing: { select: { result: true } } },
      });
      // The round (and with it the game and this submission) was deleted
      // while this decision waited: the pre-check's 404, not a P2025 500.
      if (lockedRound === null || !locked) {
        exit(NextResponse.json({ error: tApi("submissionNotFound") }, { status: 404 }));
      }
      const statusBefore = locked.status;
      if (statusBefore === "APPROVED") {
        exit(
          NextResponse.json(
            { error: tApi("submissionAlreadyApproved") },
            { status: 409 }
          ),
        );
      }

      await tx.resultSubmission.update({
        where: { id: submissionId },
        data: { status: "APPROVED" },
      });

      const previousResult = locked.pairing.result;

      // A changed result may give a decided knockout match another winner
      // after a later round was paired from it (FINDING-05): refused, rolled back.
      const koSnapshot =
        previousResult !== "NOT_PLAYED" && previousResult !== finalResult
          ? await snapshotKoOutcome(tx, submission.pairing.round.id)
          : null;
      await applyIndividualResults(tx, [{ pairingId: submission.pairingId, result: finalResult }]);
      const koBlock = await koOutcomeChangeBlock(tx, koSnapshot);
      if (koBlock) blocked(koBlock, id);

      // Not KO-aware and blind to the current status: see submissionRoundStatus.
      const allPairings = await loadRoundPairings(tx, submission.pairing.round.id);
      const roundStatus = submissionRoundStatus(allPairings);
      await writeRoundStatus(tx, submission.pairing.round.id, roundStatus);

      // Override = arbiter chose a different result than the player claimed.
      // Treat that as RESULT_OVERRIDDEN (CRITICAL); a plain approval is the
      // routine RESULT_SUBMISSION_DECIDED event.
      const isOverride = action === "OVERRIDE" && result !== submission.claimedResult;
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(authResult.session),
          type: isOverride ? "RESULT_OVERRIDDEN" : "RESULT_SUBMISSION_DECIDED",
          entity: { type: "pairing", id: submission.pairingId },
          before: { result: previousResult, claimedResult: submission.claimedResult, status: statusBefore },
          after: { result: finalResult, status: "APPROVED" },
          meta: { submissionId, action },
        },
        tx,
      );
      return roundCompletedBy(lockedRound, roundStatus);
    });
    await syncKoTiebreaks(id, submission.pairing.round.roundNumber);
    if (completed) fireNextRoundPaired(id, submission.pairing.round.roundNumber);

    return NextResponse.json({
      status: "APPROVED",
      result: finalResult,
    });
  },
);
