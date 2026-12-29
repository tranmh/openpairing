/**
 * Shared by the offline sync's server routes (docs/plans/offline-single-
 * binary.md, Phase 3a): the 404 while the server half is off (isolation
 * rule 4), the refusal answer, the rate limit, and the push / check-in flow
 * both routes run, and the attribution of a guard's answer to the account
 * for the activity log (docs/plans/offline-arbiter-activity.md). Route-level code (an `offline/` folder: tracked by the
 * `offline/seams` lint rule like src/lib/offline/).
 */
import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { createRestoreSafetyBackup } from "@/lib/backup";
import { logAudit, userActor } from "@/lib/audit";
import { consumeRateLimit } from "@/lib/rate-limit";
import { exit, validate } from "@/lib/api/route";
import { canManageTournaments, requireAuth, requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { resolveApiSession } from "@/lib/api-token/session";
import { noteSyncActor, type SyncActor } from "@/lib/offline/activity";
import { isSyncRouteOpen } from "@/lib/offline/sync-server";
import { parseSyncState, planPush, type SyncRefusal } from "@/lib/offline/push-plan";
import { readSyncVersion, syncPayloadSchema, type SyncPayload } from "@/lib/offline/sync-payload";
import { afterPushCommitted, replayPushAnswer, runPush, SYNC_SAFETY_BACKUP_TRIGGER } from "@/lib/offline/push-apply";
import { checkinBodySchema, pushBodySchema, readSyncBody, SyncBodyTooLargeError } from "@/lib/offline/sync-requests";

/**
 * The routes do not exist while the server half is off: an empty 404, before
 * any guard — except for a tournament with an open checkout, whose push,
 * check-in, release and status keep working after the setting was switched
 * off (finding 56 (4); a new checkout needs the setting on).
 */
export async function requireSyncServer(tournamentId: string, options: { newCheckout?: boolean } = {}): Promise<void> {
  if (!(await isSyncRouteOpen(tournamentId, options))) exit(new NextResponse(null, { status: 404 }));
}

/** What a sync route's activity row names besides the account. */
export type ActorTarget = Omit<Partial<SyncActor>, "userId">;

/**
 * The activity log's actor when a guard refused with 403 (no access to the
 * tournament / event, not an arbiter): the guards hand back no user then, so
 * the session is resolved once more, the way `requireAuth` did — only on
 * this path, never on a success. Its cost: a cookie session is a JWT decode
 * (no database); a bearer token is one indexed read of its row (its
 * `lastUsedAt` write is throttled per process and was just done by the
 * guard). A token refused for its scope (`denied`) names no account: nothing
 * is noted, as for a 401.
 */
export async function noteRefusedSession(request: Request, target: ActorTarget): Promise<void> {
  try {
    const resolved = await resolveApiSession();
    if (resolved.kind === "session" && resolved.session.user?.id) noteSyncActor(request, { ...target, userId: resolved.session.user.id });
  } catch {
    // The log never changes the answer.
  }
}

type GuardResult = { error?: Response } & { user?: { id?: string }; session?: { user?: { id?: string } } };

/**
 * `authed(result)`, with the account noted as the activity log's actor: on
 * success from the guard's own answer; on a 403 by `noteRefusedSession`
 * (then the guard's answer is the route's). A 401 / 404 notes nothing.
 */
export async function attributed<T extends object>(request: Request, target: ActorTarget, result: T): Promise<Exclude<T, { error: Response }>> {
  const r = result as GuardResult;
  if (r.error) {
    if (r.error.status === 403) await noteRefusedSession(request, target);
    exit(r.error);
  }
  const userId = r.user?.id ?? r.session?.user?.id;
  if (userId) noteSyncActor(request, { ...target, userId });
  return result as Exclude<T, { error: Response }>;
}

/**
 * The rating-list routes' guard (docs/plans/offline-arbiter-activity.md): a
 * signed-in account that may manage tournaments (`canManageTournaments` on
 * the database role: ARBITER, ADMIN, SUPER_ADMIN). Any other account gets
 * the explained 403 ARBITER_ACCOUNT_REQUIRED, recorded for it.
 */
export async function requireArbiterAccount(request: Request, target: ActorTarget): Promise<{ userId: string }> {
  const { user } = await attributed(request, target, await requireAuth());
  if (!canManageTournaments(user.role)) exit(await refusalResponse({ code: "ARBITER_ACCOUNT_REQUIRED", status: 403 }));
  return { userId: user.id };
}

/**
 * The guard of push, check-in and the payload: the mutation guard without
 * the checkout lock, and full access (settings permission). A holder who
 * lost that access meanwhile — a collaborator removed or downgraded, an
 * arbiter demoted — gets the explained 403 SYNC_NOT_ALLOWED instead of the
 * bare "forbidden" (finding 53 (c)); the owner or an admin can still release
 * the checkout. The account is noted for the activity log, also when refused.
 */
export async function requireSyncWriter(request: Request, tournamentId: string): Promise<{ userId: string }> {
  const target: ActorTarget = { targetType: "tournament", targetId: tournamentId };
  const result = await requireTournamentAccess(tournamentId, { offlineSync: true });
  if ("error" in result && result.error?.status === 403) {
    await noteRefusedSession(request, target);
    exit(await refusalResponse({ code: "SYNC_NOT_ALLOWED", status: 403 }));
  }
  const access = await attributed(request, target, result);
  if (await requireConfigPermission(access.permission)) exit(await refusalResponse({ code: "SYNC_NOT_ALLOWED", status: 403 }));
  return { userId: access.session.user.id };
}

/** A refusal: `{ error, code, …extra }` with its status; the text from `offlineSync.errors`. */
export async function refusalResponse(refusal: SyncRefusal): Promise<NextResponse> {
  const t = await getTranslations("offlineSync");
  return NextResponse.json(
    { error: t(`errors.${refusal.code}`, refusal.params ?? {}), code: refusal.code, ...(refusal.extra ?? {}) },
    { status: refusal.status },
  );
}

/**
 * Per user and tournament: 60 sync requests in 10 minutes (a push per round
 * is a handful an hour). The counter is per process (`consumeRateLimit`),
 * which is exact here: the platform runs one replica (as online play does).
 */
export const SYNC_RATE_LIMIT = { max: 60, windowMs: 10 * 60_000 } as const;

export async function syncRateLimit(userId: string, tournamentId: string): Promise<void> {
  const rl = await consumeRateLimit(`offline-sync:${userId}:${tournamentId}`, SYNC_RATE_LIMIT.max, SYNC_RATE_LIMIT.windowMs);
  if (!rl.allowed) {
    const t = await getTranslations("offlineSync");
    exit(
      NextResponse.json(
        { error: t("errors.RATE_LIMITED"), code: "RATE_LIMITED" },
        { status: 429, headers: { "Retry-After": String(Math.ceil(rl.retryAfterMs / 1000)) } },
      ),
    );
  }
}


/**
 * A push (`release: false`) or a check-in (`release: true`): body (size-capped,
 * then the payload as strictly as a restore), the decision on the row
 * (replay / refusal answered without a snapshot), the BEFORE_SYNC_PUSH safety
 * backup, the push writer with its audit entry, the after-commit effects.
 */
export async function pushFlow(
  request: Request,
  args: { tournamentId: string; userId: string; release: boolean },
): Promise<NextResponse> {
  let raw: unknown;
  try {
    raw = await readSyncBody(request);
  } catch (err) {
    if (err instanceof SyncBodyTooLargeError) return refusalResponse({ code: "SYNC_PAYLOAD_TOO_LARGE", status: 413 });
    if (!(err instanceof SyntaxError)) throw err;
    // Not JSON: the usual 400 of a malformed body.
    const te = await getTranslations("apiError");
    return NextResponse.json({ error: te("invalidJson") }, { status: 400 });
  }
  const body = validate(args.release ? checkinBodySchema : pushBodySchema, raw, { ns: "common", key: "validationFailed" });
  const payload: SyncPayload | null =
    body.payload === undefined || body.payload === null ? null : validate(syncPayloadSchema, body.payload, { ns: "common", key: "validationFailed" });
  if (!payload && !args.release) validate(syncPayloadSchema, body.payload, { ns: "common", key: "validationFailed" });

  // Decided before the snapshot (a replay or a refusal takes none); decided
  // again on the locked row inside the writer.
  const [row, server] = await Promise.all([
    db.tournament.findUniqueOrThrow({
      where: { id: args.tournamentId },
      select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, syncRevision: true, syncState: true },
    }),
    readSyncVersion(db),
  ]);
  const request0 = { userId: args.userId, pushId: body.pushId, baseRevision: body.baseRevision, client: body.client };
  const first = planPush({ ...row, syncState: parseSyncState(row.syncState) }, request0, server);
  if (first.kind === "replay") return NextResponse.json(await replayPushAnswer(db, first.answer));
  if (first.kind === "refuse") return refusalResponse(first.refusal);

  // Every push is undoable: the online state first, whatever autoBackup says.
  if (payload) await createRestoreSafetyBackup(args.tournamentId, SYNC_SAFETY_BACKUP_TRIGGER);

  const outcome = await runPush(
    db,
    { tournamentId: args.tournamentId, payload, ...request0, release: args.release },
    {
      beforeWrite: (tx) =>
        logAudit(
          {
            tournamentId: args.tournamentId,
            actor: userActor(args.userId),
            type: payload ? "BACKUP_RESTORED" : "TOURNAMENT_STATUS_CHANGED",
            entity: { type: "tournament", id: args.tournamentId },
            meta: {
              offlineSync: args.release ? "checkin" : "push",
              baseRevision: body.baseRevision,
              appVersion: body.client.appVersion ?? null,
              playerCount: payload?.players.length ?? null,
              roundCount: payload?.rounds?.length ?? null,
            },
          },
          tx,
        ),
    },
  );
  if (outcome.kind === "refuse") return refusalResponse(outcome.refusal);
  if (outcome.kind === "replay") return NextResponse.json(outcome.answer);
  await afterPushCommitted(db, args.tournamentId, outcome);
  return NextResponse.json(outcome.answer);
}
