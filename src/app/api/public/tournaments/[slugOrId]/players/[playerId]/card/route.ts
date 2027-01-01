import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { route } from "@/lib/api/route";
import { loadPublicPlayersOf } from "@/lib/league/public-lineup-players";
import { loadPlayerCard } from "@/lib/player-card";
import { resolvePublicTournament } from "@/lib/public/resolve-tournament";

type Params = { slugOrId: string; playerId: string };

/**
 * GET — the figures and games behind a player's name on the public pages, over
 * the published stages. 404 for a player the public page does not name.
 */
export const GET = route<Params>("GET /api/public/tournaments/[slugOrId]/players/[playerId]/card", { ns: "common" }, async (_request, { slugOrId, playerId }) => {
  const tournament = await resolvePublicTournament(slugOrId);
  const card = (await loadPublicPlayersOf(tournament)).isPublic(tournament.id, playerId) ? await loadPlayerCard(tournament.id, playerId, { publicView: true }) : null;
  if (!card) return NextResponse.json({ error: (await getTranslations("common"))("notFound") }, { status: 404 });
  return NextResponse.json({ card });
});
