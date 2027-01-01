import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route } from "@/lib/api/route";
import { loadHallView } from "@/lib/hall/public-hall";
import { resolvePublicTournamentForApi } from "@/lib/public/resolve-public-tournament";

export const dynamic = "force-dynamic";

/** The hall plan and the tables of the current round. */
export const GET = route<{ slugOrId: string }>("GET /api/public/tournaments/[slugOrId]/hall", { ns: "apiError" }, async (_request, { slugOrId }) => {
  const tournament = await resolvePublicTournamentForApi(slugOrId);
  if (!tournament) return NextResponse.json({ error: (await getTranslations("apiError"))("tournamentNotFound") }, { status: 404 });
  return NextResponse.json(await loadHallView(tournament.id, true), { headers: { "Cache-Control": "no-store" } });
});
