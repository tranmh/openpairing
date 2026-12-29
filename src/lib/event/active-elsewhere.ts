/**
 * A withdrawn row whose person is active in another tournament of the same
 * event (docs/plans/arbiter-flexibility.md, Phase 4 — final review).
 *
 * A move after the start withdraws the source row and makes the person
 * active in the target (`src/lib/player-move.ts`). Reinstating the source
 * row afterwards — "activate all", the player PATCH, the pairing editor's
 * PLAYER_WITHDRAWN acceptance — would enter one person twice in the event,
 * paired in both tournaments. The routes ask first (PLAYER_ACTIVE_ELSEWHERE)
 * or, in bulk, skip and report the row.
 *
 * The person is found by
 * - the recorded move link (`PLAYER_MOVED` meta `moves[]`), followed through
 *   a chain of moves (A → B → C: active in C) — it also knows a player
 *   entered by name only;
 * - otherwise the moved-out identity rule (`isSamePerson`, moved-out.ts):
 *   strong ids, or account / e-mail with the same name; a differing id or
 *   birth date means two people. Like moved-out.ts, it cannot tell a person
 *   who entered two tournaments on purpose and withdrew from one — there the
 *   arbiter accepts the block.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { isSamePerson, type EventPlayerRow } from "./moved-out";

type Identity = Pick<
  EventPlayerRow,
  "name" | "birthDate" | "userId" | "fideId" | "nationalId" | "pkz" | "dwzIndex" | "email"
>;

/** A move of one row to another (`sourcePlayerId` withdrawn → `targetPlayerId` active). */
export interface MoveLink {
  sourcePlayerId: string;
  targetPlayerId: string;
}

/** Where the person of a withdrawn row is active now. */
export interface ActiveElsewhere {
  /** The withdrawn row asked about. */
  playerId: string;
  name: string;
  /** The active row in the other tournament. */
  otherPlayerId: string;
  tournamentId: string;
  tournamentName: string;
}

/**
 * The move links of `PLAYER_MOVED` audit payloads. A re-point moves the row
 * itself (source = target) and links nothing.
 */
export function moveLinksFromAudits(payloads: readonly unknown[]): MoveLink[] {
  const links: MoveLink[] = [];
  for (const payload of payloads) {
    if (!payload || typeof payload !== "object") continue;
    const moves = (payload as { meta?: { moves?: unknown } }).meta?.moves;
    if (!Array.isArray(moves)) continue;
    for (const m of moves) {
      if (!m || typeof m !== "object") continue;
      const { sourcePlayerId, targetPlayerId, mode } = m as Record<string, unknown>;
      if (typeof sourcePlayerId !== "string" || typeof targetPlayerId !== "string") continue;
      if (mode === "repointed" || sourcePlayerId === targetPlayerId) continue;
      links.push({ sourcePlayerId, targetPlayerId });
    }
  }
  return links;
}

/**
 * The withdrawn `rows` (of one tournament) whose person is active in another
 * tournament of the event: `others` are the ACTIVE rows of the event's other
 * tournaments. The move link wins; the identity rule covers rows without one.
 */
export function findActiveElsewhere(input: {
  rows: readonly (Identity & { id: string })[];
  others: readonly (Identity & { id: string; tournamentId: string; tournamentName: string })[];
  links: readonly MoveLink[];
}): Map<string, ActiveElsewhere> {
  const othersById = new Map(input.others.map((o) => [o.id, o]));
  const next = new Map<string, string[]>();
  for (const l of input.links) {
    const list = next.get(l.sourcePlayerId);
    if (list) list.push(l.targetPlayerId);
    else next.set(l.sourcePlayerId, [l.targetPlayerId]);
  }

  const found = new Map<string, ActiveElsewhere>();
  for (const row of input.rows) {
    let hit = linkedActive(row.id, next, othersById);
    if (!hit) hit = input.others.find((o) => isSamePerson(row, o)) ?? null;
    if (hit) {
      found.set(row.id, {
        playerId: row.id,
        name: row.name,
        otherPlayerId: hit.id,
        tournamentId: hit.tournamentId,
        tournamentName: hit.tournamentName,
      });
    }
  }
  return found;
}

/** Follows the move links from `start` (breadth first) to the first active row elsewhere. */
function linkedActive<O>(start: string, next: ReadonlyMap<string, string[]>, othersById: ReadonlyMap<string, O>): O | null {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length > 0) {
    for (const id of next.get(queue.shift()!) ?? []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const other = othersById.get(id);
      if (other) return other;
      queue.push(id);
    }
  }
  return null;
}

/**
 * The explained block (class i, PLAYER_ACTIVE_ELSEWHERE) for reinstating
 * these rows: `list` names each player with the tournament they are active
 * in; the way out links to the first one's tournament ("move them back from
 * there"). `found` is not empty.
 */
export function activeElsewhereBlock(found: readonly ActiveElsewhere[]): BlockInstance {
  const first = found[0];
  const params = {
    list: found.map((f) => `${f.name} (${f.tournamentName})`).join(", "),
    name: first.name,
    tournament: first.tournamentName,
  };
  return {
    code: "PLAYER_ACTIVE_ELSEWHERE",
    error: { ns: "blocks", key: "reason.PLAYER_ACTIVE_ELSEWHERE", params },
    params,
    workaroundParams: {
      moveBackInstead: { tournamentId: first.tournamentId, name: first.name, tournament: first.tournamentName },
    },
  };
}

