import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PERSONAL_PAGE_PREFIXES,
  PERSONAL_TOURNAMENT_PAGES,
  PRIVATE_PAGE_PREFIXES,
  bypassesWorker,
  isNetworkOnlyRequest,
  isPrivatePagePath,
} from "../network-only";
import { orderedRuntimeCaching, PUBLIC_TOURNAMENT_PAGE } from "../runtime-caching";

const req = (pathname: string, sameOrigin = true) => ({
  sameOrigin,
  url: { pathname },
});

describe("isNetworkOnlyRequest", () => {
  it.each([
    "/api/tournaments/abc/rounds/3",
    "/api/tournaments/abc/rounds/3/readiness",
    "/api/auth/session",
    "/api/public/tournaments/abc/snapshot/pairings",
    "/api/public/tournaments/abc/pairings.json",
    "/api",
    "/tournaments",
    "/tournaments/abc",
    "/tournaments/abc/pairings",
    "/events/e1",
    "/me",
    "/me/tournaments",
    "/account",
    "/account/change-password",
    "/admin/users",
    "/rating-lists/dsb",
    "/actions",
  ])("routes %s to the network only", (pathname) => {
    expect(isNetworkOnlyRequest(req(pathname))).toBe(true);
  });

  it.each([
    "/",
    "/public/tournaments/abc",
    "/public/tournaments/abc/pairings",
    "/public/kiosk/abc",
    "/public/events/e1",
    "/offline",
    "/help",
    "/archive",
    "/_next/static/chunks/main.js",
    "/icons/icon-192.png",
    "/manifest.webmanifest",
    "/apis",
    "/media",
    "/tournamentsx",
    "/serwist/sw.js",
  ])("leaves %s to the other rules", (pathname) => {
    expect(isNetworkOnlyRequest(req(pathname))).toBe(false);
  });

  it("leaves cross-origin requests to the other rules", () => {
    expect(isNetworkOnlyRequest(req("/api/x", false))).toBe(false);
    expect(isNetworkOnlyRequest(req("/tournaments", false))).toBe(false);
  });
});

describe("isNetworkOnlyRequest: personal pages outside the login", () => {
  // Cookie- or token-gated pages: kept out of Cache Storage, where they would
  // outlive the session on a shared device (club PC, kiosk tablet).
  it.each([
    "/public/tournaments/abc/portal",
    "/public/tournaments/abc/portal/access",
    "/public/tournaments/abc/manage",
    "/public/tournaments/abc/register",
    "/public/tournaments/abc/play/g1",
    "/public/email-preferences",
    "/public/profile/claim",
    "/public/profile/claim/confirm",
    "/login",
    "/register",
    "/forgot-password",
    "/reset-password",
  ])("routes %s to the network only", (pathname) => {
    expect(isNetworkOnlyRequest(req(pathname))).toBe(true);
  });

  it.each([
    "/public/tournaments/abc",
    "/public/tournaments/abc/pairings",
    "/public/tournaments/abc/players",
    "/public/tournaments/abc/players/p1",
    "/public/tournaments/abc/crosstable",
    "/public/tournaments/abc/bracket",
    "/public/tournaments/abc/games",
    "/public/tournaments/abc/photos",
    "/public/tournaments/abc/activity",
    "/public/tournaments/portal",
    "/public/tournaments/abc/registered",
    "/public/kiosk/abc",
    "/public/profile",
    "/",
    "/help",
    "/offline",
    "/registerx",
  ])("leaves the public page %s to the other rules", (pathname) => {
    expect(isNetworkOnlyRequest(req(pathname))).toBe(false);
  });
});

describe("personal page lists", () => {
  it("name routes that exist under src/app", () => {
    for (const prefix of PERSONAL_PAGE_PREFIXES) {
      expect(existsSync(join(process.cwd(), "src/app", prefix, "page.tsx")), prefix).toBe(true);
    }
    // `play` has no page of its own: its page is the game, `play/[gameId]`.
    const pageFile: Record<string, string> = { play: "play/[gameId]/page.tsx" };
    for (const page of PERSONAL_TOURNAMENT_PAGES) {
      const file = join(process.cwd(), "src/app/public/tournaments/[slugOrId]", pageFile[page] ?? join(page, "page.tsx"));
      expect(existsSync(file), page).toBe(true);
    }
  });
});

describe("PRIVATE_PAGE_PREFIXES", () => {
  it("covers every top-level route of src/app/(dashboard)", () => {
    const dir = join(process.cwd(), "src/app/(dashboard)");
    const routes = readdirSync(dir).filter(
      (name) =>
        statSync(join(dir, name)).isDirectory() &&
        !name.startsWith("_") &&
        !name.startsWith("(") &&
        !name.startsWith("[") &&
        name !== "__tests__",
    );
    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) {
      expect(isPrivatePagePath(`/${route}`), `/${route}`).toBe(true);
    }
  });

  it("holds no public path", () => {
    for (const prefix of PRIVATE_PAGE_PREFIXES) {
      expect(prefix.startsWith("/public")).toBe(false);
    }
  });
});

describe("runtime caching order", () => {
  const defaults = [{ matcher: /x/, handler: "default" }];
  const rules = orderedRuntimeCaching({ networkOnly: "network-only", tournamentPages: "pages", defaults });
  /** The handler serwist would use: the first rule that accepts the request. */
  const handlerFor = (pathname: string) =>
    rules.find((rule) =>
      typeof rule.matcher === "function" ? rule.matcher(req(pathname)) : rule.matcher.test(pathname),
    )?.handler;

  it("NetworkOnly, then the public pages, then the defaults", () => {
    expect(rules.map((r) => r.handler)).toEqual(["network-only", "pages", "default"]);
  });

  it("an API URL under a public tournament never reaches the page cache", () => {
    const api = "/api/public/tournaments/stadt/standings";
    expect(PUBLIC_TOURNAMENT_PAGE.test(api)).toBe(true);
    expect(handlerFor(api)).toBe("network-only");
  });

  it("a public tournament page is cached for offline viewing; its portal is not", () => {
    expect(handlerFor("/public/tournaments/stadt/pairings")).toBe("pages");
    expect(handlerFor("/public/tournaments/stadt/portal")).toBe("network-only");
  });
});

describe("bypassesWorker", () => {
  const origin = "https://openpairing.example";

  it.each([
    "https://analytics.openpairing.example/script.js",
    "https://cdn.example/logo.png",
    "http://openpairing.example/x",
    "https://openpairing.example:8443/x",
    "not a url",
  ])("leaves %s to the browser", (url) => {
    expect(bypassesWorker(url, origin)).toBe(true);
  });

  it.each([
    "https://openpairing.example/",
    "https://openpairing.example/public/tournaments/abc",
    "https://openpairing.example/api/tournaments/abc",
    "https://openpairing.example/_next/static/chunks/a.js",
  ])("handles %s in the worker", (url) => {
    expect(bypassesWorker(url, origin)).toBe(false);
  });
});
