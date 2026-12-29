/**
 * The checkout lock inside the mutation guard (docs/plans/offline-single-
 * binary.md, Phase 3a; isolation rule 4): `requireTournamentAccess` reads the
 * three checkout columns with the row it already loads and calls this. Not
 * checked out → null at once, no query, no translation. Checked out → the
 * explained block TOURNAMENT_CHECKED_OUT (409, class ii: no acknowledgement
 * lifts it), naming who holds it, on which device, since when.
 */
import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { API_METHOD_HINT_HEADER, API_PATH_HINT_HEADER } from "@/lib/api-token/scope";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { BLOCK_STATUS, blockBody, type BlockInstance, type MessageParams } from "@/lib/blocks/response";
import { isOfflineProfile } from "./profile";

export interface CheckoutColumns {
  /** `undefined` (a row read without the column) counts as not checked out. */
  checkedOutAt: Date | null | undefined;
  checkedOutById: string | null | undefined;
  checkedOutDevice: string | null | undefined;
}

/** The block of a checked-out tournament (pure). */
export function checkedOutBlock(row: CheckoutColumns, holderName: string | null): BlockInstance {
  const params = {
    holder: holderName ?? "?",
    device: row.checkedOutDevice ?? "?",
    since: row.checkedOutAt?.toISOString() ?? "",
  };
  return {
    code: "TOURNAMENT_CHECKED_OUT",
    error: { ns: "apiError", key: "tournamentCheckedOut", params },
    params,
    extra: { checkedOut: { holderId: row.checkedOutById, ...params } },
  };
}

/**
 * A GET / HEAD request (the method the proxy stamps on every request,
 * `API_METHOD_HINT_HEADER`; client copies are stripped). Several GET routes
 * use the mutation guard as their "owner or collaborator" read check
 * (registrations, backups, audit, the backup export, images, broadcast,
 * check-ins, disputes, collaborators); a read writes nothing, so a checkout
 * must not refuse it. No header (no proxy: in-process tests, scripts) counts
 * as a write — the safe side. Read only when the tournament IS checked out.
 */
async function isReadRequest(): Promise<boolean> {
  try {
    const method = (await headers()).get(API_METHOD_HINT_HEADER);
    return method === "GET" || method === "HEAD";
  } catch {
    return false;
  }
}

/** Null when the tournament is not checked out (no query, no await); else the 409 of the block, or null for a read. */
export function checkoutGuardResponse(
  tournamentId: string,
  row: CheckoutColumns,
): null | Promise<NextResponse | null> {
  if (row.checkedOutAt == null) return null;
  return (async () => {
    if (await isReadRequest()) return null;
    const holder = row.checkedOutById
      ? await db.user.findUnique({ where: { id: row.checkedOutById }, select: { name: true } })
      : null;
    const namespaces = ["blocks", "apiError"] as const;
    const t = new Map<string, (key: string, params?: MessageParams) => string>();
    for (const ns of namespaces) {
      t.set(ns, (await getTranslations(ns)) as unknown as (key: string, params?: MessageParams) => string);
    }
    const body = blockBody(
      checkedOutBlock(row, holder?.name ?? null),
      (ns, key, params) => (t.get(ns) ?? ((k: string) => k))(key, params),
      tournamentId,
    );
    return NextResponse.json(body, { status: BLOCK_STATUS });
  })();
}

/**
 * The event DELETE (`requireEventAccess(id, { checkoutLock: true })`):
 * refused with the same block while a tournament of the event — or, from
 * Phase 3b, the event itself — is checked out (docs/plans/offline-single-
 * binary.md, finding 53 (a)). Deleting the event would detach the tournament
 * (`eventId` SetNull) under the laptop's feet. Null otherwise (one query).
 */
