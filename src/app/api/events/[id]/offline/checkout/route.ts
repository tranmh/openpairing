import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { parseBody, route } from "@/lib/api/route";
import { checkoutEventTx, releaseEventCheckoutTx } from "@/lib/offline/event-sync";
import { versionRefusal } from "@/lib/offline/push-plan";
import { readSyncVersion } from "@/lib/offline/sync-payload";
import { checkoutBodySchema, releaseBodySchema } from "@/lib/offline/sync-requests";
import { auditEvent, refusalResponse, requireEventSyncServer, requireEventSyncUser, syncRateLimit } from "../_shared";
import { noteSyncActor, tracked } from "@/lib/offline/activity";

type Params = { id: string };

/**
 * Take a whole event offline (docs/plans/offline-single-binary.md,
 * Phase 3b, C): `{ device, client? }` → `{ payload, syncRevision,
 * serverVersion }` — the event and every tournament, locked in one
 * transaction. The event's owner or an admin. Refusals ALREADY_CHECKED_OUT,
 * EVENT_TOURNAMENT_CHECKED_OUT (one tournament is checked out alone),
 * CHECKOUT_ONLINE_GAMES_RUNNING, the version skew. 404 unless
 * `offline.syncEnabled` is on.
 */
export const POST = tracked("checkout", route<Params>("POST /api/events/[id]/offline/checkout", { ns: "common" }, async (request, { id }) => {
  await requireEventSyncServer(id, { newCheckout: true });
  const { userId } = await requireEventSyncUser(request, id);
  await syncRateLimit(userId, id);
  const body = await parseBody(request, checkoutBodySchema, { ns: "common", key: "validationFailed" });
  noteSyncActor(request, { device: body.device });
  const serverVersion = await readSyncVersion(db);
  const skew = body.client ? versionRefusal(body.client, serverVersion) : null;
  if (skew) return refusalResponse(skew);
  const outcome = await db.$transaction(async (tx) => checkoutEventTx(tx, { eventId: id, userId, device: body.device }), TOURNAMENT_WRITE_TX);
  if (outcome.kind === "refuse") return refusalResponse(outcome.refusal);
  await auditEvent(
    outcome.payload.tournaments.map((t) => (t.tournament as Record<string, unknown>).id as string),
    userId,
    { offlineSync: "event-checkout", eventId: id, device: body.device, syncRevision: outcome.syncRevision },
  );
  return NextResponse.json({ payload: outcome.payload, syncRevision: outcome.syncRevision, serverVersion });
}));

/**
 * Break-glass for an event (a lost laptop): `{ reason }`. The event's owner,
 * an admin, or the holder. Every lock of the event goes; the old laptop's
 * next push answers CHECKOUT_RELEASED.
 */
export const DELETE = tracked("release", route<Params>("DELETE /api/events/[id]/offline/checkout", { ns: "common" }, async (request, { id }) => {
  await requireEventSyncServer(id);
  const { userId } = await requireEventSyncUser(request, id);
  const body = await parseBody(request, releaseBodySchema, { ns: "common", key: "validationFailed" });
  const outcome = await db.$transaction(async (tx) => releaseEventCheckoutTx(tx, { eventId: id, byId: userId, reason: body.reason }), TOURNAMENT_WRITE_TX);
  if (outcome.kind === "refuse") return refusalResponse(outcome.refusal);
  const tournaments = await db.tournament.findMany({ where: { eventId: id }, select: { id: true } });
  await auditEvent(tournaments.map((t) => t.id), userId, { offlineSync: "event-release", eventId: id, reason: body.reason, holderId: outcome.holderId });
  return NextResponse.json({ released: true, syncRevision: outcome.syncRevision });
}));
