import { NextResponse } from "next/server";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { getPortalEmail } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { portalActor } from "@/lib/audit";
import { parseBody, route } from "@/lib/api/route";
import { emailEquals } from "@/lib/email/address";
import { withdrawPlayer } from "@/lib/player-reports/store";
import { fillFreedPlaces } from "@/lib/registration/waitlist";

const schema = z.object({
  playerId: z.string().min(1),
  reason: z.string().max(500).optional(),
});

type Params = { slugOrId: string };

// Every failure past the guards — malformed JSON, schema failure, DB error —
// has always answered 400 invalidRequest (no details, no alert); keep that.
export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/withdraw",
  {
    ns: "apiError",
    onError: async () => {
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
    // The portal stays open after the end (personal reports); the field does not.
    if (tournament.status === "COMPLETED") {
      return NextResponse.json({ error: t("tournamentFinishedNoWithdraw") }, { status: 409 });
    }

    const email = await getPortalEmail(tournament.id);
    if (!email) return NextResponse.json({ error: t("notAuthenticated") }, { status: 401 });

    const body = await parseBody(
      request,
      schema,
      { ns: "apiError", key: "invalidRequest", details: false },
      { ns: "apiError", key: "invalidRequest" },
    );
    const player = await db.player.findFirst({
      where: { id: body.playerId, tournamentId: tournament.id, email: emailEquals(email) },
    });
    if (!player) return NextResponse.json({ error: t("playerNotFound") }, { status: 404 });
    if (player.withdrawnAt) return NextResponse.json({ error: t("alreadyWithdrawn") }, { status: 409 });

    // Out of every following round; the arbiter sees it at the running game.
    await withdrawPlayer(tournament.id, player.id, body.reason, portalActor(email));
    await fillFreedPlaces(tournament.id);
    return NextResponse.json({ ok: true });
  },
);
