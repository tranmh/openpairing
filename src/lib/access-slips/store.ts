/**
 * Access slips in the database (docs/plans/offline-single-binary.md, Phase 4
 * C): a slip is a `MagicLinkToken` row of scope WALK_IN_PORTAL whose
 * `tokenHash` is `slip:` + the keyed hash of its code (`code.ts`) — the same
 * table, scope and "a new one deletes the old ones" rule as the walk-in links
 * (`magic-link.ts`), no new table. Unlike a walk-in link a slip is not
 * single-use: a player signs in on a second device, or again after the
 * session ended, with the same code until it is re-issued, revoked, expired
 * or the tournament is finished.
 *
 * Writers do no audit (the route does).
 */
import { notifySlipsChanged } from "./revocations";
import { db } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db-errors";
import { generateSlipCode, normalizeSlipCode, SLIP_HASH_PREFIX, slipCodeHash, slipSecret } from "./code";
import { slipExpiry } from "./policy";

const SLIP_WHERE = { scope: "WALK_IN_PORTAL" as const, tokenHash: { startsWith: SLIP_HASH_PREFIX } };

export interface IssuedSlip {
  playerId: string;
  /** Canonical 8 symbols; shown once, never stored. */
  code: string;
  expiresAt: Date;
}

/**
 * New slips for `playerIds` (of `tournamentId`): each player's earlier slip and
 * walk-in link are deleted first, so a re-issue deadens the old paper at once
 * (`keepWalkInLink`: only the earlier slip — the caller has just minted the
 * player's new walk-in link, which deleted the rest).
 */
export async function issueSlips(
  tournament: { id: string; dateFrom: Date | null; dateTo: Date | null },
  playerIds: readonly string[],
  options: { keepWalkInLink?: boolean; now?: Date } = {},
): Promise<IssuedSlip[]> {
  const now = options.now ?? new Date();
  const secret = slipSecret();
  const expiresAt = slipExpiry(tournament, now);
  const out: IssuedSlip[] = [];
  for (const playerId of playerIds) {
    await db.magicLinkToken.deleteMany({
      where: { tournamentId: tournament.id, playerId, ...(options.keepWalkInLink ? SLIP_WHERE : { scope: "WALK_IN_PORTAL" as const }) },
    });
    for (let attempt = 0; ; attempt += 1) {
      const code = generateSlipCode();
      try {
        await db.magicLinkToken.create({
          data: { tokenHash: slipCodeHash(code, tournament.id, secret), tournamentId: tournament.id, playerId, scope: "WALK_IN_PORTAL", expiresAt },
        });
        out.push({ playerId, code, expiresAt });
        break;
      } catch (err) {
        // Two equal codes in one tournament (p ≈ n / 2^40): draw again.
        if (!isUniqueViolation(err) || attempt >= 3) throw err;
      }
    }
  }
  // Finding 91: a re-issue deleted the earlier slips — open streams bound to them re-check their seat.
  if (playerIds.length > 0) notifySlipsChanged(tournament.id, [...playerIds]);
  return out;
}

/** Deletes the slips of `playerIds` (absent: every slip of the tournament). Returns the players whose slip was removed. */
export async function revokeSlips(tournamentId: string, playerIds?: readonly string[]): Promise<string[]> {
  const where = { tournamentId, ...SLIP_WHERE, ...(playerIds ? { playerId: { in: [...playerIds] } } : {}) };
  const rows = await db.magicLinkToken.findMany({ where, select: { playerId: true } });
  await db.magicLinkToken.deleteMany({ where });
  const revoked = [...new Set(rows.map((r) => r.playerId).filter((id): id is string => !!id))];
  // Finding 91: open streams of these identities re-check their seat now (requests re-check the row anyway).
  notifySlipsChanged(tournamentId, playerIds ? [...playerIds] : null);
  return revoked;
}

/** Player id → expiry of their valid slip. */
export async function validSlips(tournamentId: string, now = new Date()): Promise<Map<string, Date>> {
  const rows = await db.magicLinkToken.findMany({
    where: { tournamentId, ...SLIP_WHERE, expiresAt: { gt: now } },
    select: { playerId: true, expiresAt: true },
  });
  return new Map(rows.filter((r) => r.playerId).map((r) => [r.playerId as string, r.expiresAt]));
}

