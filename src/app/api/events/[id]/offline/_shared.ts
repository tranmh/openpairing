/**
 * Shared by the event sync routes (docs/plans/offline-single-binary.md,
 * Phase 3b, C): the 404 while the server half is off, the guard (events have
 * one permission: the owner or an admin), the push / check-in flow of a
 * whole event. Route-level code (an `offline/` folder: tracked by the
 * `offline/seams` lint rule like src/lib/offline/).
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { createRestoreSafetyBackup } from "@/lib/backup";
import { logAudit, userActor } from "@/lib/audit";
import { exit, validate } from "@/lib/api/route";
import { canManageTournaments, requireEventAccess } from "@/lib/auth-helpers";
import { isEventSyncRouteOpen } from "@/lib/offline/sync-server";
import { eventSyncPayloadSchema, parseEventSyncState, runEventPush, type EventSyncPayload } from "@/lib/offline/event-sync";
import { afterPushCommitted, SYNC_SAFETY_BACKUP_TRIGGER } from "@/lib/offline/push-apply";
import { planPush } from "@/lib/offline/push-plan";
import { readSyncVersion } from "@/lib/offline/sync-payload";
import { checkinBodySchema, pushBodySchema, readSyncBody, SyncBodyTooLargeError } from "@/lib/offline/sync-requests";
import { attributed, refusalResponse, syncRateLimit } from "../../../tournaments/[id]/offline/_shared";

export { attributed, refusalResponse, syncRateLimit };

export async function requireEventSyncServer(eventId: string, options: { newCheckout?: boolean } = {}): Promise<void> {
  if (!(await isEventSyncRouteOpen(eventId, options))) exit(new NextResponse(null, { status: 404 }));
}

/**
 * The event's owner or an admin, an arbiter tier (`requireEventAccess`; no
 * checkout lock: the sync routes decide themselves). The account is noted
 * for the activity log (docs/plans/offline-arbiter-activity.md), also when refused.
 */
export async function requireEventSyncUser(request: Request, eventId: string): Promise<{ userId: string }> {
  const { session } = await attributed(request, { targetType: "event", targetId: eventId }, await requireEventAccess(eventId));
  if (!canManageTournaments(session.user.role ?? "")) exit(await refusalResponse({ code: "SYNC_NOT_ALLOWED", status: 403 }));
  return { userId: session.user.id };
}

/** One audit entry per tournament of the event (the audit log is per tournament). */
async function auditEvent(tournamentIds: string[], userId: string, meta: Record<string, unknown>): Promise<void> {
  for (const tid of tournamentIds) {
    await logAudit({ tournamentId: tid, actor: userActor(userId), type: "TOURNAMENT_STATUS_CHANGED", entity: { type: "tournament", id: tid }, meta });
  }
}
export { auditEvent };

/** Push (`release: false`) or check in (`release: true`) a whole event. */
export async function eventPushFlow(request: Request, args: { eventId: string; userId: string; release: boolean }): Promise<NextResponse> {
  let raw: unknown;
  try {
    raw = await readSyncBody(request);
  } catch (err) {
    if (err instanceof SyncBodyTooLargeError) return refusalResponse({ code: "SYNC_PAYLOAD_TOO_LARGE", status: 413 });
    if (!(err instanceof SyntaxError)) throw err;
    const te = await getTranslations("apiError");
    return NextResponse.json({ error: te("invalidJson") }, { status: 400 });
  }
  const body = validate(args.release ? checkinBodySchema : pushBodySchema, raw, { ns: "common", key: "validationFailed" });
  const payload: EventSyncPayload | null =
    body.payload === undefined || body.payload === null ? null : validate(eventSyncPayloadSchema, body.payload, { ns: "common", key: "validationFailed" });
  if (!payload && !args.release) validate(eventSyncPayloadSchema, body.payload, { ns: "common", key: "validationFailed" });

  // Decided before the snapshots (a refusal takes none); decided again under the locks.
  const [event, server] = await Promise.all([
    db.event.findUniqueOrThrow({
      where: { id: args.eventId },
      select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, syncRevision: true, syncState: true },
    }),
    readSyncVersion(db),
  ]);
  const state = parseEventSyncState(event.syncState);
  const request0 = { userId: args.userId, pushId: body.pushId, baseRevision: body.baseRevision, client: body.client };
  const replay = state.lastPush && state.lastPush.pushId === body.pushId && state.lastPush.userId === args.userId;
  if (!replay) {
    const first = planPush({ ...event, syncState: { lastPush: null, registrationIds: [], teamRegistrationIds: [], release: state.release } }, request0, server);
    if (first.kind === "refuse") return refusalResponse(first.refusal);
    if (payload) {
      const tournaments = await db.tournament.findMany({ where: { eventId: args.eventId }, select: { id: true } });
      for (const t of tournaments) await createRestoreSafetyBackup(t.id, SYNC_SAFETY_BACKUP_TRIGGER);
    }
  }
  const outcome = await runEventPush(db, { eventId: args.eventId, payload, ...request0, release: args.release });
  if (outcome.kind === "refuse") return refusalResponse(outcome.refusal);
  if (outcome.kind === "replay") return NextResponse.json(outcome.answer);
  for (const applied of outcome.applied) {
    await afterPushCommitted(db, applied.tournamentId, applied);
    // Team leagues, Phase 4 (review finding m8): the division's lineup notices.
    const notices = applied.answer.lineupNotices;
    const entry = outcome.answer.tournaments[applied.tournamentId];
    if (notices?.length && entry) entry.lineupNotices = notices;
  }
  await auditEvent(outcome.tournamentIds, args.userId, {
    offlineSync: args.release ? "event-checkin" : "event-push",
    eventId: args.eventId,
    baseRevision: body.baseRevision,
    syncRevision: outcome.answer.syncRevision,
    appVersion: body.client.appVersion ?? null,
  });
  return NextResponse.json(outcome.answer);
}
