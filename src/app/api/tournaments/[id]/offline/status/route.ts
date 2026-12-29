import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { route } from "@/lib/api/route";
import { readCheckoutStatus } from "@/lib/offline/checkout";
import { attributed, requireSyncServer } from "../_shared";
import { tracked } from "@/lib/offline/activity";

type Params = { id: string };

/**
 * The checkout state (docs/plans/offline-single-binary.md, Phase 3a):
 * `{ checkedOut, holder, device, since, lastPushAt, syncRevision }` for the
 * dashboard banner and the binary. Read access (every arbiter may see who
 * runs a tournament offline). 404 while `offline.syncEnabled` is off and the tournament has no open checkout.
 */
export const GET = tracked("status", route<Params>("GET /api/tournaments/[id]/offline/status", { ns: "common" }, async (request, { id }) => {
  await requireSyncServer(id);
  await attributed(request, { targetType: "tournament", targetId: id }, await requireTournamentReadAccess(id));
  const status = await readCheckoutStatus(db, id);
  return NextResponse.json(status);
}));
