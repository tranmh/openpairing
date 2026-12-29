import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { listPlayerGames } from "@/lib/online/archive";
import { onlineTournament, visitorPlayerIds } from "../_actions/shared";

export const dynamic = "force-dynamic";

type Params = { slugOrId: string };

/** The visitor's games of the tournament, newest round first (portal "My games"). */
export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/online/mine",
  { ns: "apiError" },
  async (_request, { slugOrId }) => {
    const tournament = await onlineTournament(slugOrId);
    const playerIds = await visitorPlayerIds(tournament.id);
    const games = await listPlayerGames(tournament.id, playerIds);
    return NextResponse.json({ games }, { headers: { "Cache-Control": "no-store" } });
  },
);