const IDENTITY_SELECT = {
  id: true,
  name: true,
  birthDate: true,
  userId: true,
  fideId: true,
  nationalId: true,
  pkz: true,
  dwzIndex: true,
  email: true,
} as const;

type Client = Pick<Prisma.TransactionClient, "tournament" | "player" | "tournamentAuditEvent">;

/**
 * `findActiveElsewhere` for the withdrawn rows of `tournamentId` (all of
 * them, or `playerIds`). Takes `db` or a transaction: a route judges again
 * under its lock what it judged before (a move committed meanwhile). A
 * tournament without an event, or alone in it, has nobody elsewhere.
 */
export async function loadActiveElsewhere(
  client: Client,
  tournamentId: string,
  opts: { playerIds?: readonly string[] } = {},
): Promise<Map<string, ActiveElsewhere>> {
  if (opts.playerIds && opts.playerIds.length === 0) return new Map();
  const tournament = await client.tournament.findUnique({ where: { id: tournamentId }, select: { eventId: true } });
  if (!tournament?.eventId) return new Map();
  const event = await client.tournament.findMany({
    where: { eventId: tournament.eventId },
    select: { id: true, name: true },
  });
  const siblings = event.filter((t) => t.id !== tournamentId);
  if (siblings.length === 0) return new Map();

  const rows = await client.player.findMany({
    where: {
      tournamentId,
      active: false,
      ...(opts.playerIds ? { id: { in: [...opts.playerIds] } } : {}),
    },
    select: IDENTITY_SELECT,
  });
  if (rows.length === 0) return new Map();
  const [others, audits] = await Promise.all([
    client.player.findMany({
      where: { tournamentId: { in: siblings.map((t) => t.id) }, active: true },
      select: { ...IDENTITY_SELECT, tournamentId: true },
    }),
    client.tournamentAuditEvent.findMany({
      where: { tournamentId: { in: [tournamentId, ...siblings.map((t) => t.id)] }, type: "PLAYER_MOVED" },
      select: { payload: true },
    }),
  ]);
  const names = new Map(siblings.map((t) => [t.id, t.name]));
  return findActiveElsewhere({
    rows,
    others: others.map((o) => ({ ...o, tournamentName: names.get(o.tournamentId) ?? "" })),
    links: moveLinksFromAudits(audits.map((a) => a.payload)),
  });
}

/**
 * The withdrawn `playerIds` of `sourceTournamentId` whose person is active in
 * `targetTournamentId` already — a move of them into it would enter the same
 * person a second time (a repeated move after the start: a double click, a
 * retry after a slow answer; Altbach FINDING-20). The move link wins (through
 * a chain of moves); the identity rule covers rows without one. Reads nothing
 * more when none of the rows is withdrawn. Takes `db` or a transaction: the
 * move judges again under its player lock.
 */
export async function loadActiveInTarget(
  client: Pick<Prisma.TransactionClient, "player" | "tournamentAuditEvent">,
  input: { sourceTournamentId: string; targetTournamentId: string; playerIds: readonly string[] },
): Promise<Map<string, ActiveElsewhere>> {
  const { sourceTournamentId, targetTournamentId, playerIds } = input;
  if (playerIds.length === 0) return new Map();
  const rows = await client.player.findMany({
    where: { tournamentId: sourceTournamentId, active: false, id: { in: [...playerIds] } },
    select: IDENTITY_SELECT,
  });
  if (rows.length === 0) return new Map();
  const [others, audits] = await Promise.all([
    client.player.findMany({
      where: { tournamentId: targetTournamentId, active: true },
      select: { ...IDENTITY_SELECT, tournamentId: true, tournament: { select: { name: true } } },
    }),
    client.tournamentAuditEvent.findMany({
      where: { tournamentId: { in: [sourceTournamentId, targetTournamentId] }, type: "PLAYER_MOVED" },
      select: { payload: true },
    }),
  ]);
  return findActiveElsewhere({
    rows,
    others: others.map(({ tournament, ...o }) => ({ ...o, tournamentName: tournament?.name ?? "" })),
    links: moveLinksFromAudits(audits.map((a) => a.payload)),
  });
}

/**
 * The explained block (class ii, MOVE_ALREADY_IN_TARGET) of a move whose
 * people already play in the target: nothing to accept — the way out is the
 * target's player list, where the person is. `found` is not empty.
 */
export function alreadyInTargetBlock(found: readonly ActiveElsewhere[]): BlockInstance {
  const first = found[0];
  const params = {
    list: found.map((f) => f.name).join(", "),
    target: first.tournamentName,
  };
  return {
    code: "MOVE_ALREADY_IN_TARGET",
    error: { ns: "blocks", key: "reason.MOVE_ALREADY_IN_TARGET", params },
    params,
    workaroundParams: { openPlayers: { tournamentId: first.tournamentId } },
  };
}
