/**
 * A registration changed or withdrawn by whoever made it, until the deadline
 * or the start (docs/plans/self-registration-v2.md): the account that made it,
 * or the holder of the personal link in the confirmation mail. A registration
 * the arbiter has approved already changes its player too.
 */
import type { Prisma, Registration, Tournament } from "@/generated/prisma/client";
import { logAudit, portalActor } from "@/lib/audit";
import { db } from "@/lib/db";
import { hashToken } from "@/lib/magic-link";
import { lockTournamentRow } from "@/lib/rounds/lock";
import type { RegistrationFormValues } from "@/lib/validations/registration";
import type { RegistrationContact } from "./contact";
import { DuplicateRegistrationError, isSameEntrant, loadEntrantIdentities } from "./duplicates";
import type { FideCheck } from "./fide-check";
import { receiptLinks, type ReceiptLink } from "@/lib/fees/load";
import { readReason, type FeeQuote } from "@/lib/fees/tiers";
import { loadStageLock, mayChangeRegistration } from "./state";
import { noteWaitlist, waitlistPlaces } from "./waitlist";

/** What the form asks about a player. */
export const ENTRANT_FIELDS = [
  "name", "title", "ratingNational", "ratingInternational", "fideId", "nationalId", "birthDate", "federation", "sex", "club", "clubNumber", "pkz", "dwzIndex", "klassenstufe",
] as const satisfies readonly (keyof RegistrationFormValues)[];

export type EntrantValues = Pick<RegistrationFormValues, (typeof ENTRANT_FIELDS)[number]>;

export interface OwnRegistration {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN" | "WAITLISTED";
  rejectionNote: string | null;
  /** The place in the queue of an entry on the waiting list, from 1. */
  place?: number;
  /** Came from the waiting list: may give the place back until the start. */
  promoted?: boolean;
  /** The entry fee fixed when it was made. */
  fee?: FeeQuote;
  receipts?: ReceiptLink[];
  player: EntrantValues;
}

/** What `registrations/mine` answers. */
export interface RegistrationVisitor {
  /** The address a registration carries; null: the form asks for one. */
  contact: { kind: "account" | "portal"; email: string } | null;
  own: OwnRegistration[];
  /** The account's own details. */
  prefill: Partial<EntrantValues> | null;
}

type OwnRow = Pick<Registration, "id" | "status" | "rejectionNote" | "playerData"> & Partial<Pick<Registration, "promotedAt" | "feeAmount" | "feeTier">>;

export function ownRegistration(r: OwnRow, place?: number): OwnRegistration {
  const data = r.playerData as Record<string, unknown>;
  return {
    id: r.id,
    status: r.status,
    rejectionNote: r.rejectionNote,
    ...(place ? { place } : {}),
    ...(r.promotedAt ? { promoted: true } : {}),
    ...(r.feeAmount != null ? { fee: { amount: Number(r.feeAmount), reason: readReason(r.feeTier) } } : {}),
    player: Object.fromEntries(ENTRANT_FIELDS.filter((k) => data[k] != null).map((k) => [k, data[k]])) as EntrantValues,
  };
}

