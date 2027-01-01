import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route } from "@/lib/api/route";
import { loadClock } from "@/lib/hall/clock-store";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";

export const dynamic = "force-dynamic";

/** The round clock with the server's time. */
export const GET = route<{ slugOrId: string }>("GET /api/public/tournaments/[slugOrId]/clock", { ns: "apiError" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  if (!tournament) return NextResponse.json({ error: (await getTranslations("apiError"))("tournamentNotFound") }, { status: 404 });
  return NextResponse.json(await loadClock(tournament.id), { headers: { "Cache-Control": "no-store" } });
});
