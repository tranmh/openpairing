import { NextResponse } from "next/server";
import { z } from "zod";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { isRunOnSite, RUN_ON_SITE_CODE } from "@/lib/public/run-on-site";
import { getPortalEmail } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { route, readJson, validate } from "@/lib/api/route";
import { emailEquals } from "@/lib/email/address";

const schema = z.object({
  playerId: z.string().min(1),
  rulesVersion: z.string().min(1),
});

type Params = { slugOrId: string };

export const POST = route<Params>(
  "POST /api/public/tournaments/[slugOrId]/accept-rules",
  {
    ns: "apiError",
    // Portal write surface: every failure (malformed body, validation, DB)
    // answers 400 invalidRequest, as before the route-helper sweep.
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
      return NextResponse.json({ error: t("tournamentFinishedNoRulesChange") }, { status: 409 });
    }

    const email = await getPortalEmail(tournament.id);
    if (!email) return NextResponse.json({ error: t("notAuthenticated") }, { status: 401 });

    const body = validate(
      schema,
      await readJson(request, { ns: "apiError", key: "invalidRequest" }),
      { ns: "apiError", key: "invalidRequest", details: false },
    );
    const player = await db.player.findFirst({
      where: { id: body.playerId, tournamentId: tournament.id, email: emailEquals(email) },
    });
    if (!player) return NextResponse.json({ error: t("playerNotFound") }, { status: 404 });

    if (body.rulesVersion !== tournament.rulesVersion) {
      return NextResponse.json({ error: t("rulesVersionMismatch") }, { status: 409 });
    }

    await db.player.update({
      where: { id: player.id },
      data: { acceptedRulesVersion: body.rulesVersion },
    });
    return NextResponse.json({ ok: true });
  },
);
