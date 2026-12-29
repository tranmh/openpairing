import { auth } from "@/lib/auth";
import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { defaultLocale, locales, type Locale } from "@/i18n/config";
import { isScannerProbePath } from "@/lib/scanner-paths";
import { isOfflineProfile, sessionCookieName } from "@/lib/offline/profile";
import { lanSessionDecision, offlineProxyRule, PEER_HEADER, peerIsLoopback, withoutSessionCookies } from "@/lib/offline/request-guard";
import {
  API_METHOD_HINT_HEADER,
  API_PATH_HINT_HEADER,
  decideProxyApiTokenAction,
} from "@/lib/api-token/scope";

const authProtectedPaths = [
  "/tournaments",
  "/players",
  "/rating-lists",
  "/settings",
];

// Paths a user can still hit while their token's mustChangePassword flag is
// true. Everything else gets redirected to /account/change-password.
const FORCE_CHANGE_ALLOWLIST = [
  "/account/change-password",
  "/api/account/change-password",
  "/api/auth", // sign-in/out callbacks, magic-link verify, NextAuth internals
  "/login",
  "/_next",
  "/favicon",
  // The logo: the tab icon, the home-screen icon, the app-manifest icons.
  "/icon.svg",
  "/apple-icon.png",
  "/icons",
  "/manifest.webmanifest",
];

function isProtectedPath(pathname: string) {
  return authProtectedPaths.some(
    (p) => pathname === p || pathname.startsWith(p + "/")
  );
}

function isForceChangeAllowed(pathname: string): boolean {
  return FORCE_CHANGE_ALLOWLIST.some(
    (prefix) =>
      pathname === prefix ||
      pathname.startsWith(prefix + "/") ||
      pathname.startsWith(prefix + "?"),
  );
}