/** The registrations this visitor made here, the newest first. An account sees those it made itself, never others under its address. */
export async function loadOwnRegistrations(tournamentId: string, contact: RegistrationContact | null): Promise<OwnRegistration[]> {
  if (!contact) return [];
  const rows = await db.registration.findMany({
    where: { tournamentId, ...(contact.kind === "account" ? { registeredByUserId: contact.userId } : { email: { equals: contact.email, mode: "insensitive" } }) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const places = rows.some((r) => r.status === "WAITLISTED") ? await waitlistPlaces(tournamentId) : null;
  const receipts = await receiptLinks(rows.flatMap((r) => (r.playerId ? [r.playerId] : [])));
  return rows.map((r) => ({ ...ownRegistration(r, places?.get(r.id)), ...(r.playerId && receipts.has(r.playerId) ? { receipts: receipts.get(r.playerId) } : {}) }));
}

/** With the receipts of the player it became. */
export async function withReceipts(r: Pick<Registration, "playerId">, own: OwnRegistration): Promise<OwnRegistration> {
  const receipts = r.playerId ? (await receiptLinks([r.playerId])).get(r.playerId) : undefined;
  return { ...own, ...(receipts ? { receipts } : {}) };
}

/** The registration a personal link opens. */
export async function registrationByToken(tournamentId: string, token: string | null | undefined): Promise<Registration | null> {
  if (!token || token.length > 200) return null;
  const hash = hashToken(token);
  // The link of the confirmation, or that of the mail about a place that came up.
  const row = await db.registration.findFirst({ where: { OR: [{ manageTokenHash: hash }, { promotionTokenHash: hash }] } });
  return row?.tournamentId === tournamentId ? row : null;
}

export async function mayManage(registration: Registration, contact: RegistrationContact | null, token: string | null | undefined): Promise<boolean> {
  if (token && [registration.manageTokenHash, registration.promotionTokenHash].includes(hashToken(token))) return true;
  if (contact?.kind === "account") return registration.registeredByUserId === contact.userId;
  return contact?.kind === "portal" && registration.email.toLowerCase() === contact.email.toLowerCase();
}

export type ManageOutcome = { kind: "ok"; playerId: string | null } | { kind: "over" } | { kind: "decided" };

/** The registration as it is now, under the player's and the Tournament row's lock (lock order: player first). */
async function locked(tx: Prisma.TransactionClient, registration: Registration, allowed: (t: Tournament & { stageLock?: boolean }, r: Registration) => boolean): Promise<Registration | "over" | "decided"> {
  if (registration.playerId) await tx.$queryRaw`SELECT "id" FROM "Player" WHERE "id" = ${registration.playerId} FOR UPDATE`;
  await lockTournamentRow(tx, registration.tournamentId);
  const now = await tx.registration.findUnique({ where: { id: registration.id }, include: { tournament: true } });
  if (!now || !allowed({ ...now.tournament, stageLock: await loadStageLock(tx, now.tournamentId) }, now)) return "over";
  // Approved, refused or withdrawn meanwhile: read it again first.
  if (now.status !== registration.status || !["PENDING", "APPROVED", "WAITLISTED"].includes(now.status)) return "decided";
  return now;
}

/** The waiting list outlives the deadline: whoever waits, or was let in from it, may step back until the start. */
export const mayWithdraw = (t: Tournament, r: Pick<Registration, "status" | "promotedAt">) =>
  mayChangeRegistration(t) || (t.status === "SETUP" && (r.status === "WAITLISTED" || r.promotedAt !== null));

export async function withdrawRegistration(registration: Registration): Promise<ManageOutcome> {
  return db.$transaction(async (tx) => {
    const row = await locked(tx, registration, mayWithdraw);
    if (typeof row === "string") return { kind: row };
    await tx.registration.update({ where: { id: row.id }, data: { status: "WITHDRAWN", waitlistPosition: null } });
    if (row.status === "WAITLISTED") await noteWaitlist(tx, row.tournamentId, row, "LEFT");
    const player = row.playerId ? await tx.player.findUnique({ where: { id: row.playerId }, select: { id: true, name: true, active: true } }) : null;
    if (player) {
      await tx.player.update({ where: { id: player.id }, data: { active: false, withdrawnAt: new Date() } });
      await logAudit(
        { tournamentId: row.tournamentId, actor: portalActor(row.email), type: "PLAYER_WITHDRAWN", entity: { type: "player", id: player.id }, before: { active: player.active }, after: { active: false }, meta: { name: player.name, source: "registration" } },
        tx,
      );
    }
    return { kind: "ok", playerId: player?.id ?? null };
  });
}

/** The changed columns of an approved registration's player: only what the entrant changed, so the arbiter's corrections stay. */
export function playerChanges(before: EntrantValues, after: EntrantValues): Prisma.PlayerUncheckedUpdateInput {
  const out: Record<string, unknown> = {};
  for (const key of ENTRANT_FIELDS) {
    const [old, now] = [before[key] || null, after[key] || null];
    if (old === now) continue;
    out[key] = key === "birthDate" ? (now ? new Date(now) : null) : key === "ratingNational" || key === "ratingInternational" ? (now ?? 0) : now;
  }
  return out as Prisma.PlayerUncheckedUpdateInput;
}

export async function updateRegistration(registration: Registration, values: EntrantValues, fideCheck: FideCheck | null): Promise<ManageOutcome> {
  return db.$transaction(async (tx) => {
    const row = await locked(tx, registration, (t) => mayChangeRegistration(t));
    if (typeof row === "string") return { kind: row };
    const others = await loadEntrantIdentities(tx, row.tournamentId, { registrationId: row.id, playerId: row.playerId });
    if (others.some((o) => isSameEntrant(values, o))) throw new DuplicateRegistrationError(values.name);
    const before = ownRegistration(row).player;
    // The consents and the registrant stay as they were given.
    const rest = Object.fromEntries(Object.entries(row.playerData as object).filter(([k]) => !(ENTRANT_FIELDS as readonly string[]).includes(k)));
    const entrant = Object.fromEntries(ENTRANT_FIELDS.filter((k) => values[k] != null && values[k] !== "").map((k) => [k, values[k]]));
    await tx.registration.update({ where: { id: row.id }, data: { playerData: { ...rest, ...entrant } as Prisma.InputJsonValue, fideCheck } });
    const data = playerChanges(before, values);
    if (row.playerId && Object.keys(data).length > 0) {
      await tx.player.update({ where: { id: row.playerId }, data });
      await logAudit(
        { tournamentId: row.tournamentId, actor: portalActor(row.email), type: "PLAYER_UPDATED", entity: { type: "player", id: row.playerId }, before: Object.fromEntries(Object.keys(data).map((k) => [k, before[k as keyof EntrantValues] ?? null])), after: Object.fromEntries(Object.keys(data).map((k) => [k, values[k as keyof EntrantValues] ?? null])), meta: { name: values.name, source: "registration" } },
        tx,
      );
    }
    return { kind: "ok", playerId: row.playerId };
  });
}
