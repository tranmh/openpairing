import crypto from "crypto";
import { cookies } from "next/headers";
import { verifyMagicLinkToken, verifyWalkInToken } from "./magic-link";
import { cookiesSecure } from "@/lib/cookie-policy";

const COOKIE_PREFIX = "__portal_";
const COOKIE_MAX_AGE = 24 * 60 * 60; // 24 hours in seconds

function getCookieName(tournamentId: string): string {
  return `${COOKIE_PREFIX}${tournamentId}`;
}

interface CookiePayload {
  email?: string;
  playerId?: string;
  /** Phase B: cross-tournament User identity. Set when the User signs in
   * via NextAuth or via the USER_AUTH magic-link path. */
  userId?: string;
  /** The access slip the walk-in link was issued with (finding 91): the cookie lives only as long as that slip. */
  slipId?: string;
  expires: string;
}

/**
 * The portal cookie carries authenticated state (email / playerId / userId)
 * for 24 h. It MUST be HMAC-signed — without a signature an attacker who
 * knows the victim's email + tournament id (both routinely public) could
 * forge the cookie and gain a portal session as that user.
 *
 * Format: `<base64url(json)>.<base64url(hmac-sha256(secret, json))>`.
 *
 * Secret resolution mirrors NextAuth v5 (see node_modules/next-auth/lib/env.js):
 * `AUTH_SECRET` is the canonical name, `NEXTAUTH_SECRET` is the legacy
 * fallback. Production deploys MUST set at least one. We refuse to mint or
 * read cookies when both are missing rather than fall back to a known value.
 */
function getSecret(): string {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error(
      "AUTH_SECRET (or legacy NEXTAUTH_SECRET) is not configured — portal cookies cannot be issued or verified",
    );
  }
  return secret;
}

function signPayload(payload: CookiePayload): string {
  const json = JSON.stringify(payload);
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(json)
    .digest("base64url");
  return `${Buffer.from(json).toString("base64url")}.${sig}`;
}

/**
 * Verify a signed cookie value and return its payload. Returns null on
 * any failure (missing secret, malformed cookie, bad signature, expired).
 * Constant-time comparison guards against signature-oracle timing attacks.
 */
