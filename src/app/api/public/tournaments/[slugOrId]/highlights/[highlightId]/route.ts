import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { getPortalEmail, getPortalPlayerId } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { route } from "@/lib/api/route";
import { sameEmail } from "@/lib/email/address";

type Params = { slugOrId: string; highlightId: string };

/**
 * Dismiss an unread highlight for the current portal user. Authorizes via
 * either the email cookie (player.email matches) or the walk-in cookie
 * (player.id matches).
 */
export const PATCH = route<Params>(
  "PATCH /api/public/tournaments/[slugOrId]/highlights/[highlightId]",
  { ns: "apiError" },
  async (_request, { slugOrId, highlightId }) => {
    const t = await getTranslations("apiError");
    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) return NextResponse.json({ error: t("notFound") }, { status: 404 });

    const email = await getPortalEmail(tournament.id);
    const cookiePlayerId = await getPortalPlayerId(tournament.id);
    if (!email && !cookiePlayerId) {
      return NextResponse.json({ error: t("notAuthenticated") }, { status: 401 });
    }

    const highlight = await db.highlight.findUnique({
      where: { id: highlightId },
      include: { player: { select: { id: true, email: true, tournamentId: true } } },
    });
    if (!highlight || highlight.player.tournamentId !== tournament.id) {
      return NextResponse.json({ error: t("notFound") }, { status: 404 });
    }
    const ownerByEmail = sameEmail(highlight.player.email, email);
    const ownerByWalkIn = cookiePlayerId === highlight.player.id;
    if (!ownerByEmail && !ownerByWalkIn) {
      return NextResponse.json({ error: t("forbidden") }, { status: 403 });
    }

    await db.highlight.update({
      where: { id: highlightId },
      data: { dismissedAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  },
);
