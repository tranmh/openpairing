import { route } from "@/lib/api/route";
import { sseStream } from "@/lib/api/sse";
import { presenceOf, subscribeGame } from "@/lib/online/hub";
import { watchVisitorSeat } from "@/lib/online/seat-watch";
import { seatedGame, toView } from "@/lib/online/store";
import { requireSeat, visitorGame, visitorIdentity } from "../../../_actions/shared";

export const dynamic = "force-dynamic";

type Params = { slugOrId: string; gameId: string };

/**
 * The live game of a player (SSE): first the game and who is connected,
 * then every `game`, `chat` and `presence` event. The open stream counts as
 * the player being present. A client that sees a version gap re-fetches.
 * Finding 91: the stream re-checks the seat when the tournament's access
 * slips change (and every minute); a seat that is gone ends it with a
 * `revoked` event — the client then reads the game again and is refused.
 */
export const GET = route<Params>(
  "GET /api/public/tournaments/[slugOrId]/online/games/[gameId]/stream",
  { ns: "apiError" },
  async (request, { slugOrId, gameId }) => {
    const { tournament, row, seat } = await visitorGame(slugOrId, gameId);
    const mySeat = await requireSeat(seat);
    const identity = await visitorIdentity(tournament.id);
    const view = toView(row, new Date());
    return sseStream(request, (send, end) => {
      send("game", view);
      let presenceSent = false;
      const unsubscribe = subscribeGame(
        gameId,
        (event) => {
          if (event.type === "game") send("game", event.game);
          else if (event.type === "chat") send("chat", event.message);
          else {
            presenceSent = true;
            send("presence", event.presence);
          }
        },
        { seat: mySeat },
      );
      // Joining announced the presence already when it changed it.
      if (!presenceSent) send("presence", presenceOf(gameId));
      const stopWatch = watchVisitorSeat({
        tournamentId: tournament.id,
        identity,
        game: seatedGame(row),
        seat: mySeat,
        onLost: () => {
          send("revoked", { code: "NO_SEAT" });
          end();
        },
      });
      return () => {
        stopWatch();
        unsubscribe();
      };
    });
  },
);
