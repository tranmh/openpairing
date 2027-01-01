import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/api-error";
import { verifyUserAuthToken } from "@/lib/magic-link";
import { mintAndSetSessionCookie } from "@/lib/session-cookie";
import { getServerBaseUrl } from "@/lib/url/server-base-url";
import { offlineOwnerRedirectBase } from "@/lib/offline/base-url";
import { safeRedirectPath } from "@/lib/url/post-login";
import { route } from "@/lib/api/route";

/**
 * Phase C: passwordless sign-in — verify a USER_AUTH magic link, mint a
 * NextAuth-compatible JWT, set the session cookie, and redirect to /me.
 *
 * The JWT is encoded with `next-auth/jwt`'s `encode()` so it's
 * indistinguishable from a Credentials-provider sign-in (same secret + salt).
 * Sessions remain JWT — no database adapter required.
 */
export const GET = route(
  "GET /api/auth/email-link/verify",
  { ns: "common" },
  async (request) => {
    const ta = await getTranslations("auth");

    const url = new URL(request.url);
    const token = url.searchParams.get("token");
    // Same-origin paths only — an open redirect here would let an attacker
    // chain their own magic link into an offsite bounce (session fixation).
    const next = safeRedirectPath(url.searchParams.get("next")) ?? "/me";

    if (!token) {
      return NextResponse.json({ error: ta("missingToken") }, { status: 400 });
    }

    const verified = await verifyUserAuthToken(token);
    if (!verified) {
      return NextResponse.json({ error: ta("invalidOrExpiredToken") }, { status: 401 });
    }

    const user = await db.user.findUnique({
      where: { email: verified.email },
      select: { id: true, email: true, name: true, role: true, mustChangePassword: true },
    });
    if (!user) {
      // Token was valid but the User has been deleted — treat as expired.
      await db.magicLinkToken.delete({ where: { id: verified.tokenId } });
      return NextResponse.json({ error: ta("accountNoLongerExists") }, { status: 401 });
    }

    // Single-use: consume the token before issuing the session cookie.
    await db.magicLinkToken.delete({ where: { id: verified.tokenId } });

    try {
      await mintAndSetSessionCookie({
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        mustChangePassword: user.mustChangePassword,
      });
    } catch (err) {
      return errorResponse(500, ta("serverNotConfigured"), {
        route: "GET /api/auth/email-link/verify",
        error: err,
      });
    }

    // Redirect using the canonical base URL: hardcoded to prod in production
    // (getServerBaseUrl), NEXTAUTH_URL override in dev.
    // Offline profile: the owner's one-time link is loopback-only, so is its
    // landing page (never the LAN address: docs/plans/offline-single-binary.md, Phase 4).
    return NextResponse.redirect(new URL(next, offlineOwnerRedirectBase() ?? getServerBaseUrl()));
  },
);
