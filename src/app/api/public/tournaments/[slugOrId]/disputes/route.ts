import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { getPortalEmail } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import type { GameResult } from "@/generated/prisma/client";
import { resultDisputeRequestSchema } from "@/lib/validations/dispute";
import { logAudit, portalActor } from "@/lib/audit";
import { consumeRateLimit } from "@/lib/rate-limit";
import { route, readJson, validate } from "@/lib/api/route";

// Per-player dispute filings are unbounded by design (no duplicate guard —
// re-filing after an arbiter decision is legitimate), so without a rate
// limit a portal-authed player could flood the dispute queue + audit log.
// Mirrors the sibling portal write surface (images POST): tournament+email.
const DISPUTE_RATE_MAX = 10;
const DISPUTE_RATE_WINDOW_MS = 60_000;

type Params = { slugOrId: string };

const INVALID_REQUEST = { ns: "apiError", key: "invalidRequest" } as const;

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/disputes",
  {
    ns: "apiError",
    // Portal write surface: every other failure (DB included) answers 400
    // invalidRequest, as before the route-helper sweep.
    onError: async (error) => {
      console.error("[disputes] error:", error);
      const t = await getTranslations("apiError");
      return NextResponse.json({ error: t("invalidRequest") }, { status: 400 });
    },
  },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId, { checkout: true });
    if (!tournament) return NextResponse.json({ error: t("notFound") }, { status: 404 });
    // Run on site with the offline app: the laptop is the one writer.
    if (isRunOnSite(tournament)) {
      return NextResponse.json({ error: t("tournamentRunOnSite"), code: RUN_ON_SITE_CODE }, { status: 409 });
    }

    const email = await getPortalEmail(tournament.id);
    if (!email) return NextResponse.json({ error: t("notAuthenticated") }, { status: 401 });

    const rl = await consumeRateLimit(
      `dispute-file:${tournament.id}:${email}`,
      DISPUTE_RATE_MAX,
      DISPUTE_RATE_WINDOW_MS,
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: t("tooManyRequests") },
        { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
      );
    }

    const body = validate(resultDisputeRequestSchema, await readJson(request, INVALID_REQUEST), {
      ...INVALID_REQUEST,
      details: false,
    });

    // Verify the player is one of the disputants and matches the portal email
    const player = await db.player.findFirst({
      where: { id: body.raisedByPlayerId, tournamentId: tournament.id, email },
    });
    if (!player) return NextResponse.json({ error: t("playerNotFound") }, { status: 404 });

    // Verify the disputed game belongs to the resolved tournament and the
    // raising player actually plays in it. Pairing/boardPairing IDs are
    // public (snapshot/portal JSON), so without this check any portal-authed
    // player could file disputes against arbitrary games in any tournament
    // (and the audit event would be logged under the wrong tournament).
    let game: { whitePlayerId: string; blackPlayerId: string | null } | null =
      null;
    // Round state + fallback window anchors for games without any
    // ResultSubmission (arbiter-entered results; every boardPairing — the
    // ResultSubmission model only attaches to Pairing).
    let roundCompleted = false;
    let fallbackAnchors: Date[] = [];
    if (body.pairingId) {
      const pairing = await db.pairing.findUnique({
        where: { id: body.pairingId },
        select: {
          whitePlayerId: true,
          blackPlayerId: true,
          updatedAt: true,
          round: {
            select: { tournamentId: true, status: true, updatedAt: true },
          },
        },
      });
      if (!pairing || pairing.round.tournamentId !== tournament.id) {
        return NextResponse.json({ error: t("pairingNotFound") }, { status: 404 });
      }
      game = pairing;
      roundCompleted = pairing.round.status === "COMPLETED";
      fallbackAnchors = [pairing.round.updatedAt, pairing.updatedAt];
    } else if (body.boardPairingId) {
      const boardPairing = await db.boardPairing.findUnique({
        where: { id: body.boardPairingId },
        select: {
          whitePlayerId: true,
          blackPlayerId: true,
          teamPairing: {
            select: {
              updatedAt: true,
              round: {
                select: { tournamentId: true, status: true, updatedAt: true },
              },
            },
          },
        },
      });
      if (
        !boardPairing ||
        boardPairing.teamPairing.round.tournamentId !== tournament.id
      ) {
        return NextResponse.json({ error: t("pairingNotFound") }, { status: 404 });
      }
      game = boardPairing;
      roundCompleted = boardPairing.teamPairing.round.status === "COMPLETED";
      fallbackAnchors = [
        boardPairing.teamPairing.round.updatedAt,
        boardPairing.teamPairing.updatedAt,
      ];
    }
    if (
      !game ||
      (game.whitePlayerId !== player.id && game.blackPlayerId !== player.id)
    ) {
      return NextResponse.json({ error: t("notPartOfGame") }, { status: 403 });
    }

    // Dispute window (plan B8, docs/plans/player-journey-bundle.md):
    //  - Anchored on the latest CONFIRMED *or* APPROVED submission — covers
    //    BOTH_CONFIRM as well as DIRECT_SUBMIT / arbiter-approved flows.
    //    Past the window the result is no longer disputable (the portal only
    //    offers "Dispute" within `disputeWindowMinutes` after confirmation).
    //  - Without any submission there is no confirmation moment, so per the
    //    plan the result is "locked once dispute window closes AND
    //    Round.status = COMPLETED": once the round (or the tournament as a
    //    terminal superset) is COMPLETED, the window runs from the latest of
    //    the round's and the game's timestamps. Round has no `completedAt`;
    //    `Round.updatedAt` is the codebase-established completion timestamp
    //    (the Activity API sorts COMPLETED rounds by it), and including the
    //    pairing/teamPairing `updatedAt` means a post-completion result
    //    correction reopens the window instead of being undisputable.
    const windowMs = tournament.disputeWindowMinutes * 60 * 1000;
    let submissionAnchor: Date | null = null;
    if (body.pairingId) {
      const sub = await db.resultSubmission.findFirst({
        where: {
          pairingId: body.pairingId,
          status: { in: ["CONFIRMED", "APPROVED"] },
        },
        orderBy: { updatedAt: "desc" },
      });
      submissionAnchor = sub?.updatedAt ?? null;
    }
    if (submissionAnchor) {
      if (Date.now() - submissionAnchor.getTime() > windowMs) {
        return NextResponse.json({ error: t("disputeWindowExpired") }, { status: 409 });
      }
    } else if (roundCompleted || tournament.status === "COMPLETED") {
      const anchor = Math.max(...fallbackAnchors.map((d) => d.getTime()));
      if (Date.now() - anchor > windowMs) {
        return NextResponse.json({ error: t("disputeWindowExpired") }, { status: 409 });
      }
    }

    const dispute = await db.resultDispute.create({
      data: {
        pairingId: body.pairingId,
        boardPairingId: body.boardPairingId,
        raisedByPlayerId: body.raisedByPlayerId,
        claimedResult: body.claimedResult as GameResult,
        reason: body.reason,
      },
    });
    await logAudit({
      tournamentId: tournament.id,
      actor: portalActor(email),
      type: "DISPUTE_OPENED",
      entity: { type: "dispute", id: dispute.id },
      meta: {
        pairingId: body.pairingId ?? null,
        boardPairingId: body.boardPairingId ?? null,
        claimedResult: body.claimedResult,
        reason: body.reason?.slice(0, 200),
      },
    });
    return NextResponse.json(dispute, { status: 201 });
  },
);
