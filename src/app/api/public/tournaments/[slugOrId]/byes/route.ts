import { NextResponse } from "next/server";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { getPortalEmail } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { isSystem } from "@/lib/tournament-types";
import { route, readJson, validate, isUniqueViolation } from "@/lib/api/route";
import { emailEquals } from "@/lib/email/address";

// roundId targets an existing Round row; roundNumber additionally covers
// FUTURE rounds for which normal generation has not created a row yet
// (rounds are created lazily when paired).
const requestSchema = z
  .object({
    playerId: z.string().min(1),
    roundId: z.string().min(1).optional(),
    roundNumber: z.number().int().min(1).optional(),
    note: z.string().max(500).optional(),
  })
  .refine((b) => b.roundId || b.roundNumber, {
    message: "roundId or roundNumber required",
  });

type Params = { slugOrId: string };

/**
 * Portal write surface: every failure (malformed body, validation, DB) answers
 * 400 invalidRequest, as before the route-helper sweep.
 */
async function invalidRequest() {
  const t = await getTranslations("apiError");
  return NextResponse.json({ error: t("invalidRequest") }, { status: 400 });
}

const INVALID_REQUEST = { ns: "apiError", key: "invalidRequest" } as const;

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/byes",
  { ns: "apiError", onError: invalidRequest },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId, { checkout: true });
    if (!tournament) return NextResponse.json({ error: t("notFound") }, { status: 404 });
    // Run on site with the offline app: the laptop is the one writer.
    if (isRunOnSite(tournament)) {
      return NextResponse.json({ error: t("tournamentRunOnSite"), code: RUN_ON_SITE_CODE }, { status: 409 });
    }
    // The portal stays open after the end (personal reports); the field does not.
    if (tournament.status === "COMPLETED") {
      return NextResponse.json({ error: t("tournamentFinishedNoByes") }, { status: 409 });
    }
    const email = await getPortalEmail(tournament.id);
    if (!email) return NextResponse.json({ error: t("notAuthenticated") }, { status: 401 });

    // Only SWISS generation consumes ExcludedRound entries; granting a
    // request on any other type would be a silent no-op.
    if (!isSystem(tournament.type, "SWISS")) {
      return NextResponse.json(
        { error: t("byeRequestsNotAvailable") },
        { status: 409 }
      );
    }

    const body = validate(requestSchema, await readJson(request, INVALID_REQUEST), {
      ...INVALID_REQUEST,
      details: false,
    });
    const player = await db.player.findFirst({
      where: { id: body.playerId, tournamentId: tournament.id, email: emailEquals(email) },
    });
    if (!player) return NextResponse.json({ error: t("playerNotFound") }, { status: 404 });

    const existingRound = await db.round.findFirst({
      where: body.roundId
        ? { id: body.roundId, tournamentId: tournament.id }
        : { tournamentId: tournament.id, roundNumber: body.roundNumber },
    });
    if (existingRound?.status === "COMPLETED") {
      return NextResponse.json({ error: t("roundAlreadyCompleted") }, { status: 409 });
    }
    if (existingRound?.status === "IN_PROGRESS") {
      return NextResponse.json({ error: t("roundAlreadyStarted") }, { status: 409 });
    }

    let round = existingRound;
    if (!round) {
      // roundId path requires the row to exist; roundNumber may target a
      // future round — but never beyond the announced round count.
      if (body.roundId || !body.roundNumber || body.roundNumber > tournament.rounds) {
        return NextResponse.json({ error: t("roundNotFound") }, { status: 404 });
      }
      // PENDING placeholder the Swiss generator reuses (PENDING → PAIRED)
      // so the attached ExcludedRound survives. update: {} — an existing
      // row (e.g. from a concurrent request) must not be rewritten.
      round = await db.round.upsert({
        where: {
          tournamentId_roundNumber: {
            tournamentId: tournament.id,
            roundNumber: body.roundNumber,
          },
        },
        create: {
          tournamentId: tournament.id,
          roundNumber: body.roundNumber,
          status: "PENDING",
        },
        update: {},
      });
    }

    const schedule = await db.roundSchedule.findFirst({
      where: { tournamentId: tournament.id, roundNumber: round.roundNumber },
    });
    const cutoffMs = tournament.byeRequestCutoffHours * 60 * 60 * 1000;
    const pastCutoff = !!schedule && schedule.dateTime.getTime() - Date.now() < cutoffMs;

    // An already-PAIRED round has published pairings — the exclusion only
    // takes effect if the arbiter regenerates, so the request must stay
    // PENDING for arbiter review instead of being falsely auto-approved.
    const status =
      existingRound?.status === "PAIRED" || pastCutoff ? "PENDING" : "APPROVED";

    const existing = await db.excludedRound.findUnique({
      where: { playerId_roundId: { playerId: player.id, roundId: round.id } },
    });
    if (existing) {
      return NextResponse.json({ error: t("byeAlreadyRequested") }, { status: 409 });
    }
    // Not atomic with the pre-check: two concurrent taps can both pass it,
    // and the loser's create rejects with P2002 on the playerId_roundId
    // unique key. Map that to the same 409 the pre-check gives instead of
    // the catch-all's misleading 400 (BUG-022; mirrors check-in's Bug B).
    try {
      await db.excludedRound.create({
        data: {
          playerId: player.id,
          roundId: round.id,
          status,
          requestedBy: "PLAYER",
          requestedAt: new Date(),
          note: body.note,
        },
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        return NextResponse.json({ error: t("byeAlreadyRequested") }, { status: 409 });
      }
      throw err;
    }

    return NextResponse.json({ status, roundId: round.id }, { status: 201 });
  },
);