function verifyAndParse(cookieValue: string | undefined): CookiePayload | null {
  if (!cookieValue) return null;
  const dot = cookieValue.lastIndexOf(".");
  if (dot <= 0 || dot === cookieValue.length - 1) return null;
  const body = cookieValue.slice(0, dot);
  const sig = cookieValue.slice(dot + 1);

  let json: string;
  try {
    json = Buffer.from(body, "base64url").toString("utf-8");
    if (!json) return null;
  } catch {
    return null;
  }

  let secret: string;
  try {
    secret = getSecret();
  } catch {
    return null;
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(json)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;

  let parsed: CookiePayload;
  try {
    parsed = JSON.parse(json) as CookiePayload;
  } catch {
    return null;
  }
  if (!parsed.expires) return null;
  if (new Date(parsed.expires) < new Date()) return null;
  return parsed;
}

/**
 * Get the verified portal email from the cookie for a given tournament.
 * Returns null if no valid cookie exists.
 */
export async function getPortalEmail(
  tournamentId: string
): Promise<string | null> {
  const cookieStore = await cookies();
  const parsed = verifyAndParse(cookieStore.get(getCookieName(tournamentId))?.value);
  if (!parsed?.email) return null;
  return parsed.email.toLowerCase().trim();
}

/**
 * Returns the playerId bound to the walk-in cookie for this tournament,
 * or null when no walk-in cookie exists. Independent of getPortalEmail.
 */
export async function getPortalPlayerId(tournamentId: string): Promise<string | null> {
  const walkIn = await getPortalWalkIn(tournamentId);
  if (!walkIn) return null;
  if (!walkIn.slipId) return walkIn.playerId;
  // Finding 91: a cookie bound to an access slip lives only as long as that slip (re-issue / revoke end it).
  // Lazy: the slip store reads the database; cookies without a binding never load it.
  const { walkInCookiePlayer } = await import("@/lib/access-slips/walk-in-identity");
  return walkInCookiePlayer(walkIn, tournamentId);
}

/**
 * The walk-in cookie's player and — when the link came with an access slip —
 * that slip's id (finding 91: `src/lib/access-slips/walk-in-identity.ts`
 * honours a bound cookie only while its slip is usable). Null without one.
 */
export async function getPortalWalkIn(tournamentId: string): Promise<{ playerId: string; slipId: string | null } | null> {
  const cookieStore = await cookies();
  const parsed = verifyAndParse(cookieStore.get(getCookieName(tournamentId))?.value);
  if (!parsed?.playerId) return null;
  return { playerId: parsed.playerId, slipId: typeof parsed.slipId === "string" ? parsed.slipId : null };
}

export async function setPortalWalkInCookie(
  tournamentId: string,
  playerId: string,
  options: { slipId?: string } = {},
): Promise<void> {
  const cookieStore = await cookies();
  const cookieName = getCookieName(tournamentId);
  const expires = new Date(Date.now() + COOKIE_MAX_AGE * 1000);
  cookieStore.set(cookieName, signPayload({ playerId, ...(options.slipId ? { slipId: options.slipId } : {}), expires: expires.toISOString() }), {
    httpOnly: true,
    secure: cookiesSecure(),
    sameSite: "lax",
    maxAge: COOKIE_MAX_AGE,
    path: "/",
  });
}

export async function verifyAndSetWalkInCookie(
  rawToken: string
): Promise<{ playerId: string; tournamentId: string } | null> {
  const result = await verifyWalkInToken(rawToken);
  if (!result) return null;
  await setPortalWalkInCookie(result.tournamentId, result.playerId);
  return result;
}

/**
 * Phase B: read the user-scoped portal cookie. When the User has signed in
 * via NextAuth (or USER_AUTH magic-link), this returns their User.id and the
 * portal route can resolve all their Player rows for the active tournament.
 */
export async function getPortalUserId(tournamentId: string): Promise<string | null> {
  const cookieStore = await cookies();
  const parsed = verifyAndParse(cookieStore.get(getCookieName(tournamentId))?.value);
  return parsed?.userId ?? null;
}

export async function setPortalUserCookie(tournamentId: string, userId: string): Promise<void> {
  const cookieStore = await cookies();
  const cookieName = getCookieName(tournamentId);
  const expires = new Date(Date.now() + COOKIE_MAX_AGE * 1000);
  cookieStore.set(cookieName, signPayload({ userId, expires: expires.toISOString() }), {
    httpOnly: true,
    secure: cookiesSecure(),
    sameSite: "lax",
    maxAge: COOKIE_MAX_AGE,
    path: "/",
  });
}

/**
 * Set the portal cookie after magic link verification.
 */
export async function setPortalCookie(
  tournamentId: string,
  email: string
): Promise<void> {
  const cookieStore = await cookies();
  const cookieName = getCookieName(tournamentId);
  const expires = new Date(Date.now() + COOKIE_MAX_AGE * 1000);

  cookieStore.set(cookieName, signPayload({ email, expires: expires.toISOString() }), {
    httpOnly: true,
    secure: cookiesSecure(),
    sameSite: "lax",
    maxAge: COOKIE_MAX_AGE,
    path: "/",
  });
}

/**
 * Verify a magic link token and set the portal cookie.
 * Returns the email and tournamentId on success, or null on failure.
 */
export async function verifyAndSetCookie(
  rawToken: string
): Promise<{ email: string; tournamentId: string } | null> {
  const result = await verifyMagicLinkToken(rawToken);
  if (!result) return null;

  await setPortalCookie(result.tournamentId, result.email);
  return result;
}
