import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { db } from "@/lib/db";
import { resultSubmissionSchema } from "@/lib/validations/result-submission";
import { KIOSK_SUBMIT_EMAIL_SENTINEL } from "@/lib/validations/kiosk-config";
import { isTeamTournament } from "@/lib/tournament-types";
import { consumeRateLimit } from "@/lib/rate-limit";
import type { GameResult } from "@/generated/prisma/enums";
import { lockRoundForResultWrite } from "@/lib/results/apply";
import { exit, route, validate } from "@/lib/api/route";
import { ENCOUNTER_PLAYER_RESULTS_CODE, ENCOUNTER_PLAYER_RESULTS_KEY, isEncounterRound } from "@/lib/encounter/player-results";
import { acceptsPlayerResults, ONLINE_PLAY_RESULTS_CODE, ONLINE_PLAY_RESULTS_KEY } from "@/lib/online/player-results";

/**
 * Thrown inside the transaction when the duplicate re-check loses a race
 * (the friendly pre-check above already returned 409 for the common case;
 * the in-tx re-check under the round lock is the authoritative guard).
 */
class DuplicateSubmissionError extends Error {
  constructor() {
    super("submissionExists");
    this.name = "DuplicateSubmissionError";
  }
}

const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const PER_IP_LIMIT = 30;
const PER_TOURNAMENT_LIMIT = 200;

function getIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}

type Params = { slugOrId: string };

/** Kiosk submissions are accepted while the round is PAIRED or IN_PROGRESS. */
function roundOpenForSubmission(status: string): boolean {
  return status === "PAIRED" || status === "IN_PROGRESS";
}

/** 400 roundAlreadyCompleted — the pre-check and its repeat under the round lock. */
function roundCompletedResponse(t: (key: "roundAlreadyCompleted") => string) {
  return NextResponse.json({ error: t("roundAlreadyCompleted") }, { status: 400 });
}

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/kiosk/submit-result",
  {
    ns: "common",
    validation: { ns: "apiError", key: "invalidData", details: false },
    onError: async (error) => {
      if (error instanceof DuplicateSubmissionError) {
        const t = await getTranslations("apiError");
        return NextResponse.json(
          { error: t("submissionExists") },
          { status: 409 },
        );
      }
    },
  },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const tk = await getTranslations("kiosk");

    const tournament = await resolvePublicTournamentForApi(slugOrId, { checkout: true });
    if (!tournament) {
      return NextResponse.json(
        { error: t("tournamentNotFound") },
        { status: 404 },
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

    if (isTeamTournament(tournament.type)) {
      return NextResponse.json(
        { error: tk("submitNotAvailableForTeam") },
        { status: 400 },
      );
    }

    const ip = getIp(request);
    const rlIp = await consumeRateLimit(
      `kiosk-submit:ip:${ip}`,
      PER_IP_LIMIT,
      FIFTEEN_MIN_MS,
    );
    if (!rlIp.allowed) {
      return NextResponse.json(
        { error: t("tooManyRequests") },
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil(rlIp.retryAfterMs / 1000)),
          },
        },
      );
    }

    const rlT = await consumeRateLimit(
      `kiosk-submit:tournament:${tournament.id}`,
      PER_TOURNAMENT_LIMIT,
      FIFTEEN_MIN_MS,
    );
    if (!rlT.allowed) {
      return NextResponse.json(
        { error: t("tooManyRequests") },
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil(rlT.retryAfterMs / 1000)),
          },
        },
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: t("invalidData") }, { status: 400 });
    }

    const { pairingId, claimedResult, playerId } = validate(resultSubmissionSchema, body, {
      ns: "apiError",
      key: "invalidData",
      details: false,
    });

    const player = await db.player.findUnique({ where: { id: playerId } });
    if (!player || player.tournamentId !== tournament.id) {
      return NextResponse.json(
        { error: tk("playerNotInTournament") },
        { status: 403 },
      );
    }

    const pairing = await db.pairing.findUnique({
      where: { id: pairingId },
      include: { round: true },
    });
    if (!pairing || pairing.round.tournamentId !== tournament.id) {
      return NextResponse.json(
        { error: t("pairingNotFound") },
        { status: 404 },
      );
    }

    if (
      pairing.whitePlayerId !== playerId &&
      pairing.blackPlayerId !== playerId
    ) {
      return NextResponse.json(
        { error: t("notPartOfPairing") },
        { status: 403 },
      );
    }

    if (!pairing.blackPlayerId) {
      return NextResponse.json(
        { error: t("cannotSubmitForBye") },
        { status: 400 },
      );
    }

    // Encounters are entered game by game, by the arbiter (docs/plans/swiss-encounters.md).
    if (await isEncounterRound(db, tournament, pairing.round)) {
      return NextResponse.json(
        { error: t(ENCOUNTER_PLAYER_RESULTS_KEY), code: ENCOUNTER_PLAYER_RESULTS_CODE },
        { status: 409 },
      );
    }

    // Repeated under the round lock in the transaction below.
    if (!roundOpenForSubmission(pairing.round.status)) {
      return roundCompletedResponse(t);
    }

    if (pairing.result !== "NOT_PLAYED") {
      return NextResponse.json(
        { error: t("resultAlreadyEntered") },
        { status: 409 },
      );
    }

    const existing = await db.resultSubmission.findFirst({
      where: {
        pairingId,
        status: { in: ["PENDING", "CONFIRMED", "APPROVED"] },
      },
    });
    if (existing) {
      return NextResponse.json(
        { error: t("submissionExists") },
        { status: 409 },
      );
    }

    // Re-check for a duplicate inside the transaction right before creating.
    // There is no unique constraint on pairingId; the round lock taken first
    // makes the re-check authoritative: every ResultSubmission creator (portal
    // submit, this kiosk submit, broadcast suggestions) takes it before its
    // own re-check, so a concurrent submission for the same game has
    // committed before this re-check runs, and it finds that row.
    const submission = await db.$transaction(async (tx) => {
      const lockedStatus = await lockRoundForResultWrite(tx, pairing.roundId);
      // The round (and its games) vanished while this submit waited: the
      // pre-check's 404 for a missing pairing.
      if (lockedStatus === null) {
        exit(NextResponse.json({ error: t("pairingNotFound") }, { status: 404 }));
      }
      if (!roundOpenForSubmission(lockedStatus)) exit(roundCompletedResponse(t));
      const duplicate = await tx.resultSubmission.findFirst({
        where: {
          pairingId,
          status: { in: ["PENDING", "CONFIRMED", "APPROVED"] },
        },
      });
      if (duplicate) {
        throw new DuplicateSubmissionError();
      }

      return tx.resultSubmission.create({
        data: {
          claimedResult: claimedResult as GameResult,
          status: "PENDING",
          submittedByEmail: KIOSK_SUBMIT_EMAIL_SENTINEL,
          submittedForPlayerId: playerId,
          pairingId,
        },
      });
    });

    return NextResponse.json(
      { ok: true, submissionId: submission.id },
      { status: 201 },
    );
  },
);
