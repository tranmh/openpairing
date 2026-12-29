import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Carry-over from Batch 29 / Batch 32 brief: `src/proxy.ts`'s NON-i18n
 * behavior (force-change-password redirect, auth-protected redirect,
 * scanner-probe 404) was previously only checked via source-text-scan
 * (`proxy-no-middleware.test.ts` greps for substrings like "mustChangePassword")
 * — never by actually calling the real, exported `proxy()` with a mocked
 * `getToken`/`auth()`. `src/i18n/__tests__/proxy.test.ts` exercises the real
 * `proxy()` too, but only for the NEXT_LOCALE cookie -> header path; its own
 * comment notes the mustChangePassword branch is deliberately skipped there
 * because no AUTH_SECRET is set. This file closes that gap.
 */

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));

import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { auth } from "@/lib/auth";
import { proxy, config as proxyConfig } from "@/proxy";

const mockedGetToken = vi.mocked(getToken);
const mockedAuth = vi.mocked(auth);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeRequest(pathname: string): any {
  // `nextUrl` is a real URL instance (not a plain {pathname} stub) because
  // the mustChangePassword branch calls `request.nextUrl.clone()` and feeds
  // the mutated result straight into the REAL `NextResponse.redirect(url)` —
  // which validates its argument as an absolute URL. A plain object stub
  // (as used by the i18n-focused proxy.test.ts, which never exercises this
  // branch) would fail that validation.
  const nextUrl = new URL(pathname, "http://localhost") as unknown as {
    pathname: string;
    search: string;
    href: string;
    clone: () => typeof nextUrl;
  };
  nextUrl.clone = () => makeRequest(nextUrl.pathname + nextUrl.search).nextUrl;
  return {
    nextUrl,
    cookies: { get: () => undefined },
    headers: new Headers(),
    url: nextUrl.href,
  } as unknown as NextRequest;
}

describe("proxy() — scanner-probe short-circuit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("answers a PHP-probe path with a bare 404, never consulting getToken or auth", async () => {
    const res = await proxy(makeRequest("/index.php"));
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("");
    expect(mockedGetToken).not.toHaveBeenCalled();
    expect(mockedAuth).not.toHaveBeenCalled();
  });

  it("answers a WordPress-probe segment (/wp-login.php) with a bare 404", async () => {
    const res = await proxy(makeRequest("/wp-login.php"));
    expect(res.status).toBe(404);
  });

  it("answers a hidden-dotfile probe (/.env) with a bare 404", async () => {
    const res = await proxy(makeRequest("/.env"));
    expect(res.status).toBe(404);
  });

  it("does NOT 404 a real, non-probe path", async () => {
    mockedAuth.mockResolvedValue(null as never);
    const res = await proxy(makeRequest("/public/tournaments/abc"));
    expect(res.status).not.toBe(404);
  });
});

describe("proxy() — force-change-password redirect", () => {
  const originalSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.AUTH_SECRET = "test-secret";
    mockedAuth.mockResolvedValue(null as never);
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = originalSecret;
  });

  it("redirects to /account/change-password when the token's mustChangePassword is true", async () => {
    mockedGetToken.mockResolvedValue({ mustChangePassword: true } as never);
    const res = await proxy(makeRequest("/tournaments"));
    expect(NextResponse.redirect).toBeDefined();
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(res.headers.get("location")).toContain("/account/change-password");
    // The redirect target's query string is stripped (url.search = "").
    expect(res.headers.get("location")).not.toContain("?");
  });

  it("does NOT redirect when mustChangePassword is false", async () => {
    // Non-auth-protected path so the (separately-tested) auth redirect can't
    // also fire and produce a false-positive 3xx for the wrong reason.
    mockedGetToken.mockResolvedValue({ mustChangePassword: false } as never);
    const res = await proxy(makeRequest("/public/tournaments/abc"));
    expect(res.status).not.toBeGreaterThanOrEqual(300);
  });

  it("does NOT redirect to change-password when there is no token at all (unauthenticated)", async () => {
    mockedGetToken.mockResolvedValue(null);
    mockedAuth.mockResolvedValue(null as never);
    // An unauthenticated request to a protected path still gets redirected —
    // but to /login (the auth-redirect below), not /account/change-password.
    const res = await proxy(makeRequest("/tournaments"));
    expect(res.headers.get("location")).not.toContain("/account/change-password");
  });

  it("skips the mustChangePassword check entirely for an allowlisted path even when the token says true", async () => {
    mockedGetToken.mockResolvedValue({ mustChangePassword: true } as never);
    const res = await proxy(makeRequest("/account/change-password"));
    expect(mockedGetToken).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBeNull();
  });

  it("skips the mustChangePassword check for /login (allowlisted)", async () => {
    mockedGetToken.mockResolvedValue({ mustChangePassword: true } as never);
    const res = await proxy(makeRequest("/login"));
    expect(mockedGetToken).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBeNull();
  });

  it.each(["/icon.svg", "/apple-icon.png", "/icons/icon-192.png"])(
    "skips the mustChangePassword check for the logo file %s (allowlisted)",
    async (path) => {
      mockedGetToken.mockResolvedValue({ mustChangePassword: true } as never);
      const res = await proxy(makeRequest(path));
      expect(mockedGetToken).not.toHaveBeenCalled();
      expect(res.headers.get("location")).toBeNull();
    },
  );

  it("does not call getToken at all when neither AUTH_SECRET nor NEXTAUTH_SECRET is set", async () => {
    delete process.env.AUTH_SECRET;
    delete process.env.NEXTAUTH_SECRET;
    await proxy(makeRequest("/tournaments"));
    expect(mockedGetToken).not.toHaveBeenCalled();
  });

  it("falls back to NEXTAUTH_SECRET when AUTH_SECRET is unset", async () => {
    delete process.env.AUTH_SECRET;
    process.env.NEXTAUTH_SECRET = "legacy-secret";
    mockedGetToken.mockResolvedValue({ mustChangePassword: false } as never);
    await proxy(makeRequest("/tournaments"));
    expect(mockedGetToken).toHaveBeenCalledWith(
      expect.objectContaining({ secret: "legacy-secret" }),
    );
    delete process.env.NEXTAUTH_SECRET;
  });
});

