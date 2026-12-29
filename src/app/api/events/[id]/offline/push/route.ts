import { route } from "@/lib/api/route";
import { eventPushFlow, requireEventSyncServer, requireEventSyncUser, syncRateLimit } from "../_shared";
import { tracked } from "@/lib/offline/activity";

type Params = { id: string };

/**
 * Push a whole event (docs/plans/offline-single-binary.md, Phase 3b, C):
 * `{ payload, baseRevision, pushId, client }` → `{ syncRevision,
 * tournaments: { [id]: { registrations, teamRegistrations } }, checkedIn }`.
 * Only the holder; one transaction for the event; a tournament made on the
 * laptop inside the event is created with its ids. Refusals as the
 * tournament push, plus SYNC_EVENT_TOURNAMENT_MISSING / SYNC_PAYLOAD_OTHER_EVENT.
 */
export const POST = tracked("push", route<Params>("POST /api/events/[id]/offline/push", { ns: "common" }, async (request, { id }) => {
  await requireEventSyncServer(id);
  const { userId } = await requireEventSyncUser(request, id);
  await syncRateLimit(userId, id);
  return eventPushFlow(request, { eventId: id, userId, release: false });
}));
