import { NextResponse } from "next/server";
import { verifyAndSetCookie } from "@/lib/portal-auth";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";
import { getTranslations } from "next-intl/server";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { route } from "@/lib/api/route";

type Params = { slugOrId: string };

export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/portal/verify",
  { ns: "common" },
  async (request, { slugOrId }) => {
    const t = await getTranslations("apiError");

    const url = new URL(request.url);
    const token = url.searchParams.get("token");

    if (!token) {
      return NextResponse.json({ error: t("missingToken") }, { status: 400 });
    }

    const tournament = await resolvePublicTournamentForApi(slugOrId);
    if (!tournament) {
      return NextResponse.json(
        { error: t("tournamentNotFound") },
        { status: 404 }
      );
    }

    const result = await verifyAndSetCookie(token);
    if (!result) {
      return NextResponse.json(
        { error: t("invalidOrExpiredToken") },
        { status: 401 }
      );
    }

    // Verify token belongs to this tournament
    if (result.tournamentId !== tournament.id) {
      return NextResponse.json(
        { error: t("tokenTournamentMismatch") },
        { status: 403 }
      );
    }

    // Redirect to the portal page using the canonical base URL. In production
    // this is hardcoded (getServerBaseUrl) so the redirect can never land on
    // localhost or a proxy-internal host; in dev it follows NEXTAUTH_URL.
    const slug = tournament.publicSlug || tournament.id;
    const baseUrl = getServerBaseUrl();
    return NextResponse.redirect(
      new URL(`/public/tournaments/${slug}/portal`, baseUrl)
    );
  },
);
