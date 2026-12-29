import { NextResponse } from "next/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { getPortalEmail } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { resultDisputeSchema } from "@/lib/validations/result-submission";
import { getTranslations } from "next-intl/server";
import { logAudit, portalActor } from "@/lib/audit";
import { route } from "@/lib/api/route";
import { sameEmail } from "@/lib/email/address";

type Params = { slugOrId: string };

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/results/dispute",
  {
    ns: "common",
    // The schema .parse() below answers 400 without details, as before.
    validation: { ns: "apiError", key: "invalidData", details: false },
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

    if (tournament.resultEntryMode !== "BOTH_CONFIRM") {
      return NextResponse.json(
        { error: t("disputeOnlyBothConfirm") },
        { status: 400 }
      );
    }

    const email = await getPortalEmail(tournament.id);
    if (!email) {
      return NextResponse.json(
        { error: t("notAuthenticated") },
        { status: 401 }
      );
    }

    // Malformed JSON throws a SyntaxError the catch-all would turn into a
    // 500 — coalesce it to null so the Zod parse below answers 400.
    const body = await request.json().catch(() => null);
    const { resultSubmissionId } = resultDisputeSchema.parse(body);

    const submission = await db.resultSubmission.findUnique({
      where: { id: resultSubmissionId },
      include: {
        pairing: {
          include: {
            whitePlayer: { select: { email: true } },
            blackPlayer: { select: { email: true } },
            round: { select: { tournamentId: true } },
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

    // Verify the disputer is the opponent
    const isWhitePlayer = sameEmail(submission.pairing.whitePlayer.email, email);
    const isBlackPlayer = sameEmail(submission.pairing.blackPlayer?.email, email);

    if (!isWhitePlayer && !isBlackPlayer) {
      return NextResponse.json(
        { error: t("notPartOfGame") },
        { status: 403 }
      );
    }

    if (sameEmail(submission.submittedByEmail, email)) {
      return NextResponse.json(
        { error: t("cannotDisputeOwnSubmission") },
        { status: 403 }
      );
    }

    // Conditional flip: a confirm or an arbiter decision may have processed
    // the submission since the check above. One UPDATE re-evaluates its WHERE
    // on the committed row after waiting for that writer, so the flip is
    // atomic without a round lock; count 0 is the check's 409.
    const flipped = await db.resultSubmission.updateMany({
      where: { id: resultSubmissionId, status: "PENDING" },
      data: { status: "DISPUTED" },
    });
    if (flipped.count === 0) {
      return NextResponse.json(
        { error: t("submissionAlreadyProcessed") },
        { status: 409 }
      );
    }

    await logAudit({
      tournamentId: tournament.id,
      actor: portalActor(email),
      type: "DISPUTE_OPENED",
      entity: { type: "resultSubmission", id: resultSubmissionId },
      before: { status: "PENDING" },
      after: { status: "DISPUTED" },
      meta: { pairingId: submission.pairingId, claimedResult: submission.claimedResult },
    });

    return NextResponse.json({ status: "DISPUTED" });
  },
);
