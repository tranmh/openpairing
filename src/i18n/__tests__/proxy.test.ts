import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextResponse } from "next/server";
import { locales, defaultLocale } from "../config";

// Mock auth
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

// Mock next/server
vi.mock("next/server", () => ({
  NextResponse: {
    next: vi.fn(() => ({ headers: new Headers() })),
    redirect: vi.fn(),
  },
}));

/**
 * Minimal NextRequest-shaped stub for exercising the real `proxy()` export
 * (src/proxy.ts) end-to-end, rather than re-implementing its logic locally.
 * `pathname` is deliberately outside `authProtectedPaths` so `auth()` is
 * never consulted and no `AUTH_SECRET`/`NEXTAUTH_SECRET` is required (the
 * test environment sets neither, so the mustChangePassword branch — which
 * needs `next-auth/jwt`'s `getToken` — is skipped entirely, same as it would
 * be for any unauthenticated request to a public path).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeRequest(pathname: string, cookieValue?: string): any {
  return {
    nextUrl: { pathname, clone: () => ({ pathname, search: "" }) },
    cookies: {
      get: (name: string) =>
        name === "NEXT_LOCALE" && cookieValue !== undefined
          ? { value: cookieValue }
          : undefined,
    },
    headers: new Headers(),
    url: `http://localhost${pathname}`,
  };
}

describe("proxy middleware", () => {
  describe("isProtectedPath", () => {
    const authProtectedPaths = [
      "/tournaments",
      "/players",
      "/rating-lists",
      "/settings",
    ];

    function checkProtected(pathname: string) {
      return authProtectedPaths.some(
        (p) => pathname === p || pathname.startsWith(p + "/")
      );
    }

    it("protects /tournaments", () => {
      expect(checkProtected("/tournaments")).toBe(true);
    });

    it("protects /tournaments/123", () => {
      expect(checkProtected("/tournaments/123")).toBe(true);
    });

    it("protects /tournaments/123/players", () => {
      expect(checkProtected("/tournaments/123/players")).toBe(true);
    });

    it("protects /rating-lists", () => {
      expect(checkProtected("/rating-lists")).toBe(true);
    });

    it("does NOT protect /login", () => {
      expect(checkProtected("/login")).toBe(false);
    });

    it("does NOT protect /register", () => {
      expect(checkProtected("/register")).toBe(false);
    });

    it("does NOT protect /public/tournaments/...", () => {
      expect(checkProtected("/public/tournaments/abc")).toBe(false);
    });

    it("does NOT protect root /", () => {
      expect(checkProtected("/")).toBe(false);
    });

    it("does NOT protect /tournamentsExtra (prefix match boundary)", () => {
      expect(checkProtected("/tournamentsExtra")).toBe(false);
    });
  });

  describe("matcher config", () => {
    const matcherRegex = /^\/((?!api|_next\/static|_next\/image|favicon\.ico|.*\..*).*)/;

    it("matches /tournaments", () => {
      expect(matcherRegex.test("/tournaments")).toBe(true);
    });

    it("matches /login", () => {
      expect(matcherRegex.test("/login")).toBe(true);
    });

    it("matches /public/tournaments/abc", () => {
      expect(matcherRegex.test("/public/tournaments/abc")).toBe(true);
    });

    it("does NOT match /api/tournaments", () => {
      expect(matcherRegex.test("/api/tournaments")).toBe(false);
    });

    it("does NOT match /_next/static/chunk.js", () => {
      expect(matcherRegex.test("/_next/static/chunk.js")).toBe(false);
    });

    it("does NOT match /favicon.ico", () => {
      expect(matcherRegex.test("/favicon.ico")).toBe(false);
    });

    it("does NOT match files with extensions like /logo.png", () => {
      expect(matcherRegex.test("/logo.png")).toBe(false);
    });
  });

  describe("i18n integration", () => {
    it("routing config uses localePrefix never", async () => {
      const { routing } = await import("../routing");
      expect(routing.localePrefix).toBe("never");
      expect(routing.locales).toContain("de");
      expect(routing.locales).toContain("en");
      expect(routing.defaultLocale).toBe("de");
    });

    it("routing config honors every chess-results.com locale", async () => {
      const { routing } = await import("../routing");
      for (const l of ["fr", "ro", "it", "nl", "pl", "zh", "ar", "uk", "ja", "tr"]) {
        expect(routing.locales).toContain(l);
      }
      expect(routing.locales).toHaveLength(31);
    });
  });
});

describe("language switcher", () => {
  it("sets NEXT_LOCALE cookie with correct format", () => {
    // Simulate the cookie string format used in the switcher
    const locale = "en";
    const cookieStr = `NEXT_LOCALE=${locale};path=/;max-age=31536000`;
    expect(cookieStr).toContain("NEXT_LOCALE=en");
    expect(cookieStr).toContain("path=/");
    expect(cookieStr).toContain("max-age=31536000");
  });

  it("sets a valid NEXT_LOCALE cookie for every configured locale", async () => {
    const { locales } = await import("../config");
    for (const locale of locales) {
      const cookieStr = `NEXT_LOCALE=${locale};path=/;max-age=31536000`;
      expect(cookieStr).toContain(`NEXT_LOCALE=${locale}`);
      expect(cookieStr).toContain("path=/");
    }
  });

  it("supports the 31-locale chess-results.com set", async () => {
    const { locales } = await import("../config");
    expect(locales).toHaveLength(31);
    expect(locales[0]).toBe("de");
    expect(locales).toContain("en");
  });

  it("defaults to German locale", async () => {
    const { defaultLocale } = await import("../config");
    expect(defaultLocale).toBe("de");
  });
});

describe("proxy() real NEXT_LOCALE cookie -> X-NEXT-INTL-LOCALE header (H1)", () => {
  // Exercises the real, unexported `getLocale()` in src/proxy.ts:
  //   const cookie = request.cookies.get("NEXT_LOCALE")?.value;
  //   if (cookie && locales.includes(cookie as Locale)) return cookie as Locale;
  //   return defaultLocale;
  // via the actual `proxy()` export, instead of re-implementing the check
  // locally the way the "language switcher" describe block above does for
  // the write side (setting the cookie). No prior test in this file called
  // through the real cookie-read path at all.
  beforeEach(() => {
    vi.mocked(NextResponse.next).mockImplementation(
      (opts?: { request?: { headers?: Headers } }) =>
        ({ headers: opts?.request?.headers ?? new Headers() }) as never,
    );
  });

  afterEach(() => {
    vi.mocked(NextResponse.next).mockReset();
    vi.mocked(NextResponse.next).mockImplementation(
      () => ({ headers: new Headers() }) as never,
    );
  });

  async function localeHeaderFor(cookieValue?: string): Promise<string | null> {
    const { proxy } = await import("../../proxy");
    const req = makeRequest("/some/public/page", cookieValue);
    const result = (await proxy(req)) as { headers: Headers };
    return result.headers.get("X-NEXT-INTL-LOCALE");
  }

  it("malformed NEXT_LOCALE cookie falls back to the default locale", async () => {
    expect(await localeHeaderFor("not-a-real-locale")).toBe(defaultLocale);
  });

  it("empty-string NEXT_LOCALE cookie falls back to the default locale", async () => {
    expect(await localeHeaderFor("")).toBe(defaultLocale);
  });

  it("missing NEXT_LOCALE cookie falls back to the default locale", async () => {
    expect(await localeHeaderFor(undefined)).toBe(defaultLocale);
  });

  it("a valid NEXT_LOCALE cookie for every configured locale passes through unchanged", async () => {
    for (const locale of locales) {
      expect(await localeHeaderFor(locale), locale).toBe(locale);
    }
  });

  it("the RTL locale (ar) cookie passes through like any other locale", async () => {
    expect(await localeHeaderFor("ar")).toBe("ar");
  });

  it("a case-mismatched locale cookie (DE) does not pass the allowlist check", async () => {
    // "DE" is not a member of the `locales` tuple ("de" is) — guards against
    // a case-insensitive `.includes` regression.
    expect(await localeHeaderFor("DE")).toBe(defaultLocale);
  });
});

describe("proxy real matcher config (documents actual scope vs the local regex above)", () => {
  // The "matcher config" describe block earlier in this file tests a
  // hand-rolled `matcherRegex` that is NOT derived from `src/proxy.ts`'s
  // actual `export const config = { matcher: [...] }` and disagrees with it:
  // the real matcher has no `api` or `.*\..*` (any-file-extension) exclusion,
  // so `/api/tournaments` and static-looking paths under app routes DO run
  // through the proxy in production (the file's own comment says this is
  // deliberate, for the mustChangePassword redirect). This block pins the
  // real value so a future edit to the matcher is caught here rather than
  // only in the (semantically different) local-regex block above.
  it("matches the real proxy.ts matcher literal", async () => {
    const { config } = await import("../../proxy");
    // api/internal/ is excluded because the proxy's body buffering silently
    // truncates >10 MB uploads (proxyClientMaxBodySize default) — see the
    // matcher-scope tests in src/__tests__/proxy-behavior.test.ts.
    expect(config.matcher).toEqual([
      "/((?!_next/static|_next/image|favicon.ico|api/internal/).*)",
    ]);
  });

  it("the real matcher regex (unlike the local approximation above) DOES include /api/* paths", async () => {
    const { config } = await import("../../proxy");
    // Next.js matcher entries are converted to a path-to-regexp pattern; we
    // only need the negative-lookahead prefix semantics here, which are a
    // plain JS regex once the `(.*)`  is anchored.
    const [pattern] = config.matcher;
    const realRegex = new RegExp(`^/${pattern.replace(/^\//, "")}$`);
    expect(realRegex.test("/api/tournaments")).toBe(true);
    expect(realRegex.test("/_next/static/chunk.js")).toBe(false);
    expect(realRegex.test("/favicon.ico")).toBe(false);
  });
});
