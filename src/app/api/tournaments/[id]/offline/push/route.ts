import { route } from "@/lib/api/route";
import { pushFlow, requireSyncServer, requireSyncWriter, syncRateLimit } from "../_shared";
import { tracked } from "@/lib/offline/activity";

type Params = { id: string };

/**
 * Push the laptop's state (docs/plans/offline-single-binary.md, Phase 3a):
 * `{ payload, baseRevision, pushId, client }` → `{ syncRevision,
 * registrations, teamRegistrations, checkedIn: false }`. Only the user who
 * holds the checkout (an admin does not push for them), still with full
 * access. A repeated `pushId` gets the stored answer again (nothing
 * written). Refusals: SYNC_REVISION_MISMATCH (with the server's
 * `syncRevision`), CHECKOUT_RELEASED, NOT_CHECKED_OUT, CHECKOUT_HELD_BY_OTHER,
 * OFFLINE_APP_OUTDATED / SERVER_OUTDATED, SYNC_PAYLOAD_OTHER_TOURNAMENT,
 * SYNC_TEST_COPY_MISMATCH, SYNC_FIDE_MODE, SYNC_ID_COLLISION, 413
 * SYNC_PAYLOAD_TOO_LARGE. 404 while `offline.syncEnabled` is off and the tournament has no open checkout.
 */
export const POST = tracked("push", route<Params>("POST /api/tournaments/[id]/offline/push", { ns: "common" }, async (request, { id }) => {
  await requireSyncServer(id);
  const { userId } = await requireSyncWriter(request, id);
  await syncRateLimit(userId, id);
  return pushFlow(request, { tournamentId: id, userId, release: false });
}));
