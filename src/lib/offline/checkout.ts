/**
 * The checkout lock of the offline sync (docs/plans/offline-single-binary.md,
 * Phase 3a): taking a tournament offline, the break-glass release, the
 * status the dashboard banner and the binary read. `tx` writers, no audit.
 *
 * The lock itself is four columns of the Tournament row
 * (`checkedOutAt` / `checkedOutById` / `checkedOutDevice` + `syncRevision`);
 * `requireTournamentAccess` refuses every arbiter write while it is set
 * (`checkoutGuardResponse`, ./checkout-guard.ts).
 */
import { refreshSquadSnapshots } from "@/lib/league/squad-store";
import type { Prisma } from "@/generated/prisma/client";
import { lockTournamentRow } from "@/lib/rounds/lock";
import {
  checkoutRefusal,
  parseSyncState,
  serializeSyncState,
  type SyncRefusal,
} from "./push-plan";
import { buildSyncPayload, type SyncPayload } from "./sync-payload";

type Tx = Prisma.TransactionClient;

/** The longest device label stored (the binary sends the computer's name). */
export const DEVICE_LABEL_MAX = 100;

export type CheckoutOutcome =
  | { kind: "checkedOut"; payload: SyncPayload; syncRevision: number }
  | { kind: "refuse"; refusal: SyncRefusal };

/**
 * Take the tournament offline: refused while it is checked out (naming who,
 * which device, since when) or while an online game runs (its clock would
 * keep running online). Sets the lock, bumps the revision, records the
 * registrations the laptop gets with the payload, and builds the payload in
 * the same transaction (what the laptop gets is exactly what was locked).
 */
export async function checkoutTx(
  tx: Tx,
  args: { tournamentId: string; userId: string; device: string; now?: Date },
): Promise<CheckoutOutcome> {
  await lockTournamentRow(tx, args.tournamentId);
  const row = await tx.tournament.findUniqueOrThrow({
    where: { id: args.tournamentId },
    select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, syncRevision: true, syncState: true },
  });
  const holder = row.checkedOutById
    ? await tx.user.findUnique({ where: { id: row.checkedOutById }, select: { name: true } })
    : null;
  const running = await tx.onlineGame.count({
    where: { tournamentId: args.tournamentId, status: { in: ["ACTIVE", "PAUSED"] } },
  });
  const refusal = checkoutRefusal(row, holder?.name ?? null, running);
  if (refusal) return { kind: "refuse", refusal };

  const [regs, teamRegs] = await Promise.all([
    tx.registration.findMany({ where: { tournamentId: args.tournamentId }, select: { id: true } }),
    tx.teamRegistration.findMany({ where: { tournamentId: args.tournamentId }, select: { id: true } }),
  ]);
  const state = parseSyncState(row.syncState);
  const syncRevision = row.syncRevision + 1;
  await tx.tournament.update({
    where: { id: args.tournamentId },
    data: {
      checkedOutAt: args.now ?? new Date(),
      checkedOutById: args.userId,
      checkedOutDevice: args.device.slice(0, DEVICE_LABEL_MAX),
      syncRevision,
      syncState: serializeSyncState({
        ...state,
        registrationIds: regs.map((r) => r.id),
        teamRegistrationIds: teamRegs.map((r) => r.id),
        release: null,
      }),
    },
  });
  // Team leagues, Phase 4: a division in league mode takes its teams' squad
  // lists along as read-only snapshots (the binary keeps no season rows).
  await refreshSquadSnapshots(tx, args.tournamentId, args.now ?? new Date());
  const payload = await buildSyncPayload(args.tournamentId, tx);
  if (!payload) throw new Error(`[offline-sync] tournament ${args.tournamentId} vanished during its checkout`);
  return { kind: "checkedOut", payload, syncRevision };
}

export type ReleaseOutcome =
  | { kind: "released"; holderId: string | null; device: string | null; syncRevision: number }
  | { kind: "refuse"; refusal: SyncRefusal };

