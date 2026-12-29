import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { requireArbiterOrAdmin } from "@/lib/auth-helpers";
import { logAudit, userActor } from "@/lib/audit";
import { consumeRateLimit } from "@/lib/rate-limit";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { exit, route, validate } from "@/lib/api/route";
import { versionRefusal } from "@/lib/offline/push-plan";
import { readSyncVersion, syncPayloadSchema } from "@/lib/offline/sync-payload";
import { readSyncBody, SyncBodyTooLargeError } from "@/lib/offline/sync-requests";
import { isSyncServerOn } from "@/lib/offline/sync-server";
import { uploadBodySchema, uploadTournamentTx } from "@/lib/offline/sync-upload";
import { attributed, refusalResponse, SYNC_RATE_LIMIT } from "../../tournaments/[id]/offline/_shared";
import { noteSyncActor, tracked } from "@/lib/offline/activity";

/**
 * "Upload to openpairing.org" (docs/plans/offline-single-binary.md,
 * Phase 3b, A.6): a tournament made on the laptop — or one whose checkout was
 * released online, as a NEW tournament (`newIds: true`) — is created from its
 * sync payload and checked out to the uploading device in one transaction.
 * `{ payload, device, newIds, client }` → `201 { tournamentId, payload,
 * syncRevision, idsKept }`. Any arbiter (`canManageTournaments`); 404 unless
 * `offline.syncEnabled` is on; the payload validated as a push's; the sync
 * rate limit. Refusals: OFFLINE_APP_OUTDATED / SERVER_OUTDATED,
 * SYNC_ID_COLLISION (nothing written), 413 SYNC_PAYLOAD_TOO_LARGE, 429.
 * Recorded per account as `upload` (the created tournament as target).
 */
export const POST = tracked("upload", route("POST /api/offline/tournaments", { ns: "common" }, async (request) => {
  if (!(await isSyncServerOn())) exit(new NextResponse(null, { status: 404 }));
  const { user } = await attributed(request, {}, await requireArbiterOrAdmin());
  const rl = await consumeRateLimit(`offline-sync:${user.id}:upload`, SYNC_RATE_LIMIT.max, SYNC_RATE_LIMIT.windowMs);
  if (!rl.allowed) {
    const t = await getTranslations("offlineSync");
    return NextResponse.json({ error: t("errors.RATE_LIMITED"), code: "RATE_LIMITED" }, { status: 429 });
  }
  let raw: unknown;
  try {
    raw = await readSyncBody(request);
  } catch (err) {
    if (err instanceof SyncBodyTooLargeError) return refusalResponse({ code: "SYNC_PAYLOAD_TOO_LARGE", status: 413 });
    if (!(err instanceof SyntaxError)) throw err;
    const te = await getTranslations("apiError");
    return NextResponse.json({ error: te("invalidJson") }, { status: 400 });
  }
  const body = validate(uploadBodySchema, raw, { ns: "common", key: "validationFailed" });
  noteSyncActor(request, { device: body.device });
  const payload = validate(syncPayloadSchema, body.payload, { ns: "common", key: "validationFailed" });
  const skew = versionRefusal(body.client, await readSyncVersion(db));
  if (skew) return refusalResponse(skew);

  const outcome = await db.$transaction(async (tx) => {
    const result = await uploadTournamentTx(tx, { payload, userId: user.id, device: body.device, newIds: body.newIds });
    if (result.kind === "created") {
      await logAudit(
        {
          tournamentId: result.tournamentId,
          actor: userActor(user.id),
          type: "TOURNAMENT_CREATED",
          entity: { type: "tournament", id: result.tournamentId },
          meta: { offlineSync: "upload", device: body.device, idsKept: result.idsKept, appVersion: body.client.appVersion ?? null },
        },
        tx,
      );
    }
    return result;
  }, TOURNAMENT_WRITE_TX);
  if (outcome.kind === "refuse") return refusalResponse(outcome.refusal);
  noteSyncActor(request, { targetType: "tournament", targetId: outcome.tournamentId });
  return NextResponse.json(
    { tournamentId: outcome.tournamentId, payload: outcome.payload, syncRevision: outcome.syncRevision, idsKept: outcome.idsKept },
    { status: 201 },
  );
}));
