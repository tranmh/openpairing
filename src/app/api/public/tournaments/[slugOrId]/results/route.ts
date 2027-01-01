import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { getPortalEmail } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { resultSubmissionSchema } from "@/lib/validations/result-submission";
import { logAudit } from "@/lib/audit";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { exit, route } from "@/lib/api/route";
import { lockRoundForResultWrite } from "@/lib/results/apply";
import { fireNextRoundPaired } from "@/lib/push/next-round";
import { identityActor, identityOwnsPlayer, identitySubmitter, portalIdentity } from "@/lib/access-slips/portal-identity";
import { ENCOUNTER_PLAYER_RESULTS_CODE, ENCOUNTER_PLAYER_RESULTS_KEY, isEncounterRound } from "@/lib/encounter/player-results";
import { acceptsPlayerResults, ONLINE_PLAY_RESULTS_CODE, ONLINE_PLAY_RESULTS_KEY } from "@/lib/online/player-results";

/**
 * Thrown inside a transaction when a conditional write loses a race
 * (the friendly pre-checks above the transactions already returned 4xx for
 * the common cases; the in-tx guards are the authoritative ones —
 * ResultSubmission has no unique constraint on pairingId, so duplicate
 * prevention is best-effort re-checking inside the transaction).
 */
class ConflictError extends Error {
  constructor(
    readonly messageKey: "resultAlreadyEntered" | "submissionExists",
  ) {
    super(messageKey);
    this.name = "ConflictError";
  }
}

type Params = { slugOrId: string };

/** 400 roundAlreadyCompleted — the pre-check and its repeat under the round lock. */
function roundCompletedResponse(t: (key: "roundAlreadyCompleted") => string) {
  return NextResponse.json(
    { error: t("roundAlreadyCompleted") },
    { status: 400 }
  );
}

/**
 * 404 pairingNotFound (the pre-check's answer) when the round — and with it
 * the game — is gone once the round lock is granted.
 */
