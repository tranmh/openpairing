import { timingSafeEqual } from "crypto";
import { generateToken, hashToken } from "./magic-link";

/**
 * Timing-safe comparison of invite tokens.
 * Returns true if the provided token matches the stored token.
 * Returns false if either token is null/empty or they don't match.
 */
export function verifyInviteToken(
  providedToken: string | null | undefined,
  storedToken: string | null
): boolean {
  if (!providedToken || !storedToken) return false;

  const a = Buffer.from(providedToken, "utf-8");
  const b = Buffer.from(storedToken, "utf-8");
  if (a.length !== b.length) return false;

  return timingSafeEqual(a, b);
}

/**
 * Validates invite-only access for a tournament.
 * Returns { allowed: true } if access is permitted, or { allowed: false, reason } if not.
 */
export function checkInviteAccess(
  tournament: { isInviteOnly: boolean; registrationToken: string | null },
  inviteParam: string | null | undefined
): { allowed: true } | { allowed: false; reason: string } {
  if (!tournament.isInviteOnly) {
    return { allowed: true };
  }

  if (!tournament.registrationToken) {
    return { allowed: false, reason: "Registration is currently closed for this invite-only tournament" };
  }

  if (!verifyInviteToken(inviteParam, tournament.registrationToken)) {
    return { allowed: false, reason: "Invalid or missing invite token" };
  }

  return { allowed: true };
}

// ─── Team leagues, Phase 5: invitations of team officials and club admins ───
//
// The same token discipline as the magic links (src/lib/magic-link.ts): 48
// random bytes, only the sha256 hash at rest (`LeagueInvite.tokenHash`),
// single use (`acceptedAt`), expiring (`LEAGUE_INVITE_TTL_MS`), and limited
// per inviter and address, per address and per inviter an hour (below),
// counted on the stored rows so a refused attempt writes nothing.


export const LEAGUE_INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
/**
 * Phase 5 review m5: the limits of an hour. One inviter invites one address
 * at most `LEAGUE_INVITES_PER_HOUR` times (the magic-link limit), so one
 * inviter cannot use up an address's quota for every other inviter; an
 * address gets at most `LEAGUE_INVITES_PER_ADDRESS_HOUR` invitations from
 * all inviters together (no mailbox flooded through many accounts); an
 * inviter sends at most `LEAGUE_INVITES_PER_INVITER_HOUR` invitations (no
 * relay for mail to arbitrary addresses).
 */
export const LEAGUE_INVITES_PER_HOUR = 3;
export const LEAGUE_INVITES_PER_ADDRESS_HOUR = 10;
export const LEAGUE_INVITES_PER_INVITER_HOUR = 20;

/** A fresh invitation token and its hash (the hash is stored, the token mailed). */
export function newLeagueInviteToken(): { token: string; tokenHash: string } {
  const token = generateToken();
  return { token, tokenHash: hashToken(token) };
}

/** The stored hash of a presented invitation token. */
export function leagueInviteTokenHash(token: string): string {
  return hashToken(token);
}

/** Why an invitation cannot be accepted (null: it can). Pure. */
export function leagueInviteRefusal(
  invite: { expiresAt: Date; acceptedAt: Date | null; revokedAt: Date | null } | null,
  now: Date,
): "inviteNotFound" | "inviteExpired" | "inviteUsed" | "inviteRevoked" | null {
  if (!invite) return "inviteNotFound";
  if (invite.revokedAt) return "inviteRevoked";
  if (invite.acceptedAt) return "inviteUsed";
  if (invite.expiresAt.getTime() <= now.getTime()) return "inviteExpired";
  return null;
}
