/**
 * The waiting list (docs/plans/waitlist-fees-nearby-hotels.md). Whoever frees
 * a place calls `fillFreedPlaces` after its commit. Places are given only
 * here and at the registration itself, both under the Tournament row and by
 * counting: two cancellations at once let exactly two people in, and the call
 * that let somebody in is the one that sends the mail.
 */
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import type { Prisma, Registration } from "@/generated/prisma/client";
import { defaultLocale } from "@/i18n/config";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { normalizeLocale } from "@/lib/email/locale";
import { waitlistMailFailedEmail, waitlistPromotedEmail } from "@/lib/email-templates";
import { generateToken, hashToken } from "@/lib/magic-link";
import { lockTournamentRow } from "@/lib/rounds/lock";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { countEntrants, loadStageLock, mayChangeRegistration } from "./state";

export const waitlistActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("promote"), registrationId: z.string().min(1).max(100) }),
  z.object({ action: z.literal("order"), ids: z.array(z.string().max(100)).min(1).max(10_000) }),
]);

export type WaitlistEventKind = "JOINED" | "PROMOTED" | "PROMOTED_BY_STAFF" | "MOVED" | "LEFT" | "MAIL_FAILED";

type Tx = Prisma.TransactionClient;
type Entry = Pick<Registration, "id" | "playerData">;

export const entrantName = (r: Pick<Registration, "playerData">) => String((r.playerData as { name?: unknown } | null)?.name ?? "");

export const noteWaitlist = (tx: Tx, tournamentId: string, entry: Entry, kind: WaitlistEventKind, actor: string | null = null) =>
  tx.waitlistEvent.create({ data: { tournamentId, registrationId: entry.id, name: entrantName(entry), kind, actor } });

const ORDER = [{ waitlistPosition: "asc" }, { createdAt: "asc" }, { id: "asc" }] satisfies Prisma.RegistrationOrderByWithRelationInput[];

/** The waiting entries, the next one first. */
export const loadWaiting = (client: Pick<Tx, "registration">, tournamentId: string) =>
  client.registration.findMany({ where: { tournamentId, status: "WAITLISTED" }, orderBy: ORDER, select: { id: true, playerData: true, email: true, waitlistPosition: true } });

/** The position to give the next one who joins. Under the Tournament row. */
export async function nextWaitlistPosition(tx: Tx, tournamentId: string): Promise<number> {
  const last = await tx.registration.aggregate({ where: { tournamentId, status: "WAITLISTED" }, _max: { waitlistPosition: true } });
  return (last._max.waitlistPosition ?? 0) + 1;
}

/** Each waiting entry's place in the queue, from 1. */
export async function waitlistPlaces(tournamentId: string): Promise<Map<string, number>> {
  return new Map((await loadWaiting(db, tournamentId)).map((r, i) => [r.id, i + 1]));
}

interface Promoted {
  registration: Registration;
  token: string;
}

/** Gives a waiting entry its place. Under the Tournament row, with a place free. */
async function promote(tx: Tx, entry: Entry, tournamentId: string, actor: string | null, mail: boolean): Promise<Promoted> {
  const token = generateToken();
  const registration = await tx.registration.update({
    where: { id: entry.id },
    data: { status: "PENDING", waitlistPosition: null, promotedAt: new Date(), promotionMail: mail ? "PENDING" : null, promotionTokenHash: hashToken(token) },
  });
  await noteWaitlist(tx, tournamentId, entry, actor === null ? "PROMOTED" : "PROMOTED_BY_STAFF", actor);
  return { registration, token };
}

const freePlaces = (max: number | null, entrants: number) => (max === null ? Infinity : max - entrants);

/**
 * Lets the next people in while places are free and the registration runs.
 * Safe to call at any time and any number of times; never throws: what freed
 * the place has happened already.
 */
export async function fillFreedPlaces(tournamentId: string): Promise<number> {
  try {
    if ((await db.registration.count({ where: { tournamentId, status: "WAITLISTED" } })) === 0) return 0;
    const promoted = await db.$transaction(async (tx) => {
      await lockTournamentRow(tx, tournamentId);
      const tournament = await tx.tournament.findUnique({ where: { id: tournamentId } });
      // After the deadline or the start the arbiter decides.
      if (!tournament || !mayChangeRegistration({ ...tournament, stageLock: await loadStageLock(tx, tournamentId) })) return [];
      const free = freePlaces(tournament.registrationMaxPlayers, await countEntrants(tx, tournament));
      if (free <= 0) return [];
      const out: Promoted[] = [];
      for (const entry of (await loadWaiting(tx, tournamentId)).slice(0, free)) out.push(await promote(tx, entry, tournamentId, null, !tournament.isTestCopy));
      return out;
    }, TOURNAMENT_WRITE_TX);
    for (const p of promoted) await mailPromoted(p);
    return promoted.length;
  } catch (err) {
    console.error("[waitlist] filling the freed places failed", err);
    return 0;
  }
}

