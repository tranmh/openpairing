/**
 * Finding 88 (docs/plans/offline-single-binary.md): the LAN route ratchet.
 *
 * 1. Every `route.ts` / `route.tsx` and `page.tsx` under `src/app` is
 *    classified in `LAN_ROUTE_RULES` (default deny: an unclassified route
 *    fails), and no rule is stale. API routes and their methods come from the
 *    MCP catalogue (`API_CATALOG` + `EXCLUDED_ROUTES`, pinned to the files by
 *    its completeness test — the enumeration of the checkout-lock table); the
 *    rest (pages, `route.tsx`, routes outside `/api`) from the directory tree
 *    (names only, no source read).
 * 2. The table and the request guard agree: `loopback-only` ⇔ the guard's
 *    loopback-only paths; every guard prefix names a real route.
 * 3. A sweep through the real `proxy()` of the offline profile with "other
 *    devices" on, from a LAN peer: every loopback-only route refused (GET and
 *    POST) whatever the session; every other route passed on to its handler —
 *    an admin-tier session cookie removed, an ARBITER's kept only while the
 *    owner allows arbiter sign-in; `/api/internal/**` never reaches the proxy.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const tokenRole = vi.hoisted(() => ({ value: null as string | null }));
// A session for whoever still carries one past the session drop (the proxy asks only then).
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => ({ user: { id: "u" } })) }));
vi.mock("next-auth/jwt", () => ({
  // The session cookie's value names its role in this test ("ADMIN", "ARBITER").
  getToken: vi.fn(async ({ req, cookieName }: { req: { cookies: { get(n: string): { value: string } | undefined } }; cookieName: string }) => {
    const v = req.cookies.get(cookieName)?.value;
    tokenRole.value = v ?? null;
    return v ? { role: v } : null;
  }),
}));

import { NextRequest } from "next/server";
import { config as proxyConfig, proxy } from "@/proxy";
import { isLoopbackOnlyPath, LOOPBACK_ONLY_PATH_PREFIXES, PEER_HEADER } from "../request-guard";
import { LAN_ROUTE_RULES, lanRouteRule, matchesLanPattern, sampleLanPath } from "../lan-routes";
import { writeLanSettings } from "../lan-settings";
import { allAppRoutes } from "./helpers/lan-route-list";

const routes = allAppRoutes();

describe("LAN_ROUTE_RULES: every route is classified (default deny)", () => {
  it("the enumeration covers the app (pages, API routes, image routes)", () => {
    expect(routes.length).toBeGreaterThan(300);
    for (const p of ["/", "/tournaments/{id}", "/public/kiosk/{slugOrId}", "/api/og/player/{slugOrId}", "/api/mcp", "/api/internal/fide-import", "/download/file/{name}", "/account/tokens", "/api/me/tokens"]) {
      expect(routes.some((r) => r.path === p), p).toBe(true);
    }
  });

  it("no route without a rule", () => {
    expect(routes.filter((r) => !lanRouteRule(r.path)).map((r) => r.path), "classify these in src/lib/offline/lan-routes.ts").toEqual([]);
  });

  it("no stale rule, and every rule says why", () => {
    expect(LAN_ROUTE_RULES.filter((rule) => !routes.some((r) => matchesLanPattern(rule.pattern, r.path))).map((r) => r.pattern)).toEqual([]);
    for (const r of LAN_ROUTE_RULES) expect(r.class.why.length, r.pattern).toBeGreaterThan(10);
  });

  it("the pattern matcher", () => {
    expect(matchesLanPattern("/api/offline/**", "/api/offline")).toBe(true);
    expect(matchesLanPattern("/api/offline/**", "/api/offline/local/lan")).toBe(true);
    expect(matchesLanPattern("/api/offline/**", "/api/offlinex")).toBe(false);
    expect(matchesLanPattern("/", "/")).toBe(true);
    expect(matchesLanPattern("/", "/x")).toBe(false);
    expect(matchesLanPattern("/a/*/c", "/a/{id}/c")).toBe(true);
    expect(sampleLanPath("/api/auth/{...nextauth}")).toBe("/api/auth/x1/x2");
    expect(sampleLanPath("/tournaments/{id}/players/{playerId}")).toBe("/tournaments/x1/players/x1");
  });
});

