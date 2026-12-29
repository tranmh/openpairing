/**
 * "Upload to openpairing.org" (docs/plans/offline-single-binary.md,
 * Phase 3b, A.6), server side: a tournament made on a laptop (or one whose
 * checkout was released online, uploaded as a NEW tournament) is created
 * from its sync payload and is checked out to the uploading device in the
 * same transaction — from then on it syncs like a checked-out one.
 *
 * - `newIds: false` (started offline): every id of the payload is kept, so
 *   the laptop's rows and the server's are the same rows; any id that exists
 *   already on the server refuses the upload (`SYNC_ID_COLLISION`, nothing
 *   written).
 * - `newIds: true` (the released case: the online original still holds the
 *   ids): new ids for every row (the classic import's rule); the answer's
 *   payload carries them and the laptop replaces its copy with it.
 *
 * The uploader owns the new tournament (any arbiter may create one,
 * `canManageTournaments`); no event (an event's new tournaments go up with
 * the event push). `tx` writer, no audit (the route logs it).
 */
import type { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { DEVICE_LABEL_MAX } from "./checkout";
import { importSyncPayloadTx, SyncImportConflictError } from "./import-sync";
import { clientIdRefusal, serializeSyncState, type SyncRefusal } from "./push-plan";
import { buildSyncPayload, clientIdProblem, foreignIdCollision, payloadIds, type SyncPayload } from "./sync-payload";
import { syncClientSchema } from "./sync-requests";

type Tx = Prisma.TransactionClient;

/** `POST /api/offline/tournaments` (the payload is checked separately: it is large). */
export const uploadBodySchema = z.object({
  payload: z.unknown(),
  device: z.string().trim().min(1).max(DEVICE_LABEL_MAX),
  newIds: z.boolean().default(false),
  client: syncClientSchema,
});

export type UploadOutcome =
  | { kind: "created"; tournamentId: string; payload: SyncPayload; syncRevision: number; idsKept: boolean }
  | { kind: "refuse"; refusal: SyncRefusal };

export async function uploadTournamentTx(
  tx: Tx,
  args: { payload: SyncPayload; userId: string; device: string; newIds: boolean; now?: Date },
): Promise<UploadOutcome> {
  const keepIds = !args.newIds;
  const payloadId = (args.payload.tournament as Record<string, unknown>).id as string;
  if (keepIds) {
    // Every id is created here from the client's payload: record-id shaped, no stored slug (finding 70).
    const problem = await clientIdProblem(tx, null, args.payload as unknown as Record<string, unknown>);
    if (problem) return { kind: "refuse", refusal: clientIdRefusal(problem) };
    if (await tx.tournament.findUnique({ where: { id: payloadId }, select: { id: true } })) {
      return { kind: "refuse", refusal: { code: "SYNC_ID_COLLISION", status: 409, params: { model: "tournament" } } };
    }
    // The tournament does not exist: any row with one of the payload's ids is another tournament's.
    const model = await foreignIdCollision(tx, payloadId, args.payload as unknown as Record<string, unknown>);
    if (model) return { kind: "refuse", refusal: { code: "SYNC_ID_COLLISION", status: 409, params: { model } } };
  }
  const now = args.now ?? new Date();
  const syncRevision = 1;
  let tournamentId: string;
  try {
    tournamentId = await importSyncPayloadTx(tx, args.payload, {
      createdById: args.userId,
      keepIds,
      extra: {
        checkedOutAt: now,
        checkedOutById: args.userId,
        checkedOutDevice: args.device.slice(0, DEVICE_LABEL_MAX),
        syncRevision,
        lastPushAt: now,
      },
    });
  } catch (err) {
    if (err instanceof SyncImportConflictError) {
      return { kind: "refuse", refusal: { code: "SYNC_ID_COLLISION", status: 409, params: { model: "tournament" } } };
    }
    throw err;
  }
  const payload = await buildSyncPayload(tournamentId, tx);
  if (!payload) throw new Error(`[offline-sync] uploaded tournament ${tournamentId} not readable`);
  // The laptop holds every registration of the payload (they came from it).
  const ids = payloadIds(payload as unknown as Record<string, unknown>);
  await tx.tournament.update({
    where: { id: tournamentId },
    data: {
      syncState: serializeSyncState({ lastPush: null, registrationIds: ids.registration, teamRegistrationIds: ids.teamRegistration, release: null }),
    },
  });
  return { kind: "created", tournamentId, payload, syncRevision, idsKept: keepIds };
}
