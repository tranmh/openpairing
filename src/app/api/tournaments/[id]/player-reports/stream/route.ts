import { authed, route } from "@/lib/api/route";
import { sseStream } from "@/lib/api/sse";
import { requireTournamentAccess } from "@/lib/auth-helpers";
import { subscribeHall } from "@/lib/hall/hub";

export const dynamic = "force-dynamic";

/** `changed` (SSE) after every report, clock or hall plan change: the page reads again. */
export const GET = route<{ id: string }>("GET /api/tournaments/[id]/player-reports/stream", { ns: "common" }, async (request, { id }) => {
  authed(await requireTournamentAccess(id));
  return sseStream(request, (send) => subscribeHall(id, () => send("changed", {})));
});
