import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { route } from "@/lib/api/route";
import { buildEventPayload, readEventCheckoutStatus } from "@/lib/offline/event-sync";
import { refusalResponse, requireEventSyncServer, requireEventSyncUser, syncRateLimit } from "../_shared";
import { tracked } from "@/lib/offline/activity";

type Params = { id: string };

/** The payload of the caller's own open event checkout again (the crash before the local import). */
export const GET = tracked("payload", route<Params>("GET /api/events/[id]/offline/payload", { ns: "common" }, async (request, { id }) => {
  await requireEventSyncServer(id);
  const { userId } = await requireEventSyncUser(request, id);
  await syncRateLimit(userId, id);
  const status = await readEventCheckoutStatus(db, id);
  if (!status?.checkedOut) return refusalResponse({ code: "NOT_CHECKED_OUT", status: 409 });
  if (status.holder?.id !== userId) return refusalResponse({ code: "CHECKOUT_HELD_BY_OTHER", status: 403 });
  return NextResponse.json({ payload: await buildEventPayload(id, db), syncRevision: status.syncRevision });
}));
