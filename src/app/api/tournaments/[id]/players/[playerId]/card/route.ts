import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { authed, route } from "@/lib/api/route";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { loadPlayerCard } from "@/lib/player-card";

type Params = { id: string; playerId: string };

/** GET — a player's card for the result entry: club, ratings, points so far and every game. */
export const GET = route<Params>("GET /api/tournaments/[id]/players/[playerId]/card", { ns: "common" }, async (_request, { id, playerId }) => {
  authed(await requireTournamentReadAccess(id));
  const card = await loadPlayerCard(id, playerId);
  if (!card) {
    const t = await getTranslations("tournamentApi");
    return NextResponse.json({ error: t("playerNotFound") }, { status: 404 });
  }
  return NextResponse.json({ card });
});
