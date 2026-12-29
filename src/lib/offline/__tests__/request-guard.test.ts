/**
 * Findings 71 (a) and 72 (docs/plans/offline-single-binary.md): the offline
 * binary answers only loopback hosts (DNS rebinding) and only same-origin
 * mutations of its own routes; the hosted profile answers its offline-only
 * page with a real 404. The pure rule, and the same cases through the real
 * exported `proxy()`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => null) }));
vi.mock("next-auth/jwt", () => ({ getToken: vi.fn(async () => null) }));

import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import {
  OFFLINE_ONLY_NOT_FOUND_PATH,
  isLoopbackHost,
  needsSameOrigin,
  offlineProxyRule,
  offlineRequestRefusal,
  type OfflineRequestFacts,
} from "../request-guard";

const HOST = "127.0.0.1:43123";
const base = (patch: Partial<OfflineRequestFacts> = {}): OfflineRequestFacts => ({
  method: "POST",
  pathname: "/api/offline/local/sync",
  host: HOST,
  protocol: "http:",
  origin: `http://${HOST}`,
  secFetchSite: "same-origin",
  secFetchMode: "cors",
  ...patch,
});

describe("offlineRequestRefusal (pure)", () => {
  it("loopback names only", () => {
    for (const h of ["127.0.0.1:3000", "localhost:3000", "LOCALHOST:1", "[::1]:3000", "127.0.0.1"]) expect(isLoopbackHost(h), h).toBe(true);
    for (const h of [null, "", "evil.example:3000", "127.0.0.1.evil.example:3000", "localhost.evil.example", "10.0.2.2:3000", "0.0.0.0:3000", "[::2]:3000"]) {
      expect(isLoopbackHost(h), String(h)).toBe(false);
    }
  });

  it("a foreign Host is refused on every path and method (DNS rebinding)", () => {
    for (const method of ["GET", "POST"]) {
      for (const pathname of ["/", "/login", "/api/offline/local/connection", "/api/health", "/sync"]) {
        expect(offlineRequestRefusal(base({ method, pathname, host: "evil.example:43123" }))?.code).toBe("FOREIGN_HOST");
      }
    }
  });

  it("the same-origin rule covers every mutating request (Phase 4; finding 71 began with the binary's own routes)", () => {
    expect(needsSameOrigin("POST", "/api/offline/local/sync")).toBe(true);
    expect(needsSameOrigin("PUT", "/api/offline/local/connection")).toBe(true);
    expect(needsSameOrigin("DELETE", "/api/offline/local/rating-lists")).toBe(true);
    expect(needsSameOrigin("POST", "/api/offline/demo-data")).toBe(true);
    expect(needsSameOrigin("DELETE", "/api/offline/demo-data")).toBe(true);
    expect(needsSameOrigin("GET", "/api/offline/local/sync")).toBe(false);
    expect(needsSameOrigin("HEAD", "/api/offline/demo-data")).toBe(false);
    expect(needsSameOrigin("POST", "/api/tournaments")).toBe(true);
  });

  it("same origin passes; a non-browser client without Origin / Sec-Fetch-* passes", () => {
    expect(offlineRequestRefusal(base())).toBeNull();
    expect(offlineRequestRefusal(base({ host: "localhost:43123", origin: "http://localhost:43123" }))).toBeNull();
    expect(offlineRequestRefusal(base({ origin: null, secFetchSite: null, secFetchMode: null }))).toBeNull();
  });

  it.each([
    ["another origin on loopback (same site, other port)", { origin: "http://127.0.0.1:8080", secFetchSite: "same-site" }],
    ["another origin, Sec-Fetch-Site omitted", { origin: "http://127.0.0.1:8080", secFetchSite: null }],
    ["localhost vs 127.0.0.1", { origin: "http://localhost:43123", secFetchSite: null }],
    ["https vs http", { origin: `https://${HOST}`, secFetchSite: null }],
    ["a foreign site", { origin: "https://evil.example", secFetchSite: "cross-site" }],
    ["Origin: null (sandboxed frame, file:, data:)", { origin: "null", secFetchSite: null }],
    ["Origin: null with cross-site", { origin: "null", secFetchSite: "cross-site" }],
    ["a browser request without Origin", { origin: null, secFetchSite: "cross-site" }],
    ["a browser request without Origin, only Sec-Fetch-Mode", { origin: null, secFetchSite: null, secFetchMode: "no-cors" }],
    ["same Origin but Sec-Fetch-Site cross-site", { secFetchSite: "cross-site" }],
    ["Sec-Fetch-Site none on a mutation", { secFetchSite: "none" }],
  ] as const)("refused 403: %s", (_label, patch) => {
    const r = offlineRequestRefusal(base(patch as Partial<OfflineRequestFacts>));
    expect(r?.status).toBe(403);
    expect(r?.code).toBe("CROSS_ORIGIN_REQUEST");
  });

  it("hosted profile: /sync (and below) → 404 rewrite; nothing else is touched, no Host / Origin rule", () => {
    expect(offlineProxyRule(false, base({ method: "GET", pathname: "/sync" }))).toEqual({ status: 404, code: "OFFLINE_ONLY_PAGE", rewriteTo: OFFLINE_ONLY_NOT_FOUND_PATH });
    expect(offlineProxyRule(false, base({ method: "GET", pathname: "/sync/x" }))?.status).toBe(404);
    expect(offlineProxyRule(false, base({ method: "GET", pathname: "/synced" }))).toBeNull();
    expect(offlineProxyRule(false, base({ method: "GET", pathname: "/download" }))).toBeNull();
    expect(offlineProxyRule(false, base({ host: "openpairing.org", origin: "https://evil.example" }))).toBeNull();
    expect(offlineProxyRule(true, base({ method: "GET", pathname: "/sync" }))).toBeNull();
    expect(offlineProxyRule(false, base({ method: "GET", pathname: "/admin/offline/arbiters" }))).toBeNull();
  });

  it("offline profile: /admin/offline (and below) → 404 rewrite (hosted-only pages); the request refusals first", () => {
    expect(offlineProxyRule(true, base({ method: "GET", pathname: "/admin/offline/arbiters" }))).toEqual({ status: 404, code: "HOSTED_ONLY_PAGE", rewriteTo: OFFLINE_ONLY_NOT_FOUND_PATH });
    expect(offlineProxyRule(true, base({ method: "GET", pathname: "/admin/offline/arbiters/u1" }))?.status).toBe(404);
    expect(offlineProxyRule(true, base({ method: "GET", pathname: "/admin/offline" }))?.status).toBe(404);
    expect(offlineProxyRule(true, base({ method: "GET", pathname: "/admin/offlinex" }))).toBeNull();
    expect(offlineProxyRule(true, base({ method: "GET", pathname: "/admin/system" }))).toBeNull();
    expect(offlineProxyRule(true, base({ method: "GET", pathname: "/admin/offline/arbiters", host: "evil.example" }))?.status).toBe(403);
  });
});

describe("through the real proxy()", () => {
  const saved = process.env.OPENPAIRING_PROFILE;
  afterEach(() => {
    if (saved === undefined) delete process.env.OPENPAIRING_PROFILE;
    else process.env.OPENPAIRING_PROFILE = saved;
  });

  const req = (method: string, path: string, headers: Record<string, string>) =>
    new NextRequest(new URL(path, `http://${headers.host ?? HOST}`), { method, headers });

  describe("offline profile", () => {
    beforeEach(() => {
      process.env.OPENPAIRING_PROFILE = "offline";
    });

    it("a rebinding Host is refused before anything else", async () => {
      const res = await proxy(req("GET", "/api/offline/local/sync", { host: "attacker.example:43123" }));
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe("FOREIGN_HOST");
    });

    it("a cross-origin PUT of the connection is refused; same-origin and non-browser pass on", async () => {
      const cross = await proxy(req("PUT", "/api/offline/local/connection", { host: HOST, origin: "http://127.0.0.1:9999", "sec-fetch-site": "same-site", "sec-fetch-mode": "cors" }));
      expect(cross.status).toBe(403);
      expect((await cross.json()).code).toBe("CROSS_ORIGIN_REQUEST");
      const nullOrigin = await proxy(req("POST", "/api/offline/demo-data", { host: HOST, origin: "null" }));
      expect(nullOrigin.status).toBe(403);
      const same = await proxy(req("PUT", "/api/offline/local/connection", { host: HOST, origin: `http://${HOST}`, "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors" }));
      expect(same.status).toBe(200);
      expect(same.headers.get("x-middleware-next")).toBe("1");
      const driver = await proxy(req("POST", "/api/offline/local/sync", { host: HOST }));
      expect(driver.headers.get("x-middleware-next")).toBe("1");
    });
  });

  describe("hosted profile", () => {
    beforeEach(() => {
      delete process.env.OPENPAIRING_PROFILE;
    });

    it("/sync is rewritten to a path no route matches (a real 404); the Host is not checked", async () => {
      const res = await proxy(req("GET", "/sync", { host: "openpairing.org" }));
      expect(new URL(res.headers.get("x-middleware-rewrite") ?? "").pathname).toBe(OFFLINE_ONLY_NOT_FOUND_PATH);
      // … in the visitor's language (the locale header the rest of the proxy sets).
      const withLocale = await proxy(req("GET", "/sync", { host: "openpairing.org", cookie: "NEXT_LOCALE=en" }));
      expect(withLocale.headers.get("x-middleware-request-x-next-intl-locale")).toBe("en");
      const other = await proxy(req("GET", "/download", { host: "openpairing.org" }));
      expect(other.headers.get("x-middleware-rewrite")).toBeNull();
      const post = await proxy(req("POST", "/api/offline/local/sync", { host: "openpairing.org", origin: "https://evil.example" }));
      expect(post.status).toBe(200);
    });
  });
});
