import { NextResponse } from "next/server";
import { route } from "@/lib/api/route";
import { toView } from "@/lib/online/store";
import { isGameOver, onlineRefusal, visitorGame } from "../../_actions/shared";

export const dynamic = "force-dynamic";

type Params = { slugOrId: string; gameId: string };

/**
 * The game as its players see it. A visitor without a seat gets it only once
 * it is over (spectators follow a running game on the public Games tab).
 */
export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/online/games/[gameId]",
  { ns: "apiError" },
  async (_request, { slugOrId, gameId }) => {
    const { row, seat } = await visitorGame(slugOrId, gameId);
    if (!seat && !isGameOver(row)) return onlineRefusal("NO_SEAT");
    return NextResponse.json(
      { game: toView(row, new Date()), seat, chatEnabled: row.tournament.onlineChatEnabled },
      { headers: { "Cache-Control": "no-store" } },
    );
  },
);
