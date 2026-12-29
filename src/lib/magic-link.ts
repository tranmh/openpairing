import crypto from "crypto";
import { db } from "./db";

const TOKEN_BYTES = 48;
const MAX_TOKENS_PER_HOUR = 3;

// TTLs per scope. The TOURNAMENT_PORTAL / WALK_IN_PORTAL TTLs are how
// long the URL stays REDEEMABLE; redemption is single-use, after which
// the portal cookie carries the session for COOKIE_MAX_AGE.
const ONE_MINUTE_MS = 60 * 1000;
const ONE_HOUR_MS = 60 * ONE_MINUTE_MS;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

export const MAGIC_LINK_TTL_MS = {
  USER_AUTH: 15 * ONE_MINUTE_MS,
  PROFILE_CLAIM: 15 * ONE_MINUTE_MS,
  TOURNAMENT_PORTAL: 30 * ONE_DAY_MS,
  WALK_IN_PORTAL: 90 * ONE_DAY_MS,
} as const;

export function generateToken(): string {
  return crypto.randomBytes(TOKEN_BYTES).toString("hex");
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function expiryFor(scope: keyof typeof MAGIC_LINK_TTL_MS): Date {
  return new Date(Date.now() + MAGIC_LINK_TTL_MS[scope]);
}

export async function createMagicLinkToken(
  email: string,
  tournamentId: string
): Promise<{ token: string } | { error: string }> {
  const normalizedEmail = email.toLowerCase().trim();

  // Rate limiting: max tokens per email/tournament per hour
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentCount = await db.magicLinkToken.count({
    where: {
      email: normalizedEmail,
      tournamentId,
      createdAt: { gte: oneHourAgo },
    },
  });

  if (recentCount >= MAX_TOKENS_PER_HOUR) {
    return { error: "Too many magic link requests. Please try again later." };
  }

  // Clean up only EXPIRED tokens for this email+tournament. Live tokens
  // must survive so the per-hour count above can actually reach the cap —
  // deleting them all here would reset the counter on every request and
  // turn the public magic-link route into an unlimited mail cannon.
  await db.magicLinkToken.deleteMany({
    where: {
      email: normalizedEmail,
      tournamentId,
      expiresAt: { lt: new Date() },
    },
  });

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);

  await db.magicLinkToken.create({
    data: {
      email: normalizedEmail,
      tokenHash,
      tournamentId,
      expiresAt: expiryFor("TOURNAMENT_PORTAL"),
    },
  });

  // Audit each issuance under the SYSTEM actor — a portal link can grant
  // game-result write access; arbiters need to see when one was minted.
  // Best-effort: never block link issuance on audit failure.
  try {
    const { logAudit, systemActor, hashEmail } = await import("@/lib/audit");
    await logAudit({
      tournamentId,
      actor: systemActor("magic-link"),
      type: "SYSTEM_MAGIC_LINK_ISSUED",
      meta: { scope: "TOURNAMENT_PORTAL", emailHash: hashEmail(normalizedEmail) },
    });
  } catch (auditErr) {
    console.error("[magic-link] audit row failed:", auditErr);
  }

  return { token: rawToken };
}

export async function verifyMagicLinkToken(
  rawToken: string
): Promise<{ email: string; tournamentId: string } | null> {
  const tokenHash = hashToken(rawToken);

  const record = await db.magicLinkToken.findUnique({ where: { tokenHash } });

  if (!record) return null;
  if (!record.email || !record.tournamentId) return null;
  if (record.scope !== "TOURNAMENT_PORTAL") return null;

  // Token is invalid past its TTL.
  if (record.expiresAt.getTime() <= Date.now()) {
    await db.magicLinkToken.delete({ where: { id: record.id } });
    return null;
  }

  // A finished tournament's link still logs in: the tournament-completed
  // mail links to the portal, where the personal reports are. Its TTL and
  // single use bound it (the completion check once stood in for the expiry
  // removed in 95256a92). Walk-in slips still end with the tournament.

  // Single-use: delete on first successful redemption. The portal cookie
  // minted by the caller carries the session forward; the URL is dead.
  // This shrinks the leak window from the full TTL (30 days) to a single
  // click — mail forwards, browser-sync history, screen shares, log
  // captures of the URL no longer hand attackers a live session.
  await db.magicLinkToken.delete({ where: { id: record.id } });

  return { email: record.email, tournamentId: record.tournamentId };
}

/**
 * Create a walk-in portal access token bound to a specific player. Used by
 * the arbiter to print per-player slips for emailless players.
 *
 * Reissue invalidates: ALL prior WALK_IN_PORTAL tokens for this
 * (player, tournament) are deleted before the new one is minted, so a
 * reprint kills the previous slip. Unlike createMagicLinkToken /
 * createUserAuthToken there is no per-hour `count` rate limit here, so no
 * live rows need to survive for a counter — wiping them is safe and is the
 * point: verifyWalkInToken relies on "print a new one" deadening a lost or
 * photographed slip within its 90-day TTL.
 */
