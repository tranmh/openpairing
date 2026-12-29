/**
 * The slip session (docs/plans/offline-single-binary.md, Phase 4 D): after a
 * slip sign-in the browser holds `__portal_slip_<tournamentId>` — HMAC-signed
 * `{ slip row id, player id, expiry }`, httpOnly, SameSite=Lax, 12 hours at
 * most (`policy.ts`). Its own cookie beside the e-mail portal cookie
 * (`portal-auth.ts`), so neither replaces the other and nothing the e-mail
 * session may do (claims, registrations, withdrawal, identity data) is
 * reachable with it. Every read re-checks the slip row: a re-issue or a
 * revoke ends the session on the next request.
 *
 * Reads are fail-safe: outside a request (no cookie store), without a secret,
 * or on any malformed value the answer is "no slip session".
 */
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { cookiesSecure } from "@/lib/cookie-policy";
import { slipSecret } from "./code";
import { slipSessionExpiry } from "./policy";
import { findSlipById, type SlipMatch } from "./store";

export const SLIP_COOKIE_PREFIX = "__portal_slip_";

export function slipCookieName(tournamentId: string): string {
  return `${SLIP_COOKIE_PREFIX}${tournamentId}`;
}

interface SlipCookie {
  s: string;
  p: string;
  t: string;
  x: number;
}

function mac(json: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(`slip-session:${json}`).digest("base64url");
}

export function signSlipCookie(payload: SlipCookie, secret: string): string {
  const json = JSON.stringify(payload);
  return `${Buffer.from(json).toString("base64url")}.${mac(json, secret)}`;
}

/** The payload of a signed value, or null (bad form, bad signature — constant-time compare —, expired, other tournament). */
export function parseSlipCookie(value: string | undefined, tournamentId: string, secret: string, now: number): SlipCookie | null {
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  let json: string;
  try {
    json = Buffer.from(value.slice(0, dot), "base64url").toString("utf-8");
  } catch {
    return null;
  }
  const a = Buffer.from(value.slice(dot + 1));
  const b = Buffer.from(mac(json, secret));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let parsed: SlipCookie;
  try {
    parsed = JSON.parse(json) as SlipCookie;
  } catch {
    return null;
  }
  if (typeof parsed?.s !== "string" || typeof parsed.p !== "string" || parsed.t !== tournamentId || typeof parsed.x !== "number") return null;
  if (parsed.x <= now) return null;
  return parsed;
}

/** Starts a slip session for `slip` (a route handler: cookies can be set there). */
export async function setSlipSession(tournamentId: string, slip: SlipMatch, now = new Date()): Promise<Date> {
  const expires = slipSessionExpiry(slip.expiresAt, now);
  const store = await cookies();
  store.set(slipCookieName(tournamentId), signSlipCookie({ s: slip.slipId, p: slip.playerId, t: tournamentId, x: expires.getTime() }, slipSecret()), {
    httpOnly: true,
    secure: cookiesSecure(),
    sameSite: "lax",
    path: "/",
    expires,
  });
  return expires;
}

export async function clearSlipSession(tournamentId: string): Promise<void> {
  const store = await cookies();
  store.delete(slipCookieName(tournamentId));
}

/** The slip session cookie of this request (signature and expiry checked; the row NOT yet), or null. */
export async function readSlipSession(tournamentId: string): Promise<{ slipId: string; playerId: string; expiresAt: number } | null> {
  let value: string | undefined;
  let secret: string;
  try {
    value = (await cookies()).get(slipCookieName(tournamentId))?.value;
    if (!value) return null;
    secret = slipSecret();
  } catch {
    return null;
  }
  const parsed = parseSlipCookie(value, tournamentId, secret, Date.now());
  return parsed ? { slipId: parsed.s, playerId: parsed.p, expiresAt: parsed.x } : null;
}

/** The player a read slip session still speaks for: its row re-read (re-issue / revoke / expiry end it), or null. */
export async function slipSessionPlayer(session: { slipId: string; playerId: string; expiresAt: number } | null, tournamentId: string, now = new Date()): Promise<string | null> {
  if (!session || session.expiresAt <= now.getTime()) return null;
  const slip = await findSlipById(session.slipId, tournamentId, now);
  return slip && slip.playerId === session.playerId ? slip.playerId : null;
}

/** The player of this request's slip session in `tournamentId`, or null. */
export async function getSlipPlayerId(tournamentId: string): Promise<string | null> {
  return slipSessionPlayer(await readSlipSession(tournamentId), tournamentId);
}
