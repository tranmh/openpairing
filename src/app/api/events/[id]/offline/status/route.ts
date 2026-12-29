import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { route } from "@/lib/api/route";
import { readEventCheckoutStatus } from "@/lib/offline/event-sync";
import { requireEventSyncServer, requireEventSyncUser } from "../_shared";
import { tracked } from "@/lib/offline/activity";

type Params = { id: string };

/** The event's checkout state (`{ checkedOut, holder, device, since, lastPushAt, syncRevision }`). */
export const GET = tracked("status", route<Params>("GET /api/events/[id]/offline/status", { ns: "common" }, async (request, { id }) => {
  await requireEventSyncServer(id);
  await requireEventSyncUser(request, id);
  return NextResponse.json(await readEventCheckoutStatus(db, id));
}));