/**
 * The break-glass release (a lost laptop): the lock goes without a push,
 * the revision moves on so the old laptop's next push is refused
 * (CHECKOUT_RELEASED, the binary then offers "upload as a new tournament").
 */
export async function releaseCheckoutTx(
  tx: Tx,
  args: { tournamentId: string; byId: string; reason: string; now?: Date },
): Promise<ReleaseOutcome> {
  await lockTournamentRow(tx, args.tournamentId);
  const row = await tx.tournament.findUniqueOrThrow({
    where: { id: args.tournamentId },
    select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, syncRevision: true, syncState: true },
  });
  if (row.checkedOutAt === null) return { kind: "refuse", refusal: { code: "NOT_CHECKED_OUT", status: 409 } };
  // Phase 3b: a tournament checked out with its event is released with the event.
  if (parseSyncState(row.syncState).eventId) return { kind: "refuse", refusal: { code: "CHECKED_OUT_WITH_EVENT", status: 409 } };
  const syncRevision = row.syncRevision + 1;
  const at = (args.now ?? new Date()).toISOString();
  await tx.tournament.update({
    where: { id: args.tournamentId },
    data: {
      checkedOutAt: null,
      checkedOutById: null,
      checkedOutDevice: null,
      syncRevision,
      syncState: serializeSyncState({ ...parseSyncState(row.syncState), release: { byId: args.byId, at, reason: args.reason } }),
    },
  });
  return { kind: "released", holderId: row.checkedOutById, device: row.checkedOutDevice, syncRevision };
}

export interface CheckoutStatus {
  checkedOut: boolean;
  holder: { id: string; name: string | null } | null;
  device: string | null;
  since: string | null;
  lastPushAt: string | null;
  syncRevision: number;
}

type StatusReader = Pick<Prisma.TransactionClient, "tournament" | "user">;

/** The lock state for the dashboard banner and the binary; null when the tournament does not exist. */
export async function readCheckoutStatus(client: StatusReader, tournamentId: string): Promise<CheckoutStatus | null> {
  const row = await client.tournament.findUnique({
    where: { id: tournamentId },
    select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, syncRevision: true, lastPushAt: true },
  });
  if (!row) return null;
  const holder = row.checkedOutById
    ? await client.user.findUnique({ where: { id: row.checkedOutById }, select: { id: true, name: true } })
    : null;
  return {
    checkedOut: row.checkedOutAt !== null,
    holder: row.checkedOutById ? { id: row.checkedOutById, name: holder?.name ?? null } : null,
    device: row.checkedOutDevice,
    since: row.checkedOutAt?.toISOString() ?? null,
    lastPushAt: row.lastPushAt?.toISOString() ?? null,
    syncRevision: row.syncRevision,
  };
}

export interface OpenCheckout {
  tournamentId: string;
  name: string;
  holder: { id: string; name: string | null } | null;
  device: string | null;
  since: Date;
  lastPushAt: Date | null;
}

/**
 * Every open checkout of the server, oldest first — the list on Admin →
 * System (finding 56 (5): a lost laptop's lock must be visible centrally).
 * A holder whose account was deleted reads as `name: null` (no foreign key
 * on `checkedOutById`).
 */
export async function listOpenCheckouts(client: StatusReader): Promise<OpenCheckout[]> {
  const rows = await client.tournament.findMany({
    where: { checkedOutAt: { not: null } },
    orderBy: { checkedOutAt: "asc" },
    select: { id: true, name: true, checkedOutAt: true, checkedOutById: true, checkedOutDevice: true, lastPushAt: true },
  });
  const holderIds = [...new Set(rows.map((r) => r.checkedOutById).filter((id): id is string => id !== null))];
  const users = holderIds.length
    ? await client.user.findMany({ where: { id: { in: holderIds } }, select: { id: true, name: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => ({
    tournamentId: r.id,
    name: r.name,
    holder: r.checkedOutById ? { id: r.checkedOutById, name: names.get(r.checkedOutById) ?? null } : null,
    device: r.checkedOutDevice,
    since: r.checkedOutAt as Date,
    lastPushAt: r.lastPushAt,
  }));
}