export async function createWalkInToken(
  playerId: string,
  tournamentId: string
): Promise<{ token: string }> {
  await db.magicLinkToken.deleteMany({
    where: {
      playerId,
      tournamentId,
      scope: "WALK_IN_PORTAL",
    },
  });
  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  await db.magicLinkToken.create({
    data: {
      tokenHash,
      tournamentId,
      playerId,
      scope: "WALK_IN_PORTAL",
      expiresAt: expiryFor("WALK_IN_PORTAL"),
    },
  });
  return { token: rawToken };
}

/**
 * Verify a walk-in token and return the bound playerId + tournamentId.
 */
export async function verifyWalkInToken(
  rawToken: string,
  options: { tournamentId?: string } = {},
): Promise<{ playerId: string; tournamentId: string } | null> {
  const tokenHash = hashToken(rawToken);
  const record = await db.magicLinkToken.findUnique({
    where: { tokenHash },
    include: { tournament: { select: { status: true } } },
  });
  if (!record) return null;
  if (record.scope !== "WALK_IN_PORTAL") return null;
  if (!record.playerId || !record.tournamentId) return null;
  // A link opened under another tournament's address: refused, and not used up
  // (whoever holds the link may still open it at the right address).
  if (options.tournamentId !== undefined && record.tournamentId !== options.tournamentId) return null;
  if (record.expiresAt.getTime() <= Date.now()) {
    await db.magicLinkToken.delete({ where: { id: record.id } });
    return null;
  }
  if (record.tournament?.status === "COMPLETED") {
    await db.magicLinkToken.delete({ where: { id: record.id } });
    return null;
  }
  // Single-use: see verifyMagicLinkToken comment. Walk-in TTL is 90 days,
  // even worse if the printed slip is photographed — kill the token after
  // first use and force the arbiter to print a new one if needed.
  await db.magicLinkToken.delete({ where: { id: record.id } });
  return { playerId: record.playerId, tournamentId: record.tournamentId };
}

/**
 * Phase C — passwordless PLAYER auth.
 *
 * Mints a `USER_AUTH`-scoped magic link for a known email. Same hash + rate-
 * limit pattern as `createMagicLinkToken`, but no `tournamentId` (this is a
 * cross-tournament User session). Reuses the `email` field on the
 * MagicLinkToken row to identify the User on verification.
 */
export async function createUserAuthToken(
  email: string
): Promise<{ token: string } | { error: string }> {
  const normalizedEmail = email.toLowerCase().trim();

  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const recentCount = await db.magicLinkToken.count({
    where: {
      email: normalizedEmail,
      scope: "USER_AUTH",
      createdAt: { gte: oneHourAgo },
    },
  });
  if (recentCount >= MAX_TOKENS_PER_HOUR) {
    return { error: "Too many sign-in link requests. Please try again later." };
  }

  // Clean up only EXPIRED USER_AUTH tokens for this email. Live tokens must
  // survive so the per-hour count above can reach the cap (see
  // createMagicLinkToken). Single-use is enforced at redemption, where the
  // verified row is deleted — multiple live rows are fine because lookup is
  // by unique tokenHash.
  await db.magicLinkToken.deleteMany({
    where: {
      email: normalizedEmail,
      scope: "USER_AUTH",
      expiresAt: { lt: new Date() },
    },
  });

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  await db.magicLinkToken.create({
    data: {
      email: normalizedEmail,
      tokenHash,
      scope: "USER_AUTH",
      expiresAt: expiryFor("USER_AUTH"),
    },
  });
  return { token: rawToken };
}

/**
 * Verify a PROFILE_CLAIM token. Returns the bound email + profileKey on
 * success, null on not-found/wrong-scope/missing-fields/expired. Tokens
 * are single-use; the caller is responsible for deleting on success.
 */
export async function verifyProfileClaimToken(
  rawToken: string
): Promise<{ email: string; profileKey: string; tokenId: string } | null> {
  const tokenHash = hashToken(rawToken);
  const record = await db.magicLinkToken.findUnique({ where: { tokenHash } });
  if (!record) return null;
  if (record.scope !== "PROFILE_CLAIM") return null;
  if (!record.email || !record.profileKey) return null;
  if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
    await db.magicLinkToken.delete({ where: { id: record.id } });
    return null;
  }
  return { email: record.email, profileKey: record.profileKey, tokenId: record.id };
}

/**
 * Verify a USER_AUTH token. Returns the email on success, null on
 * not-found/wrong-scope/missing-email/expired. Caller should resolve email → User.
 *
 * Tokens are single-use. The verification path is responsible for deleting
 * the row after a successful sign-in to prevent replay.
 */
export async function verifyUserAuthToken(
  rawToken: string
): Promise<{ email: string; tokenId: string } | null> {
  const tokenHash = hashToken(rawToken);
  const record = await db.magicLinkToken.findUnique({ where: { tokenHash } });
  if (!record) return null;
  if (record.scope !== "USER_AUTH") return null;
  if (!record.email) return null;
  if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
    await db.magicLinkToken.delete({ where: { id: record.id } });
    return null;
  }
  return { email: record.email, tokenId: record.id };
}
