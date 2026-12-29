import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { authed, route } from "@/lib/api/route";
import { sseStream } from "@/lib/api/sse";
import { subscribeTournament } from "@/lib/online/hub";

export const dynamic = "force-dynamic";

type Params = { id: string };

/**
 * Every game event of the tournament (SSE): `game` (the view) and `chat`
 * (`{ gameId, message }`). Nothing initial: the client GETs the overview.
 */
export const GET = route<Params>("GET /api/tournaments/[id]/online/stream", { ns: "apiError" }, async (request, { id }) => {
  authed(await requireTournamentReadAccess(id));
  return sseStream(request, (send) =>
    subscribeTournament(id, (event) => {
      if (event.type === "game") send("game", event.game);
      else send("chat", { gameId: event.gameId, message: event.message });
    }),
  );
});