describe("the table and the request guard agree", () => {
  it("loopback-only in the table ⇔ refused by the guard's path rule", () => {
    const mismatch = routes
      .map((r) => ({ path: r.path, table: lanRouteRule(r.path)?.class.kind === "loopback-only", guard: isLoopbackOnlyPath(sampleLanPath(r.path)) }))
      .filter((x) => x.table !== x.guard);
    expect(mismatch).toEqual([]);
  });

  it("every loopback-only prefix of the guard names a real route", () => {
    const stale = LOOPBACK_ONLY_PATH_PREFIXES.filter((p) => !routes.some((r) => isLoopbackOnlyPath(sampleLanPath(r.path)) && (p.endsWith("/") ? sampleLanPath(r.path).startsWith(p) : sampleLanPath(r.path) === p || sampleLanPath(r.path).startsWith(`${p}/`))));
    expect(stale).toEqual([]);
  });

  it("`secret` routes are exactly the ones the proxy matcher skips", () => {
    const matcher = new RegExp(`^${proxyConfig.matcher[0]}$`);
    for (const r of routes) {
      const skipped = !matcher.test(sampleLanPath(r.path));
      expect(skipped, r.path).toBe(lanRouteRule(r.path)?.class.kind === "secret");
    }
  });
});

describe("sweep through the real proxy(): offline profile, other devices on, a LAN peer", () => {
  const saved = { ...process.env };
  let dataDir = "";
  const HOST = "127.0.0.1:3000";
  const LAN_PEER = "192.168.1.50";

  beforeAll(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "op-lan-routes-"));
    Object.assign(process.env, { OPENPAIRING_PROFILE: "offline", OPENPAIRING_LAN: "1", PORT: "3000", OPENPAIRING_DATA_DIR: dataDir, AUTH_SECRET: "test-secret" });
  });
  afterAll(() => {
    for (const k of ["OPENPAIRING_PROFILE", "OPENPAIRING_LAN", "PORT", "OPENPAIRING_DATA_DIR", "AUTH_SECRET"]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  function req(method: string, p: string, session: string | null) {
    const headers: Record<string, string> = { host: HOST, [PEER_HEADER]: LAN_PEER, origin: `http://${HOST}`, "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors" };
    if (session) headers.cookie = `authjs.session-token=${session}; NEXT_LOCALE=en`;
    return new NextRequest(new URL(p, `http://${HOST}`), { method, headers });
  }

  /** The Cookie header the handler would see: the proxy's request override; a redirect to the sign-in = no session. */
  function cookieSeen(res: Response, sent: string | null): string | null {
    const location = res.headers.get("location");
    if (location && new URL(location).pathname === "/login") return null;
    if (res.headers.has("x-middleware-request-cookie")) return res.headers.get("x-middleware-request-cookie");
    return sent ? `authjs.session-token=${sent}; NEXT_LOCALE=en` : null;
  }

  for (const arbiterSignIn of [false, true]) {
    it(`arbiter sign-in ${arbiterSignIn ? "on" : "off"}: owner routes refused, the rest reach their handlers with the right session`, async () => {
      writeLanSettings(dataDir, { allowOtherDevices: true, arbiterSignIn });
      const refusedWrongly: string[] = [];
      const leaked: string[] = [];
      for (const r of routes) {
        const cls = lanRouteRule(r.path)!.class;
        if (cls.kind === "secret") continue; // never reaches the proxy (matcher test above)
        const sample = sampleLanPath(r.path);
        for (const method of new Set([...r.methods, "GET", "POST"])) {
          for (const session of [null, "ADMIN", "SUPER_ADMIN", "ARBITER"]) {
            const res = await proxy(req(method, sample, session));
            const code = res.status === 403 ? ((await res.clone().json()) as { code?: string }).code : undefined;
            if (cls.kind === "loopback-only") {
              if (code !== "LOOPBACK_ONLY") leaked.push(`${method} ${r.path} (${session}) → ${res.status}`);
              continue;
            }
            if (res.status === 403) refusedWrongly.push(`${method} ${r.path} (${session}) → ${code}`);
            const seen = cookieSeen(res, session) ?? "";
            const keeps = seen.includes("authjs.session-token=");
            const shouldKeep = session === "ARBITER" && arbiterSignIn;
            if (session && keeps !== shouldKeep) leaked.push(`${method} ${r.path} (${session}): session ${keeps ? "kept" : "dropped"}`);
          }
        }
      }
      expect(leaked).toEqual([]);
      expect(refusedWrongly).toEqual([]);
    }, 120_000);
  }

  it("the same requests from loopback: owner routes pass (no peer refusal)", async () => {
    writeLanSettings(dataDir, { allowOtherDevices: true, arbiterSignIn: false });
    for (const r of routes.filter((x) => lanRouteRule(x.path)?.class.kind === "loopback-only")) {
      const res = await proxy(new NextRequest(new URL(sampleLanPath(r.path), `http://${HOST}`), { method: "GET", headers: { host: HOST, [PEER_HEADER]: "127.0.0.1" } }));
      expect(res.status, r.path).not.toBe(403);
    }
  });
});
