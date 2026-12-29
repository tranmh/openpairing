import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { route } from "@/lib/api/route";
import { readCheckoutStatus } from "@/lib/offline/checkout";
import { parseSyncState } from "@/lib/offline/push-plan";
import { buildSyncPayload } from "@/lib/offline/sync-payload";
import { refusalResponse, requireSyncServer, requireSyncWriter, syncRateLimit } from "../_shared";
import { tracked } from "@/lib/offline/activity";

type Params = { id: string };

/**
 * The payload of the caller's OWN open checkout again (docs/plans/offline-
 * single-binary.md, Phase 3b, A.4): the crash between the server's checkout
 * commit and the laptop's local import leaves the lock held online and
 * nothing on the laptop — "download again" fetches the tournament as it
 * stands (the checkout's state, or the last push's). `{ payload,
 * syncRevision }`. Only the holder, still with full access (the push's
 * guard); refusals NOT_CHECKED_OUT, CHECKOUT_HELD_BY_OTHER,
 * CHECKED_OUT_WITH_EVENT (fetch the event's payload). 404 as the other sync
 * routes. Reads only.
 */
export const GET = tracked("payload", route<Params>("GET /api/tournaments/[id]/offline/payload", { ns: "common" }, async (request, { id }) => {
  await requireSyncServer(id);
  const { userId } = await requireSyncWriter(request, id);
  await syncRateLimit(userId, id);
  const row = await db.tournament.findUniqueOrThrow({ where: { id }, select: { checkedOutById: true, syncState: true } });
  const status = await readCheckoutStatus(db, id);
  if (!status?.checkedOut) return refusalResponse({ code: "NOT_CHECKED_OUT", status: 409 });
  if (row.checkedOutById !== userId) return refusalResponse({ code: "CHECKOUT_HELD_BY_OTHER", status: 403 });
  if (parseSyncState(row.syncState).eventId) return refusalResponse({ code: "CHECKED_OUT_WITH_EVENT", status: 409 });
  const payload = await buildSyncPayload(id);
  return NextResponse.json({ payload, syncRevision: status.syncRevision });
}));