export interface SlipMatch {
  slipId: string;
  playerId: string;
  expiresAt: Date;
}

/**
 * The slip a typed code names in this tournament, or null: unknown, expired,
 * its player withdrawn, or the tournament finished. One answer for all of
 * them (no enumeration).
 */
export async function findSlipByCode(tournamentId: string, typed: string, now = new Date()): Promise<SlipMatch | null> {
  const code = normalizeSlipCode(typed);
  if (!code) return null;
  const row = await db.magicLinkToken.findUnique({
    where: { tokenHash: slipCodeHash(code, tournamentId, slipSecret()) },
    select: { id: true, playerId: true, tournamentId: true, scope: true, expiresAt: true, tournament: { select: { status: true } }, player: { select: { active: true } } },
  });
  return usableSlip(row, tournamentId, now);
}

/** A slip session's row, re-read on every request: gone (re-issued, revoked) or no longer usable → null. */
export async function findSlipById(slipId: string, tournamentId: string, now = new Date()): Promise<SlipMatch | null> {
  const row = await db.magicLinkToken.findUnique({
    where: { id: slipId },
    select: { id: true, playerId: true, tournamentId: true, scope: true, expiresAt: true, tokenHash: true, tournament: { select: { status: true } }, player: { select: { active: true } } },
  });
  if (row && !row.tokenHash.startsWith(SLIP_HASH_PREFIX)) return null;
  return usableSlip(row, tournamentId, now);
}

type SlipRow = {
  id: string;
  playerId: string | null;
  tournamentId: string | null;
  scope: string;
  expiresAt: Date;
  tournament: { status: string } | null;
  player: { active: boolean } | null;
} | null;

/**
 * The player's usable slip, or null (finding 85: a walk-in link is issued
 * together with the player's slip, so opening the link signs in as that slip
 * — bound to its row: re-issue / revoke end the session as for a typed code).
 */
export async function findSlipForPlayer(tournamentId: string, playerId: string, now = new Date()): Promise<SlipMatch | null> {
  const row = await db.magicLinkToken.findFirst({
    where: { tournamentId, playerId, ...SLIP_WHERE },
    orderBy: { createdAt: "desc" },
    select: { id: true, playerId: true, tournamentId: true, scope: true, expiresAt: true, tournament: { select: { status: true } }, player: { select: { active: true } } },
  });
  return usableSlip(row, tournamentId, now);
}

/** The checks of a slip row (pure). */
export function usableSlip(row: SlipRow, tournamentId: string, now: Date): SlipMatch | null {
  if (!row || row.scope !== "WALK_IN_PORTAL" || !row.playerId || row.tournamentId !== tournamentId) return null;
  if (row.expiresAt.getTime() <= now.getTime()) return null;
  if (row.tournament?.status === "COMPLETED") return null;
  if (!row.player?.active) return null;
  return { slipId: row.id, playerId: row.playerId, expiresAt: row.expiresAt };
}

/**
 * Finding 87c: the address each player's slip was printed for. A code is
 * stored only as its keyed hash, so a slip cannot be printed again — but the
 * issue's audit entry records the link base the QR codes named
 * (`meta.linkBase`), so the page can say which slips name another address
 * than this server's now (the laptop on another port, another network).
 * Newest entry first; a player's newest issue counts. Pure.
 */
export function printedForFromAudit(entries: ReadonlyArray<{ payload: unknown }>): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of entries) {
    const meta = (e.payload as { meta?: { playerIds?: unknown; linkBase?: unknown } } | null)?.meta;
    if (!meta || !Array.isArray(meta.playerIds)) continue;
    for (const id of meta.playerIds) {
      if (typeof id !== "string" || out.has(id)) continue;
      // An older entry without the base: unknown, and older entries must not answer for this issue.
      out.set(id, typeof meta.linkBase === "string" ? meta.linkBase : "");
    }
  }
  for (const [id, base] of out) if (!base) out.delete(id);
  return out;
}

/** Player id → the link base their newest slip was printed for (where recorded). */
export async function slipsPrintedFor(tournamentId: string): Promise<Map<string, string>> {
  const entries = await db.tournamentAuditEvent.findMany({
    where: { tournamentId, type: "ACCESS_SLIP_ISSUED" },
    orderBy: { createdAt: "desc" },
    select: { payload: true },
  });
  return printedForFromAudit(entries);
}
