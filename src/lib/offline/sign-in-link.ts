/**
 * The local owner's one-time sign-in link (docs/plans/offline-single-binary.md,
 * Phase 1 "Auth").
 *
 * Why a link and not "loopback is signed in automatically": the decision would
 * have to come from the TCP peer address, and Next.js does not hand a
 * trustworthy one to the proxy or to route handlers — the only peer address
 * it exposes is `x-forwarded-for`, which it fills from the socket only when
 * the client did not send one (`??=` in next/dist/server/base-server.js), so
 * any client can claim 127.0.0.1. The `Host` header is client-chosen as well
 * (DNS rebinding). So nobody is signed in by address; instead every start
 * prints a fresh link that signs the owner in once.
 *
 * The link reuses the existing passwordless path: a `USER_AUTH` magic-link
 * token (`createUserAuthToken`, 15 minutes, single use, stored hashed) redeemed
 * by `GET /api/auth/email-link/verify`. A new start first deletes the owner's
 * earlier sign-in tokens, so only the newest link works (and the creation's
 * three-per-hour limit never locks the owner out after restarts).
 *
 * A link asked for while the server runs (a second start of the binary, the
 * launcher's "press Enter": `sign-in-requests.ts`, finding 25) keeps the
 * tokens of the last `keepRecentMs`: two second starts at the same moment
 * each get a working link, older unused links stop working, and the
 * per-hour count sees at most the last minute's tokens.
 */
import { db } from "@/lib/db";
import { createUserAuthToken } from "@/lib/magic-link";
import { normalizeEmail } from "@/lib/email/address";
import { lanOn, loopbackBaseUrl } from "./lan";
import { offlineBaseUrl } from "./profile";

/** Where the owner lands after signing in. */
export const OWNER_LANDING_PATH = "/tournaments";

/** The verify URL of a raw `USER_AUTH` token. */
export function ownerSignInUrl(baseUrl: string, rawToken: string, next: string = OWNER_LANDING_PATH): string {
  const url = new URL("/api/auth/email-link/verify", baseUrl);
  url.searchParams.set("token", rawToken);
  url.searchParams.set("next", next);
  return url.toString();
}

/**
 * A fresh one-time sign-in link for the local owner (the system-admin row the
 * bootstrap created), or null when there is no owner or the token could not
 * be created.
 */
export async function issueOwnerSignInLink({ keepRecentMs = 0 }: { keepRecentMs?: number } = {}): Promise<{ email: string; url: string } | null> {
  const owner = await db.user.findFirst({
    where: { isSystemAdmin: true },
    orderBy: { createdAt: "asc" },
    select: { email: true },
  });
  if (!owner) return null;
  await db.magicLinkToken.deleteMany({
    where: {
      email: normalizeEmail(owner.email),
      scope: "USER_AUTH",
      ...(keepRecentMs > 0 ? { createdAt: { lt: new Date(Date.now() - keepRecentMs) } } : {}),
    },
  });
  const created = await createUserAuthToken(owner.email);
  if (!("token" in created)) return null;
  return { email: owner.email, url: ownerSignInUrl(signInBaseUrl(), created.token) };
}

/**
 * The owner's link names this machine's loopback address, never the LAN
 * address (Phase 4 threat model, point 2): without the LAN the profile's
 * base URL as before (the launcher's `NEXTAUTH_URL`, else localhost on
 * `PORT`); with it `http://127.0.0.1:<port>`.
 */
function signInBaseUrl(): string {
  return lanOn() ? loopbackBaseUrl() : (offlineBaseUrl() ?? loopbackBaseUrl());
}
