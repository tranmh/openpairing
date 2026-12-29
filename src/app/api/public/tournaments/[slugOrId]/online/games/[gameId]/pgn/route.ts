import { route } from "@/lib/api/route";
import { pgnOf } from "@/lib/online/mirror";
import { isGameOver, onlineRefusal, pgnResponse, visitorGame } from "../../../_actions/shared";

export const dynamic = "force-dynamic";

type Params = { slugOrId: string; gameId: string };

/** The game as PGN: for its players, and for anyone once it is over. */
export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/online/games/[gameId]/pgn",
  { ns: "apiError" },
  async (_request, { slugOrId, gameId }) => {
    const { row, seat } = await visitorGame(slugOrId, gameId);
    if (!seat && !isGameOver(row)) return onlineRefusal("NO_SEAT");
    return pgnResponse(pgnOf(row), row);
  },
);