function getLocale(request: NextRequest): Locale {
  const cookie = request.cookies.get("NEXT_LOCALE")?.value;
  if (cookie && locales.includes(cookie as Locale)) {
    return cookie as Locale;
  }
  return defaultLocale;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Vulnerability-scanner probes (/index.php, /wp-login.php, /.env, …) can
  // never match a real route — 404 them before they reach the App Router,
  // where a probe POST would be misread as a Server Action invocation and
  // surface as a fake 5xx in onRequestError.
  if (isScannerProbePath(pathname)) {
    return new NextResponse(null, { status: 404 });
  }

  // Offline profile (finding 71, Phase 4): only this machine's hosts (DNS
  // rebinding), only same-origin mutations, the owner's surfaces only for a
  // loopback peer (the socket's address, stamped by the offline start-up).
  // Hosted profile (finding 72): an offline-only page answers a real 404.
  // Pure, dependency-free module (src/lib/offline/request-guard.ts); the LAN
  // facts are read only in the profile.
  const offline = isOfflineProfile();
  const lan = offline ? (await import("@/lib/offline/lan")).lanFacts() : undefined;
  const peer = request.headers.get(PEER_HEADER);
  const offlineRule = offlineProxyRule(offline, {
    method: request.method,
    pathname,
    peer,
    lan,
    apiToken: /^bearer\s+opk_/i.test(request.headers.get("authorization") ?? ""),
    cookie: request.headers.has("cookie"),
    host: request.headers.get("host"),
    protocol: request.nextUrl.protocol,
    origin: request.headers.get("origin"),
    secFetchSite: request.headers.get("sec-fetch-site"),
    secFetchMode: request.headers.get("sec-fetch-mode"),
  });
  if (offlineRule?.status === 404) {
    // The not-found page in the visitor's language, like every other page.
    const notFoundHeaders = new Headers(request.headers);
    notFoundHeaders.set("X-NEXT-INTL-LOCALE", getLocale(request));
    return NextResponse.rewrite(new URL(offlineRule.rewriteTo, request.url), { request: { headers: notFoundHeaders } });
  }
  if (offlineRule) return NextResponse.json({ error: "Forbidden", code: offlineRule.code, reason: offlineRule.reason }, { status: offlineRule.status });

  // Offline profile, a peer on the network (Phase 4 threat model, point 1):
  // its session counts only while the owner allows arbiter sign-in from other
  // devices, and never an admin-tier session. Otherwise every handler below
  // sees an anonymous request (the cookie is removed, not the request refused:
  // public pages, kiosk and the portal stay open).
  let sessionCookieHeader: string | null | undefined;
  if (offline && !peerIsLoopback(peer, lan?.on === true)) {
    const cookieHeader = request.headers.get("cookie");
    const stripped = withoutSessionCookies(cookieHeader);
    if (stripped !== cookieHeader) {
      const arbiterSignIn = (await import("@/lib/offline/lan")).lanSettingsNow().arbiterSignIn;
      const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
      const token = arbiterSignIn && secret ? await getToken({ req: request, secret, cookieName: sessionCookieName() }) : null;
      const role = typeof token?.role === "string" ? token.role : null;
      if (lanSessionDecision({ peerLoopback: false, arbiterSignIn, role }) === "drop") sessionCookieHeader = stripped;
    }
  }
  const sessionDropped = sessionCookieHeader !== undefined;

  // Personal API tokens (Bearer opk_…) must never reach cookie-only routes
  // (NextAuth, change-password, impersonation, token minting). DB-free and
  // crypto-free: only an opk_-shaped Bearer is refused here; other Bearer
  // values pass through. Token validity/scope are checked later by
  // resolveApiSession() in the route's require* guard. See
  // src/lib/api-token/scope.ts.
  const tokenAction = decideProxyApiTokenAction(
    request.method,
    pathname,
    request.headers.get("authorization"),
  );
  if (tokenAction.action === "reject") {
    return NextResponse.json({ error: tokenAction.error }, { status: tokenAction.status });
  }

  // Force-change-password redirect runs before everything else so a flagged
  // user can't bypass via the auth check or pass the locale header through
  // to a mutation endpoint. API routes are intentionally in scope (matcher
  // below); the allowlist exempts the change-password endpoint itself plus
  // sign-in/out and statics.
  if (!sessionDropped && !isForceChangeAllowed(pathname)) {
    // NextAuth v5 reads either AUTH_SECRET or NEXTAUTH_SECRET — match it
    // so the must-change-password redirect doesn't silently bypass when
    // the env uses the new variable name.
    const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
    if (secret) {
      const token = await getToken({
        req: request,
        secret,
        // `__Secure-` in hosted production; plain in dev / tests and the
        // offline profile (cookiesSecure, src/lib/offline/profile.ts).
        cookieName: sessionCookieName(),
      });
      if (token?.mustChangePassword === true) {
        const url = request.nextUrl.clone();
        url.pathname = "/account/change-password";
        url.search = "";
        return NextResponse.redirect(url);
      }
    }
  }

  if (isProtectedPath(pathname)) {
    const session = sessionDropped ? null : await auth();
    if (!session) {
      const loginUrl = new URL("/login", request.url);
      // Return the user to what they asked for after signing in (the login
      // page re-validates it via safeRedirectPath).
      loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
      return NextResponse.redirect(loginUrl);
    }
  }

  // Set locale request header so next-intl can read it in server components
  const locale = getLocale(request);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("X-NEXT-INTL-LOCALE", locale);
  if (sessionDropped) {
    if (sessionCookieHeader) requestHeaders.set("cookie", sessionCookieHeader);
    else requestHeaders.delete("cookie");
  }
  // Method/path hints for resolveApiSession() (route handlers can't see the
  // original method/pathname through next/headers). Client-supplied copies
  // are stripped first so a caller can't disguise a DELETE as a GET.
  requestHeaders.delete(API_METHOD_HINT_HEADER);
  requestHeaders.delete(API_PATH_HINT_HEADER);
  requestHeaders.set(API_METHOD_HINT_HEADER, request.method);
  requestHeaders.set(API_PATH_HINT_HEADER, pathname);
  // Offline profile: a feature it switches off is answered by its explained
  // refusal (src/lib/offline/unavailable-routes.ts). Not loaded otherwise.
  if (isOfflineProfile()) {
    const refusal = (await import("@/lib/offline/unavailable-routes")).offlineRefusalPath(request.method, pathname);
    if (refusal) return NextResponse.rewrite(new URL(refusal, request.url), { request: { headers: requestHeaders } });
    // Phase 5 C: no write while the disk is almost full (a full disk during a WAL segment stops PGlite for good).
    const disk = await import("@/lib/offline/disk-guard");
    const { offlineDataLayout } = await import("@/lib/offline/paths");
    if (disk.refuseForDisk(request.method, pathname, disk.freeBytes(offlineDataLayout().root), disk.minFreeBytes())) {
      return NextResponse.rewrite(new URL(disk.DISK_FULL_PATH, request.url), { request: { headers: requestHeaders } });
    }
  }
  return NextResponse.next({
    request: { headers: requestHeaders },
  });
}

export const config = {
  // Runs on every path except Next internals and static assets — API routes
  // are deliberately in scope so a flagged user can't mutate via /api/* while
  // the change-password redirect is bypassed. The handler's allowlists do
  // the finer filtering.
  //
  // /api/internal/ is excluded: those routes are server-to-server, Bearer-
  // secret-authed (no session, so no force-change-password concern), and
  // whenever the proxy runs, Next buffers the request body in memory capped
  // at proxyClientMaxBodySize (default 10 MB) and SILENTLY truncates the
  // rest — which corrupted the >10 MB FIDE zip uploads to
  // /api/internal/fide-import (2026-08-04 prod incident).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/internal/).*)"],
};
