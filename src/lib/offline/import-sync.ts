/**
 * The id-keeping import of a sync payload (docs/plans/offline-single-binary.md,
 * Phase 3a; used by the binary's "take offline" in Phase 3b, by the server's
 * "upload as a new tournament" and event push, and by the sync tests): the
 * payload becomes a tournament of this database with the SAME ids —
 * tournament, players, rounds, games — so every later push names the rows
 * the other side has.
 *
 * Built on the import sink of `POST /api/tournaments/import`
 * (`buildTournamentData`, `planBackupRows`, `writeBackupRows`,
 * `rebuildOnlineMirror`), with the payload's ids instead of new ones (or new
 * ones, `keepIds: false`, for the server's "upload as new" of a tournament
 * whose online original still exists). The other side's users name nobody
 * here: profile links, claim codes and a registration's account are left
 * empty (the user-link rule of `BackupWriteContext`). The tournament belongs
 * to `createdById`, gets a slug of its own; an import is not a finish (no
 * completion clock).
 *
 * Phase 3b adds `replaceFromSyncPayloadTx`: the laptop's re-take of a
 * tournament it already has (after a check-in), in place — the same ids,
 * the children rewritten, local-only rows (backups, images, audit) kept.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { buildTournamentData, healStagesAfterRestore } from "@/lib/backup";
import { deleteTournamentChildren } from "@/lib/backup-restore";
import { planBackupRows, writeBackupRows } from "@/lib/backup-write";
import { completedAtFor } from "@/lib/completion-clock";
import { rebuildOnlineMirror } from "@/lib/online/mirror";
import { newRowId } from "@/lib/row-id";
import { lockTournamentWide } from "@/lib/rounds/tournament-wide";
import { generateSlug } from "@/lib/slug";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import type { SyncPayload } from "./sync-payload";

type Tx = Prisma.TransactionClient;

/** A tournament with the payload's id exists already in this database. */
export class SyncImportConflictError extends Error {
  constructor(readonly tournamentId: string) {
    super(`A tournament with id ${tournamentId} exists already`);
    this.name = "SyncImportConflictError";
  }
}

export interface ImportSyncOptions {
  /** The user who owns the imported tournament. */
  createdById: string;
  /** Where it came from (the binary's link to its online original). */
  remote?: { baseUrl: string; revision: number; remoteId?: string };
  /**
   * Heal a payload without stages (an older tournament) with the implicit
   * stage afterwards, as the restore does. The heal runs on the app's own
   * database (`@/lib/db`): pass false when `client` is another one (tests).
   */
  healStages?: boolean;
  /** The event the tournament belongs to (a tournament made inside an event taken offline). */
  eventId?: string | null;
}

export interface ImportSyncTxOptions extends Omit<ImportSyncOptions, "healStages"> {
  /** Keep the payload's ids (default). False: new ids for every row (the classic import's rule). */
  keepIds?: boolean;
  /** Further Tournament columns of the new row (the server's checkout lock; the laptop's sync state). */
  extra?: Partial<Prisma.TournamentUncheckedCreateInput>;
}

const dateOrNull = (v: unknown): Date | null => (v === null || v === undefined || v === "" ? null : new Date(v as string));

/** The Tournament columns of the `sync` section (fideEventCode, registration, FIDE mode). */
function pushedColumns(payload: SyncPayload) {
  const pushed = payload.sync.tournament;
  return {
    fideEventCode: pushed.fideEventCode ?? null,
    registrationOpen: pushed.registrationOpen ?? false,
    registrationDeadline: dateOrNull(pushed.registrationDeadline),
    isInviteOnly: pushed.isInviteOnly ?? false,
    fideMode: pushed.fideMode ?? "NONE",
    fideModeRevokedAt: dateOrNull(pushed.fideModeRevokedAt),
  };
}

/** A fresh public slug (the timestamp suffix of `generateSlug`, made unique when two imports share a name and a millisecond). */
async function freeSlug(tx: Tx, name: string): Promise<string> {
  const slug = generateSlug(name);
  const taken = await tx.tournament.findUnique({ where: { publicSlug: slug }, select: { id: true } });
  return taken ? `${slug}-${newRowId().slice(-6)}` : slug;
}

/**
 * Import the payload inside the caller's transaction; answers the new
 * tournament's id (the payload's, or a new one with `keepIds: false`).
 * Throws `SyncImportConflictError` when a tournament with that id exists.
 */