export type PromoteOutcome = "ok" | "full" | "gone" | "over";

/** The arbiter lets one in, whatever the order and also after the deadline, as long as a place is free. */
export async function promoteByStaff(tournamentId: string, registrationId: string, actor: string): Promise<PromoteOutcome> {
  const outcome = await db.$transaction(async (tx): Promise<PromoteOutcome | Promoted> => {
    await lockTournamentRow(tx, tournamentId);
    const tournament = await tx.tournament.findUnique({ where: { id: tournamentId } });
    if (!tournament || tournament.status === "COMPLETED") return "over";
    const entry = await tx.registration.findFirst({ where: { id: registrationId, tournamentId, status: "WAITLISTED" } });
    if (!entry) return "gone";
    if (freePlaces(tournament.registrationMaxPlayers, await countEntrants(tx, tournament)) <= 0) return "full";
    return promote(tx, entry, tournamentId, actor, !tournament.isTestCopy);
  });
  if (typeof outcome === "string") return outcome;
  await mailPromoted(outcome);
  return "ok";
}

/** The arbiter's order. False: the list changed meanwhile, nothing is written. */
export async function reorderWaitlist(tournamentId: string, ids: readonly string[], actor: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    await lockTournamentRow(tx, tournamentId);
    const waiting = await loadWaiting(tx, tournamentId);
    if (waiting.length !== ids.length || new Set(ids).size !== ids.length || waiting.some((w) => !ids.includes(w.id))) return false;
    for (const [i, id] of ids.entries()) {
      const entry = waiting.find((w) => w.id === id)!;
      if (waiting[i].id !== id || entry.waitlistPosition !== i + 1) await tx.registration.update({ where: { id }, data: { waitlistPosition: i + 1 } });
    }
    const moved = movedEntry(waiting.map((w) => w.id), ids);
    if (moved) await noteWaitlist(tx, tournamentId, waiting.find((w) => w.id === moved)!, "MOVED", actor);
    return true;
  }, TOURNAMENT_WRITE_TX);
}

/** Which entry was moved: the one without which both orders are the same. */
export function movedEntry(before: readonly string[], after: readonly string[]): string | null {
  const from = before.findIndex((id, i) => id !== after[i]);
  if (from < 0) return null;
  const without = (list: readonly string[], id: string) => list.filter((x) => x !== id).join();
  return [after[from], before[from]].find((id) => without(before, id) === without(after, id)) ?? after[from];
}

/** The mail to somebody let in. It fails: the place stays theirs, the arbiter is told. */
async function mailPromoted({ registration, token }: Promoted): Promise<void> {
  if (registration.promotionMail === null) return;
  let sent = false;
  const tournament = await db.tournament.findUnique({ where: { id: registration.tournamentId }, select: { id: true, name: true, publicSlug: true, createdBy: { select: { email: true } } } });
  if (!tournament) return;
  const name = entrantName(registration);
  try {
    const locale = normalizeLocale((registration.playerData as { _preferredLocale?: string })._preferredLocale);
    const url = `${getServerBaseUrl()}/public/tournaments/${encodeURIComponent(tournament.publicSlug || tournament.id)}/register/manage?token=${token}`;
    const t = await getTranslations({ locale, namespace: "email" });
    sent = (await sendEmail({ to: registration.email, subject: `${t("waitlistPromotedSubject")} - ${tournament.name}`, html: await waitlistPromotedEmail(locale, tournament.name, name, url) })).ok;
  } catch (err) {
    console.error("[waitlist] mail to a promoted player failed", err);
  }
  await db.registration.update({ where: { id: registration.id }, data: { promotionMail: sent ? "SENT" : "FAILED" } });
  if (sent) return;
  await db.waitlistEvent.create({ data: { tournamentId: tournament.id, registrationId: registration.id, name, kind: "MAIL_FAILED" } });
  if (!tournament.createdBy.email) return;
  const t = await getTranslations({ locale: defaultLocale, namespace: "email" });
  await sendEmail({
    to: tournament.createdBy.email,
    subject: `${t("waitlistMailFailedSubject")} - ${tournament.name}`,
    html: await waitlistMailFailedEmail(defaultLocale, tournament.name, name, registration.email, `${getServerBaseUrl()}/tournaments/${tournament.id}/registrations`),
  });
}
