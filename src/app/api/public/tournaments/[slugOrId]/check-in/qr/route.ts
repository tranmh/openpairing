import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { generateCheckInUrl, generateQRCodeSVG } from "@/lib/qr";
import { getPortalEmail } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { route } from "@/lib/api/route";
import { sameEmail } from "@/lib/email/address";
import { identityOwnsPlayer, portalIdentity } from "@/lib/access-slips/portal-identity";

type Params = { slugOrId: string };

export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/check-in/qr",
  { ns: "apiError" },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json(
        { error: t("tournamentNotFound") },
        { status: 404 }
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

    const url = new URL(request.url);
    const playerId = url.searchParams.get("playerId");
    if (!playerId) {
      return NextResponse.json(
        { error: t("missingPlayerId") },
        { status: 400 }
      );
    }

    // Verify the player belongs to this tournament and to the authenticated
    // email. Accept the same identities as POST /check-in: players added
    // directly by the arbiter (or imported) have no Registration row, only
    // player.email — they must still be able to fetch their own QR code.
    // The portal email is lowercased/trimmed; like the POST handler we
    // compare against the stored values directly.
    const player = await db.player.findUnique({
      where: { id: playerId },
      include: { registration: true },
    });

    if (
      !player ||
      player.tournamentId !== tournament.id ||
      (!identityOwnsPlayer(identity, player) &&
        !(identity.kind === "email" && sameEmail(player.registration?.email, identity.email)))
    ) {
      return NextResponse.json(
        { error: t("playerNotFound") },
        { status: 404 }
      );
    }

    const baseUrl = getServerBaseUrl();
    const slug = tournament.publicSlug || tournament.id;
    const checkInUrl = generateCheckInUrl(baseUrl, slug, playerId, tournament.id);
    const svg = await generateQRCodeSVG(checkInUrl);

    return NextResponse.json({ svg });
  },
);
