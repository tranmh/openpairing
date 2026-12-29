import { route } from "@/lib/api/route";
import { eventPushFlow, requireEventSyncServer, requireEventSyncUser, syncRateLimit } from "../_shared";
import { tracked } from "@/lib/offline/activity";

type Params = { id: string };

/** Check in a whole event: the push and the release of every lock in one transaction (payload optional). */
export const POST = tracked("checkin", route<Params>("POST /api/events/[id]/offline/checkin", { ns: "common" }, async (request, { id }) => {
  await requireEventSyncServer(id);
  const { userId } = await requireEventSyncUser(request, id);
  await syncRateLimit(userId, id);
  return eventPushFlow(request, { eventId: id, userId, release: true });
}));
