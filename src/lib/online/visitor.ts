// Online play (docs/plans/online-play.md): which Player rows of a tournament
// the current visitor is. The reads behind `seatOf` (seat.ts). Server-only:
// reads the portal cookie.

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { emailEquals } from "@/lib/email/address";
import { getPortalEmail, getPortalPlayerId, getPortalUserId, getPortalWalkIn } from "@/lib/portal-auth";
import { getSlipPlayerId, readSlipSession, slipSessionPlayer } from "@/lib/access-slips/session";
import { walkInCookiePlayer, type WalkInCookie } from "@/lib/access-slips/walk-in-identity";

interface CheckedIdentity {
  email: string | null;
  walkInPlayerId: string | null;
  slipPlayerId: string | null;
  userIds: string[];
}

/**
 * The union of
 * (a) the tournament's active players whose email is the portal cookie's,
 * (b) the walk-in cookie's player, if it belongs to the tournament — while
 *     the access slip it was issued with is usable (finding 91; a cookie
 *     without that binding: as before),
 * (c) the tournament's players linked to the portal cookie's user or to the
 *     signed-in user (`sessionUserId`),
 * (d) the access slip session's player (docs/plans/offline-single-binary.md,
 *     Phase 4 D; its row re-checked, so a re-issued slip seats nobody).
 */
async function playersOf(tournamentId: string, id: CheckedIdentity): Promise<Set<string>> {
  const or: Prisma.PlayerWhereInput[] = [];
  if (id.email) or.push({ active: true, email: emailEquals(id.email) });
  if (id.walkInPlayerId) or.push({ id: id.walkInPlayerId });
  if (id.slipPlayerId) or.push({ id: id.slipPlayerId });
  if (id.userIds.length > 0) or.push({ userId: { in: id.userIds } });
  if (or.length === 0) return new Set();

  const players = await db.player.findMany({ where: { tournamentId, OR: or }, select: { id: true } });
  return new Set(players.map((p) => p.id));
}

const userIdsOf = (portalUserId: string | null, sessionUserId: string | null) => [...new Set([portalUserId, sessionUserId].filter((id): id is string => !!id))];

/** This request's players (cookies read and their slip rows checked now). */
export async function resolveVisitorPlayerIds(tournamentId: string, sessionUserId: string | null): Promise<Set<string>> {
  const [email, walkInPlayerId, portalUserId, slipPlayerId] = await Promise.all([
    getPortalEmail(tournamentId),
    getPortalPlayerId(tournamentId),
    getPortalUserId(tournamentId),
    getSlipPlayerId(tournamentId),
  ]);
  return playersOf(tournamentId, { email, walkInPlayerId, slipPlayerId, userIds: userIdsOf(portalUserId, sessionUserId) });
}

/**
 * What a request's cookies and session say about the visitor, read once
 * (signatures checked; slip rows NOT yet). An open stream keeps it and checks
 * it again when slips change (finding 91: `playerIdsOfIdentity`) — a later
 * `cookies()` call outside the request would read another request's cookies.
 */
export interface VisitorIdentity {
  email: string | null;
  walkIn: WalkInCookie | null;
  slip: { slipId: string; playerId: string; expiresAt: number } | null;
  userIds: string[];
}

export async function readVisitorIdentity(tournamentId: string, sessionUserId: string | null): Promise<VisitorIdentity> {
  const [email, walkIn, portalUserId, slip] = await Promise.all([
    getPortalEmail(tournamentId),
    getPortalWalkIn(tournamentId),
    getPortalUserId(tournamentId),
    readSlipSession(tournamentId),
  ]);
  return { email, walkIn, slip, userIds: userIdsOf(portalUserId, sessionUserId) };
}

/** The players an identity read earlier speaks for now: the same union, slip rows read again. */
export async function playerIdsOfIdentity(tournamentId: string, identity: VisitorIdentity, now = new Date()): Promise<Set<string>> {
  const [walkInPlayerId, slipPlayerId] = await Promise.all([
    walkInCookiePlayer(identity.walkIn, tournamentId, now),
    slipSessionPlayer(identity.slip, tournamentId, now),
  ]);
  return playersOf(tournamentId, { email: identity.email, walkInPlayerId, slipPlayerId, userIds: identity.userIds });
}
