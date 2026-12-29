import { route } from "@/lib/api/route";
import { pushFlow, requireSyncServer, requireSyncWriter, syncRateLimit } from "../_shared";
import { tracked } from "@/lib/offline/activity";

type Params = { id: string };

/**
 * Check in (docs/plans/offline-single-binary.md, Phase 3a): a push and the
 * release of the checkout in one transaction. The payload is optional:
 * without one ("check in without changes") only the lock goes, when
 * `baseRevision` matches. Same body, answer and refusals as the push
 * (`checkedIn: true`).
 */
export const POST = tracked("checkin", route<Params>("POST /api/tournaments/[id]/offline/checkin", { ns: "common" }, async (request, { id }) => {
  await requireSyncServer(id);
  const { userId } = await requireSyncWriter(request, id);
  await syncRateLimit(userId, id);
  return pushFlow(request, { tournamentId: id, userId, release: true });
}));