describe("proxy() — auth-protected path redirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.AUTH_SECRET;
    delete process.env.NEXTAUTH_SECRET;
  });

  it("redirects an unauthenticated request to /login for a protected path", async () => {
    mockedAuth.mockResolvedValue(null as never);
    const res = await proxy(makeRequest("/tournaments"));
    expect(res.headers.get("location")).toContain("/login");
  });

  it("redirects an unauthenticated request for a nested protected path (/players/123)", async () => {
    mockedAuth.mockResolvedValue(null as never);
    const res = await proxy(makeRequest("/players/123"));
    expect(res.headers.get("location")).toContain("/login");
  });

  it("carries the requested path as ?next= so login can return there", async () => {
    mockedAuth.mockResolvedValue(null as never);
    const res = await proxy(makeRequest("/tournaments/new?type=SWISS"));
    const location = new URL(res.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/tournaments/new?type=SWISS");
  });

  it("does NOT redirect an authenticated request to a protected path", async () => {
    mockedAuth.mockResolvedValue({ user: { id: "u1" } } as never);
    const res = await proxy(makeRequest("/tournaments"));
    expect(res.headers.get("location")).toBeNull();
  });

  it("does NOT consult auth() at all for a non-protected path", async () => {
    const res = await proxy(makeRequest("/public/tournaments/abc"));
    expect(mockedAuth).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBeNull();
  });

  it("a prefix-lookalike path (/tournamentsExtra) is NOT treated as protected", async () => {
    const res = await proxy(makeRequest("/tournamentsExtra"));
    expect(mockedAuth).not.toHaveBeenCalled();
    expect(res.headers.get("location")).toBeNull();
  });
});

describe("proxy config — matcher scope", () => {
  // Whenever the proxy runs for a request, Next 16 buffers the body in
  // memory capped at proxyClientMaxBodySize (default 10 MB) and SILENTLY
  // truncates the rest. /api/internal/ takes multi-MB zip uploads
  // (fide-import) and is Bearer-authed with no session, so it must stay out
  // of the matcher (2026-08-04 prod incident: 14 MB FIDE zips arrived as
  // clean-EOF 10 MB prefixes).
  const anchored = () => new RegExp(`^${proxyConfig.matcher[0]}$`);

  it("excludes /api/internal/ paths", () => {
    expect(anchored().test("/api/internal/fide-import")).toBe(false);
    expect(anchored().test("/api/internal/backup-status")).toBe(false);
  });

  it("still covers ordinary API and page paths", () => {
    expect(anchored().test("/api/rating-lists")).toBe(true);
    expect(anchored().test("/api/tournaments/abc/players")).toBe(true);
    expect(anchored().test("/tournaments")).toBe(true);
    expect(anchored().test("/login")).toBe(true);
    // A lookalike prefix outside /api/internal/ stays in scope.
    expect(anchored().test("/api/internals")).toBe(true);
  });

  it("still excludes Next statics", () => {
    expect(anchored().test("/_next/static/chunks/main.js")).toBe(false);
    expect(anchored().test("/favicon.ico")).toBe(false);
  });
});

describe("proxy() — personal API tokens (Bearer)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function apiRequest(method: string, pathname: string, headers: Record<string, string> = {}): any {
    const req = makeRequest(pathname);
    req.method = method;
    req.headers = new Headers(headers);
    return req;
  }

  const OPK = `Bearer opk_${"a".repeat(64)}`;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.AUTH_SECRET;
    delete process.env.NEXTAUTH_SECRET;
  });

  it("403s a Bearer request to a cookie-only route before anything else runs", async () => {
    const res = await proxy(
      apiRequest("POST", "/api/account/change-password", { authorization: OPK }),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "apiTokenCookieOnly" });
    expect(mockedGetToken).not.toHaveBeenCalled();
  });

  it("403s Bearer on /api/auth/** and on token minting / impersonation", async () => {
    for (const [m, p] of [
      ["GET", "/api/auth/session"],
      ["POST", "/api/me/tokens"],
      ["POST", "/api/admin/users/u1/impersonate"],
    ]) {
      const res = await proxy(apiRequest(m, p, { authorization: OPK }));
      expect(res.status).toBe(403);
    }
  });

  it("passes a non-API-token Bearer through to cookie-only routes (NextAuth decides)", async () => {
    for (const header of ["Bearer some-oauth-jwt", "Bearer opk_x"]) {
      const res = await proxy(apiRequest("GET", "/api/auth/session", { authorization: header }));
      expect(res.status).toBe(200);
    }
  });

  it("lets the same cookie-only route through without a Bearer header", async () => {
    const res = await proxy(apiRequest("POST", "/api/account/change-password"));
    expect(res.status).toBe(200);
  });

  it("stamps method/path hints and overwrites client-supplied copies", async () => {
    const res = await proxy(
      apiRequest("DELETE", "/api/tournaments/t1", {
        authorization: OPK,
        "x-openpairing-method": "GET",
        "x-openpairing-path": "/api/health",
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-request-x-openpairing-method")).toBe("DELETE");
    expect(res.headers.get("x-middleware-request-x-openpairing-path")).toBe("/api/tournaments/t1");
  });
});
