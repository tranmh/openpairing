/**
 * The binary's local rules for a tournament linked to openpairing.org
 * (docs/plans/offline-single-binary.md, Phase 3b, A.7; the request shapes in
 * `localRuleFor`, ./checkout-guard.ts). "Linked" = taken offline alone or
 * with its event and not checked in / released (`localSyncStatus`). The
 * sync unit of a tournament: its event when the event is linked, else the
 * tournament itself when linked, else none.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import type { LocalRule } from "./checkout-guard";
import { localSyncStatus, parseLocalState } from "./sync";

export const LOCAL_RULE_CODES = ["DELETE_LINKED", "RESTORE_LINKED", "MOVE_OTHER_UNIT", "EVENT_LINKED", "ATTACH_LINKED"] as const;
export type LocalRuleCode = (typeof LOCAL_RULE_CODES)[number];

type Reader = Pick<PrismaClient, "tournament" | "event">;

const LINKED = new Set(["checked-out-clean", "checked-out-dirty", "pushing", "conflict"]);

function isLinked(row: { remoteId: string | null; remoteRevision: number | null; syncState: string | null } | null): boolean {
  if (!row) return false;
  return LINKED.has(localSyncStatus({ remoteId: row.remoteId, remoteRevision: row.remoteRevision, state: parseLocalState(row.syncState) }, null));
}

/** The sync unit of a tournament (`event:<id>`, `tournament:<id>`) or null when it is not linked. */
export async function syncUnitOf(client: Reader, tournamentId: string): Promise<string | null> {
  const t = await client.tournament.findUnique({
    where: { id: tournamentId },
    select: { eventId: true, remoteId: true, remoteRevision: true, syncState: true },
  });
  if (!t) return null;
  if (t.eventId) {
    const e = await client.event.findUnique({ where: { id: t.eventId }, select: { remoteId: true, remoteRevision: true, syncState: true } });
    if (isLinked(e)) return `event:${t.eventId}`;
  }
  return isLinked(t) ? `tournament:${tournamentId}` : null;
}

/** The refusal of a request under a local rule, or null (allowed). */
export async function localSyncRefusal(client: Reader, rule: LocalRule, tournamentId: string): Promise<LocalRuleCode | null> {
  if (rule.kind === "move") {
    const [source, destination] = await Promise.all([syncUnitOf(client, rule.sourceId), syncUnitOf(client, tournamentId)]);
    return source === destination ? null : "MOVE_OTHER_UNIT";
  }
  const unit = await syncUnitOf(client, tournamentId);
  if (rule.kind === "event") {
    if (unit?.startsWith("event:")) return "EVENT_LINKED";
    // Finding 74 (62): a tournament openpairing.org knows (taken offline alone,
    // uploaded, checked in or released: it has a remote twin) keeps the event
    // link the server holds — `eventId` is a server column a push never
    // changes, so a local attach / detach would never reach the server and the
    // two sides would differ. "Unlink" makes it local-only first. A local-only
    // tournament may join a linked event: it goes up with the event push
    // (created there with its ids, Phase 3b C).
    const t = await client.tournament.findUnique({ where: { id: tournamentId }, select: { remoteId: true } });
    return t?.remoteId ? "ATTACH_LINKED" : null;
  }
  if (!unit) return null;
  if (rule.kind === "delete") return "DELETE_LINKED";
  return "RESTORE_LINKED";
}

/** Is this local event linked (taken offline, not checked in / released)? */
export async function syncUnitOfEvent(client: Reader, eventId: string): Promise<boolean> {
  const e = await client.event.findUnique({ where: { id: eventId }, select: { remoteId: true, remoteRevision: true, syncState: true } });
  return isLinked(e);
}
