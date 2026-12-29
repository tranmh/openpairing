import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { getPortalEmail, getPortalPlayerId } from "@/lib/portal-auth";
import { db } from "@/lib/db";
import { buildReportData, renderReportHtml } from "@/lib/reports/player-report";
import { errorResponse } from "@/lib/api-error";
import { route } from "@/lib/api/route";
import { sameEmail } from "@/lib/email/address";

type Params = { slugOrId: string; playerId: string };
const LABEL = "GET /api/public/tournaments/[slugOrId]/players/[playerId]/report.pdf";

/**
 * Personal tournament report — gated by the portal cookie (email or walk-in).
 * Currently returns an HTML report so the flow is testable end-to-end
 * without @react-pdf/renderer installed. Phase 3 follow-up: swap to PDF.
 * The record of a finished tournament (docs/plans/player-journey-bundle.md,
 * C1): 409 REPORT_NOT_YET_AVAILABLE before COMPLETED; the answer is
 * `private, no-store` (the player's results behind the portal cookie).
 */
export const GET = route<Params>(LABEL, { ns: "apiError" }, async (_request, { slugOrId, playerId }) => {
  const t = await getTranslations("apiError");
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  if (!tournament) return NextResponse.json({ error: t("notFound") }, { status: 404 });
  if (tournament.status !== "COMPLETED") {
    return NextResponse.json(
      { error: t("reportNotYetAvailable"), code: "REPORT_NOT_YET_AVAILABLE" },
      { status: 409 },
    );
  }

  const email = await getPortalEmail(tournament.id);
  const cookiePlayerId = await getPortalPlayerId(tournament.id);

  // Authorize: email cookie owner must own this player, OR walk-in cookie matches the player
  const player = await db.player.findUnique({
    where: { id: playerId },
    select: { id: true, email: true, tournamentId: true, preferredLocale: true },
  });
  if (!player || player.tournamentId !== tournament.id) {
    return NextResponse.json({ error: t("playerNotFound") }, { status: 404 });
  }
  const ownerByEmail = sameEmail(player.email, email);
  const ownerByWalkIn = cookiePlayerId === player.id;
  if (!ownerByEmail && !ownerByWalkIn) {
    return NextResponse.json({ error: t("forbidden") }, { status: 403 });
  }

  const data = await buildReportData(tournament.id, player.id);
  if (!data) return errorResponse(500, t("reportUnavailable"), { route: LABEL });

  const html = await renderReportHtml(data, player.preferredLocale);
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-store" },
  });
});