export async function importSyncPayloadTx(tx: Tx, payload: SyncPayload, options: ImportSyncTxOptions): Promise<string> {
  const keepIds = options.keepIds !== false;
  const payloadId = (payload.tournament as Record<string, unknown>).id as string;
  const tournamentId = keepIds ? payloadId : newRowId();
  const data = payload as unknown as Record<string, unknown>;
  const plan = keepIds
    ? planBackupRows(tournamentId, data, { sameTournament: false, existingUserIds: new Set() }, (r) => r.id as string)
    : planBackupRows(tournamentId, data, { sameTournament: false, existingUserIds: new Set() });
  const settings = buildTournamentData(payload.tournament, payload.rounds);
  if (await tx.tournament.findUnique({ where: { id: tournamentId }, select: { id: true } })) {
    throw new SyncImportConflictError(tournamentId);
  }
  await tx.tournament.create({
    data: {
      ...settings,
      ...completedAtFor(settings.status, { imported: true }),
      id: tournamentId,
      publicSlug: await freeSlug(tx, settings.name),
      createdById: options.createdById,
      eventId: options.eventId ?? null,
      rrHostPlayerId: plan.tournament.rrHostPlayerId,
      isTestCopy: payload.tournament.isTestCopy === true,
      ...(payload.tournament.isTestCopy === true ? { visibility: "DRAFT" as const } : {}),
      ...pushedColumns(payload),
      remoteId: options.remote ? (options.remote.remoteId ?? tournamentId) : null,
      remoteBaseUrl: options.remote?.baseUrl ?? null,
      remoteRevision: options.remote?.revision ?? null,
      // The online original's season fact, on the laptop only (Phase 6 review m1).
      remoteLeagueSeason: options.remote && payload.sync.leagueSeason === true ? true : null,
      ...(options.extra ?? {}),
    },
  });
  await writeBackupRows(tx, plan);
  if (plan.onlineGame.length > 0) await rebuildOnlineMirror(tx, tournamentId);
  return tournamentId;
}

/** Import the payload with its ids, in one transaction; answers the tournament id. */
export async function importSyncPayload(client: PrismaClient, payload: SyncPayload, options: ImportSyncOptions): Promise<string> {
  const settings = buildTournamentData(payload.tournament, payload.rounds);
  const tournamentId = await client.$transaction(
    (tx: Tx) => importSyncPayloadTx(tx, payload, { createdById: options.createdById, remote: options.remote, eventId: options.eventId }),
    TOURNAMENT_WRITE_TX,
  );
  if (options.healStages !== false && !payload.stages?.length) {
    await healStagesAfterRestore({ id: tournamentId, type: settings.type, status: settings.status, rounds: settings.rounds });
  }
  return tournamentId;
}

/**
 * The laptop's re-take of a tournament it already holds (same id): the
 * restore's locks (`lockTournamentWide`), every child row deleted
 * (`deleteTournamentChildren`, the restore's), the payload's rows written
 * with their ids, the Tournament row's settings and pushed columns from the
 * payload. Kept: the local owner, slug, event link, the local-only rows a
 * restore keeps too (backups, images, audit). The caller takes a safety
 * snapshot first and sets the sync columns in `extra`.
 */
export async function replaceFromSyncPayloadTx(
  tx: Tx,
  payload: SyncPayload,
  extra: Prisma.TournamentUncheckedUpdateInput = {},
): Promise<void> {
  const tournamentId = (payload.tournament as Record<string, unknown>).id as string;
  await lockTournamentWide(tx, tournamentId, { players: { mode: "delete", playerId: null }, stagesAndTeams: true });
  const data = payload as unknown as Record<string, unknown>;
  const plan = planBackupRows(tournamentId, data, { sameTournament: false, existingUserIds: new Set() }, (r) => r.id as string);
  const settings = buildTournamentData(payload.tournament, payload.rounds);
  await deleteTournamentChildren(tx, tournamentId);
  await tx.tournament.update({
    where: { id: tournamentId },
    data: {
      ...settings,
      ...completedAtFor(settings.status, { imported: true }),
      rrHostPlayerId: plan.tournament.rrHostPlayerId,
      ...pushedColumns(payload),
      // The laptop's re-take: the online original's season fact as it is now (Phase 6 review m1).
      remoteLeagueSeason: payload.sync.leagueSeason === true ? true : null,
      ...extra,
    },
  });
  await writeBackupRows(tx, plan);
  if (plan.onlineGame.length > 0) await rebuildOnlineMirror(tx, tournamentId);
}