export const DELETE = route<Params>(
  "DELETE /api/public/tournaments/[slugOrId]/byes",
  { ns: "apiError", onError: invalidRequest },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId, { checkout: true });
    if (!tournament) return NextResponse.json({ error: t("notFound") }, { status: 404 });
    // Run on site with the offline app: the laptop is the one writer.
    if (isRunOnSite(tournament)) {
      return NextResponse.json({ error: t("tournamentRunOnSite"), code: RUN_ON_SITE_CODE }, { status: 409 });
    }
    // The portal stays open after the end (personal reports); the field does not.
    if (tournament.status === "COMPLETED") {
      return NextResponse.json({ error: t("tournamentFinishedNoByes") }, { status: 409 });
    }
    const email = await getPortalEmail(tournament.id);
    if (!email) return NextResponse.json({ error: t("notAuthenticated") }, { status: 401 });

    const url = new URL(request.url);
    const playerId = url.searchParams.get("playerId");
    const roundId = url.searchParams.get("roundId");
    if (!playerId || !roundId) {
      return NextResponse.json({ error: t("byePlayerRoundRequired") }, { status: 400 });
    }

    const player = await db.player.findFirst({
      where: { id: playerId, tournamentId: tournament.id, email: emailEquals(email) },
    });
    if (!player) return NextResponse.json({ error: t("playerNotFound") }, { status: 404 });

    // Cancellation decision matrix (mirrors the POST semantics):
    // - PENDING round (pairings not generated yet): always cancellable.
    // - PAIRED round: a still-PENDING request is only awaiting arbiter
    //   review — cancelling it is harmless. An APPROVED/AUTO exclusion is
    //   already reflected in the published pairings; deleting it would not
    //   change them and would silently erase the record explaining the bye,
    //   so the player must go through the arbiter.
    // - IN_PROGRESS/COMPLETED round: never cancellable.
    const round = await db.round.findFirst({
      where: { id: roundId, tournamentId: tournament.id },
    });
    if (round?.status === "COMPLETED") {
      return NextResponse.json({ error: t("roundAlreadyCompleted") }, { status: 409 });
    }
    if (round?.status === "IN_PROGRESS") {
      return NextResponse.json({ error: t("roundAlreadyStarted") }, { status: 409 });
    }
    if (round?.status === "PAIRED") {
      const exclusion = await db.excludedRound.findUnique({
        where: { playerId_roundId: { playerId, roundId } },
      });
      if (exclusion && (exclusion.status === "APPROVED" || exclusion.status === "AUTO")) {
        return NextResponse.json(
          { error: t("byeCancelContactArbiter") },
          { status: 409 }
        );
      }
    }

    await db.excludedRound.deleteMany({
      where: { playerId, roundId, requestedBy: "PLAYER" },
    });
    return NextResponse.json({ ok: true });
  },
);
