import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { pgnOf } from "@/lib/online/mirror";
import { pgnResponse, tournamentGame } from "../../../_actions/shared";

export const dynamic = "force-dynamic";

type Params = { id: string; gameId: string };

/** The game as PGN, running or over. */
export const GET = route<Params>(
  "GET /api/tournaments/[id]/online/games/[gameId]/pgn",
  { ns: "apiError" },
  async (_request, { id, gameId }) => {
    authed(await requireTournamentReadAccess(id));
    const row = await tournamentGame(id, gameId);
    return pgnResponse(pgnOf(row), row);
  },
);