export async function eventCheckoutGuardResponse(eventId: string): Promise<null | NextResponse> {
  if (isOfflineProfile()) {
    // Phase 3b, A.7: on the laptop, an event linked to openpairing.org is not deleted (check it in first).
    const { syncUnitOfEvent } = await import("./local-sync-rules");
    // No link: the workaround opens a tournament, and this is an event (the reason says where to check it in).
    if (await syncUnitOfEvent(db, eventId)) return localRuleResponse("DELETE_LINKED", eventId, []);
  }
  const [tournament, event] = await Promise.all([
    db.tournament.findFirst({
      where: { eventId, checkedOutAt: { not: null } },
      select: { id: true, checkedOutAt: true, checkedOutById: true, checkedOutDevice: true },
    }),
    db.event.findUnique({
      where: { id: eventId },
      select: { checkedOutAt: true, checkedOutById: true, checkedOutDevice: true },
    }),
  ]);
  if (tournament) return checkoutGuardResponse(tournament.id, tournament);
  if (event?.checkedOutAt) {
    // An event checkout (Phase 3b) names no single tournament.
    return checkoutGuardResponse(eventId, event);
  }
  return null;
}

/**
 * Phase 3b, A.7 — the binary's local rules for a tournament linked to
 * openpairing.org (checked out, alone or with its event). The laptop is the
 * writer, so everything is allowed except what would break the sync:
 *
 * - deleting it (`DELETE /api/tournaments/{id}`): the server would keep a
 *   lock nobody can lift from here and the event push would miss it —
 *   refused; check it in (or wait for the release) first;
 * - restoring a classic backup over it (`POST …/restore`,
 *   `POST …/backups/{backupId}`): the restore writes new row ids, the next
 *   push would rewrite every id online (public links, portal sign-ins,
 *   follows) — refused; "Download again" re-imports the server's state with
 *   its ids;
 * - a player move between it and a tournament of another sync unit
 *   (`POST /api/tournaments/{source}/players/move`, checked at the
 *   destination's guard call, which knows both ids): allowed only inside one
 *   unit (both in one checked-out event, or neither linked);
 * - moving it out of / into its checked-out event (`PUT …/event`).
 *
 * Offline profile only: outside it this returns null at once (no await, no
 * query). In the profile a query runs only for those four request shapes
 * (the method and path the proxy stamps).
 */
export function localSyncGuardResponse(tournamentId: string): null | Promise<NextResponse | null> {
  if (!isOfflineProfile()) return null;
  return (async () => {
    let method: string | null = null;
    let path: string | null = null;
    try {
      const h = await headers();
      method = h.get(API_METHOD_HINT_HEADER);
      path = h.get(API_PATH_HINT_HEADER);
    } catch {
      return null;
    }
    const rule = localRuleFor(method, path, tournamentId);
    if (!rule) return null;
    const { localSyncRefusal } = await import("./local-sync-rules");
    const code = await localSyncRefusal(db, rule, tournamentId);
    if (!code) return null;
    return localRuleResponse(code, tournamentId);
  })();
}

/** A local rule's refusal as the explained 409 block (`code` = the rule's code; way out: Offline & Sync; finding 73). */
async function localRuleResponse(
  code: import("./local-sync-rules").LocalRuleCode,
  id: string,
  workarounds?: [],
): Promise<NextResponse> {
  const t = await getTranslations("offlineBinary");
  const { syncBlockInstance } = await import("./sync-blocks");
  const { syncBlockResponse } = await import("./sync-block-response");
  const instance = syncBlockInstance(code, t(`localRules.${code}`))!;
  return syncBlockResponse(workarounds ? { ...instance, workarounds } : instance, id);
}

export type LocalRule = { kind: "delete" } | { kind: "restore" } | { kind: "event" } | { kind: "move"; sourceId: string };

/** Which local rule a request is subject to (pure). */
export function localRuleFor(method: string | null, path: string | null, tournamentId: string): LocalRule | null {
  if (!method || !path) return null;
  const m = /^\/api\/tournaments\/([^/]+)(\/.*)?$/.exec(path);
  if (!m) return null;
  const [, id, rest = ""] = m;
  if (method === "DELETE" && rest === "" && id === tournamentId) return { kind: "delete" };
  if (method === "POST" && id === tournamentId && (rest === "/restore" || /^\/backups\/[^/]+$/.test(rest))) return { kind: "restore" };
  if (method === "PUT" && id === tournamentId && rest === "/event") return { kind: "event" };
  if (method === "POST" && rest === "/players/move" && id !== tournamentId) return { kind: "move", sourceId: id };
  return null;
}
