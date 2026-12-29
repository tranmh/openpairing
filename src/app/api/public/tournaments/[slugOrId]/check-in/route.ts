import { NextResponse } from "next/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { getPortalEmail } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { route, validate, isUniqueViolation } from "@/lib/api/route";
import { identityOwnsPlayer, portalIdentity } from "@/lib/access-slips/portal-identity";

const checkInSchema = z.object({
  playerId: z.string().min(1),
});

type Params = { slugOrId: string };

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/check-in",
  // Anonymous endpoint: any ZodError answers 400 apiError.invalidData without
  // details, as the old catch did.
  { ns: "common", validation: { ns: "apiError", key: "invalidData", details: false } },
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
    // The portal stays open after the end (personal reports); the field does not.
    if (tournament.status === "COMPLETED") {
      return NextResponse.json({ error: t("tournamentFinishedNoCheckIn") }, { status: 409 });
    }

    if (!tournament.checkInEnabled) {
      return NextResponse.json(
        { error: t("checkInNotEnabled") },
        { status: 403 }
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

    // Malformed JSON is client-sendable — coalesce to null so the schema
    // parse answers 400 invalidData instead of a 500 (BUG-019).
    const body = await request.json().catch(() => null);
    const { playerId } = validate(checkInSchema, body, {
      ns: "apiError",
      key: "invalidData",
      details: false,
    });

    // Verify player belongs to this email and tournament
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

    // Check if already checked in
    const existing = await db.checkIn.findUnique({
      where: { playerId: player.id },
    });

    if (existing) {
      return NextResponse.json(
        { error: t("alreadyCheckedIn") },
        { status: 409 }
      );
    }

    // Not an upsert: a concurrent duplicate must NOT silently overwrite the
    // first check-in's method/timestamp, and the loser should see the same
    // 409 the pre-check above gives. So create and map the unique-constraint
    // violation (P2002) of two concurrent taps racing past the findUnique
    // pre-check on `playerId @unique` → 409, never a generic 500.
    let checkIn;
    try {
      checkIn = await db.checkIn.create({
        data: {
          playerId: player.id,
          tournamentId: tournament.id,
          method: "MAGIC_LINK",
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return NextResponse.json(
          { error: t("alreadyCheckedIn") },
          { status: 409 }
        );
      }
      throw error;
    }

    return NextResponse.json(checkIn, { status: 201 });
  },
);

// NOTE: The legacy unauthenticated GET QR endpoint that lived here was
// removed — it handed out validly signed check-in QR codes for arbitrary
// playerIds without portal auth or ownership checks. Use the hardened
// sibling at ./qr/route.ts instead (portal cookie + ownership enforced).
