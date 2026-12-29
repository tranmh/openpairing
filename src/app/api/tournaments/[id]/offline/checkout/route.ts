import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireConfigPermission, requireOwnerPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { parseBody, pass, route } from "@/lib/api/route";
import { checkoutTx, releaseCheckoutTx } from "@/lib/offline/checkout";
import { versionRefusal } from "@/lib/offline/push-plan";
import { readSyncVersion } from "@/lib/offline/sync-payload";
import { checkoutBodySchema, releaseBodySchema } from "@/lib/offline/sync-requests";
import { attributed, refusalResponse, requireSyncServer, syncRateLimit } from "../_shared";
import { noteSyncActor, tracked } from "@/lib/offline/activity";

type Params = { id: string };


/**
 * Take the tournament offline (docs/plans/offline-single-binary.md, Phase 3a):
 * `{ device, client? }` → `{ payload, syncRevision, serverVersion }`. Owner,
 * a collaborator with full access, or an admin (`requireConfigPermission`:
 * the laptop takes the settings too; an OPERATIONS collaborator or a
 * read-only arbiter may not). Test copies may be checked out (a rehearsal
 * offline); the push keeps the flag. 404 while `offline.syncEnabled` is off
 * (a checkout already open keeps its other routes, `requireSyncServer`).
 * Refusals: ALREADY_CHECKED_OUT (who / device / since),
 * CHECKOUT_ONLINE_GAMES_RUNNING, OFFLINE_APP_OUTDATED / SERVER_OUTDATED.
 */
export const POST = tracked("checkout", route<Params>("POST /api/tournaments/[id]/offline/checkout", { ns: "common" }, async (request, { id }) => {
  await requireSyncServer(id, { newCheckout: true });
  const { permission, session } = await attributed(request, { targetType: "tournament", targetId: id }, await requireTournamentAccess(id, { offlineSync: true }));
  pass(await requireConfigPermission(permission));
  await syncRateLimit(session.user.id, id);
  const body = await parseBody(request, checkoutBodySchema, { ns: "common", key: "validationFailed" });
  noteSyncActor(request, { device: body.device });
  const serverVersion = await readSyncVersion(db);
  const skew = body.client ? versionRefusal(body.client, serverVersion) : null;
  if (skew) return refusalResponse(skew);

  const outcome = await db.$transaction(async (tx) => {
    const result = await checkoutTx(tx, { tournamentId: id, userId: session.user.id, device: body.device });
    if (result.kind === "checkedOut") {
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "TOURNAMENT_STATUS_CHANGED",
          entity: { type: "tournament", id },
          meta: { offlineSync: "checkout", device: body.device, syncRevision: result.syncRevision },
        },
        tx,
      );
    }
    return result;
  }, TOURNAMENT_WRITE_TX);
  if (outcome.kind === "refuse") return refusalResponse(outcome.refusal);
  return NextResponse.json({ payload: outcome.payload, syncRevision: outcome.syncRevision, serverVersion });
}));

/**
 * Break-glass (a lost laptop): `{ reason }`. The tournament's owner or an
 * admin (permission OWNER), or the holder (giving up the offline changes).
 * Releases without a push, audit-logged with the reason; the old laptop's
 * next push answers CHECKOUT_RELEASED.
 */
export const DELETE = tracked("release", route<Params>("DELETE /api/tournaments/[id]/offline/checkout", { ns: "common" }, async (request, { id }) => {
  await requireSyncServer(id);
  const { permission, session } = await attributed(request, { targetType: "tournament", targetId: id }, await requireTournamentAccess(id, { offlineSync: true }));
  const holder = await db.tournament.findUnique({ where: { id }, select: { checkedOutById: true } });
  if (holder?.checkedOutById !== session.user.id) pass(await requireOwnerPermission(permission));
  const body = await parseBody(request, releaseBodySchema, { ns: "common", key: "validationFailed" });
  const outcome = await db.$transaction(async (tx) => {
    const result = await releaseCheckoutTx(tx, { tournamentId: id, byId: session.user.id, reason: body.reason });
    if (result.kind === "released") {
      await logAudit(
        {
          tournamentId: id,
          actor: userActor(session),
          type: "TOURNAMENT_STATUS_CHANGED",
          entity: { type: "tournament", id },
          meta: { offlineSync: "release", reason: body.reason, holderId: result.holderId, syncRevision: result.syncRevision },
        },
        tx,
      );
    }
    return result;
  });
  if (outcome.kind === "refuse") return refusalResponse(outcome.refusal);
  return NextResponse.json({ released: true, syncRevision: outcome.syncRevision });
}));