function pairingGoneResponse(t: (key: "pairingNotFound") => string) {
  return NextResponse.json({ error: t("pairingNotFound") }, { status: 404 });
}

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/results",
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
    const { pairingId, claimedResult, playerId } =
      resultSubmissionSchema.parse(body);

    // Verify player belongs to this email
    const player = await db.player.findUnique({
      where: { id: playerId },
    });

    if (
      !player ||
      player.tournamentId !== tournament.id ||
      !identityOwnsPlayer(identity, player)
    ) {
      return NextResponse.json(
        { error: t("playerNotLinkedToEmail") },
        { status: 403 }
      );
    }

    // Verify pairing exists and includes this player
    const pairing = await db.pairing.findUnique({
      where: { id: pairingId },
      include: {
        round: true,
        whitePlayer: { select: { id: true, email: true, name: true } },
        blackPlayer: { select: { id: true, email: true, name: true } },
      },
    });

    if (!pairing || pairing.round.tournamentId !== tournament.id) {
      return NextResponse.json(
        { error: t("pairingNotFound") },
        { status: 404 }
      );
    }

    // Must be part of this pairing
    if (
      pairing.whitePlayerId !== playerId &&
      pairing.blackPlayerId !== playerId
    ) {
      return NextResponse.json(
        { error: t("notPartOfPairing") },
        { status: 403 }
      );
    }

    // Cannot submit for BYE pairings
    if (!pairing.blackPlayerId) {
      return NextResponse.json(
        { error: t("cannotSubmitForBye") },
        { status: 400 }
      );
    }

    // Encounters are entered game by game, by the arbiter (docs/plans/swiss-encounters.md).
    if (await isEncounterRound(db, tournament, pairing.round)) {
      return NextResponse.json(
        { error: t(ENCOUNTER_PLAYER_RESULTS_KEY), code: ENCOUNTER_PLAYER_RESULTS_CODE },
        { status: 409 },
      );
    }

    // Cannot submit if round is COMPLETED (repeated under the round lock in
    // the transactions below)
    if (pairing.round.status === "COMPLETED") {
      return roundCompletedResponse(t);
    }

    // Cannot submit if result already entered
    if (pairing.result !== "NOT_PLAYED") {
      return NextResponse.json(
        { error: t("resultAlreadyEntered") },
        { status: 409 }
      );
    }

    // Check for existing pending/confirmed submission
    const existingSubmission = await db.resultSubmission.findFirst({
      where: {
        pairingId,
        status: { in: ["PENDING", "CONFIRMED", "APPROVED"] },
      },
    });

    if (existingSubmission) {
      return NextResponse.json(
        {
          error: t("submissionExists"),
        },
        { status: 409 }
      );
    }

    const resultEntryMode = tournament.resultEntryMode;

    if (resultEntryMode === "DIRECT_SUBMIT") {
      const { submission, completed } = await db.$transaction(async (tx) => {
        // First: serialize with concurrent result writers of this round, so
        // updateRoundStatus below sees their committed games
        // (lockRoundForResultWrite) — and repeat the COMPLETED pre-check on
        // the status as locked: the round may have been completed while this
        // submission waited (same 400; the exit rolls back).
        const lockedStatus = await lockRoundForResultWrite(tx, pairing.roundId);
        if (lockedStatus === null) exit(pairingGoneResponse(t));
        if (lockedStatus === "COMPLETED") exit(roundCompletedResponse(t));
        // Conditional write: only flips the result if it is still unset.
        // Count 0 means a concurrent submit/arbiter entry won the race
        // after the friendly pre-checks above — abort with 409.
        const pairingWrite = await tx.pairing.updateMany({
          where: { id: pairingId, result: "NOT_PLAYED" },
          data: { result: claimedResult as never },
        });
        if (pairingWrite.count === 0) {
          throw new ConflictError("resultAlreadyEntered");
        }

        const sub = await tx.resultSubmission.create({
          data: {
            claimedResult: claimedResult as never,
            status: "APPROVED",
            submittedByEmail: identitySubmitter(identity),
            submittedForPlayerId: playerId,
            pairingId,
          },
        });

        // The round was not COMPLETED under the lock: COMPLETED now = completed by this write.
        const completed = (await updateRoundStatus(pairing.roundId, tx)) === "COMPLETED";

        await logAudit(
          {
            tournamentId: tournament.id,
            actor: identityActor(identity),
            type: "RESULT_ENTERED",
            entity: { type: "pairing", id: pairingId },
            before: { result: pairing.result },
            after: { result: claimedResult },
            meta: { mode: "DIRECT_SUBMIT", playerId, roundNumber: pairing.round.roundNumber },
          },
          tx,
        );

        return { submission: sub, completed };
      });
      if (completed) fireNextRoundPaired(tournament.id, pairing.round.roundNumber);

      return NextResponse.json(submission, { status: 201 });
    }

    // ARBITER_APPROVE or BOTH_CONFIRM: create pending submission.
    // Re-check for a duplicate inside the transaction right before creating:
    // there is no unique constraint on pairingId, but the round lock taken
    // first serializes every submission for the round's games, which makes
    // this re-check authoritative.
    const submission = await db.$transaction(async (tx) => {
      // Round lock first: every submission for a game of this round takes it,
      // so a concurrent submission for the same game has committed before the
      // re-check below runs, and the re-check finds it. The COMPLETED
      // pre-check is repeated on the status as locked.
      const lockedStatus = await lockRoundForResultWrite(tx, pairing.roundId);
      if (lockedStatus === null) exit(pairingGoneResponse(t));
      if (lockedStatus === "COMPLETED") exit(roundCompletedResponse(t));
      const duplicate = await tx.resultSubmission.findFirst({
        where: {
          pairingId,
          status: { in: ["PENDING", "CONFIRMED", "APPROVED"] },
        },
      });
      if (duplicate) {
        throw new ConflictError("submissionExists");
      }

      return tx.resultSubmission.create({
        data: {
          claimedResult: claimedResult as never,
          status: "PENDING",
          submittedByEmail: identitySubmitter(identity),
          submittedForPlayerId: playerId,
          pairingId,
        },
      });
    });

    // For BOTH_CONFIRM, send email to opponent
    if (resultEntryMode === "BOTH_CONFIRM") {
      const opponent =
        playerId === pairing.whitePlayerId
          ? pairing.blackPlayer
          : pairing.whitePlayer;

      if (opponent?.email) {
        const { sendEmail } = await import("@/lib/email");
        const { resultConfirmationRequestEmail } = await import(
          "@/lib/email-templates"
        );

        const baseUrl =
          getServerBaseUrl();
        const slug = tournament.publicSlug || tournament.id;
        const portalUrl = `${baseUrl}/public/tournaments/${slug}/portal`;

        // Labels for the 3 claimable results only (equal in both RESULT_DISPLAY tables); anything else would read "½ - ½".
        const resultLabel =
          claimedResult === "WHITE_WIN"
            ? "1 - 0"
            : claimedResult === "BLACK_WIN"
              ? "0 - 1"
              : "½ - ½";

        await sendEmail({
          to: opponent.email,
          subject: `${(await getTranslations("email"))("resultConfirmSubject")} - ${tournament.name}`,
          html: await resultConfirmationRequestEmail(
            tournament.name,
            player.name,
            resultLabel,
            portalUrl
          ),
        });
      }
    }

    return NextResponse.json(submission, { status: 201 });
  },
);

/** Writes the round's status after a direct submission; returns the status written (null = none). */
async function updateRoundStatus(
  roundId: string,
  tx: Parameters<Parameters<typeof db.$transaction>[0]>[0]
): Promise<"COMPLETED" | "IN_PROGRESS" | null> {
  const allPairings = await tx.pairing.findMany({
    where: { roundId },
  });

  const allHaveResults = allPairings.every(
    (p) => p.result !== "NOT_PLAYED"
  );
  const someHaveResults = allPairings.some(
    (p) => p.result !== "NOT_PLAYED"
  );

  if (allHaveResults) {
    await tx.round.update({
      where: { id: roundId },
      data: { status: "COMPLETED" },
    });
    return "COMPLETED";
  } else if (someHaveResults) {
    await tx.round.update({
      where: { id: roundId },
      data: { status: "IN_PROGRESS" },
    });
    return "IN_PROGRESS";
  }
  return null;
}
