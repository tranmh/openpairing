/**
 * Phase 4 A (docs/plans/offline-single-binary.md, "Phase 4 threat model"):
 * the request guard with other devices allowed — the Host allow-list (DNS
 * rebinding), the peer rule (loopback-only paths, API tokens), the same-origin
 * rule for every mutating request, and the LAN session rule.
 */
import { describe, expect, it } from "vitest";
import {
  isAllowedHost,
  isLoopbackAddress,
  isLoopbackOnlyPath,
  lanSessionDecision,
  needsSameOrigin,
  normalizePeerAddress,
  offlineRequestRefusal,
  peerIsLoopback,
  withoutSessionCookies,
  type LanFacts,
  type OfflineRequestFacts,
} from "../request-guard";

const LAN: LanFacts = { on: true, port: "3000", ownHostnames: ["192.168.1.20", "[fe80::1]", "turnier-laptop", "turnier-laptop.local"] };

function facts(over: Partial<OfflineRequestFacts>): OfflineRequestFacts {
  return { method: "GET", pathname: "/", host: "192.168.1.20:3000", protocol: "http:", origin: null, secFetchSite: null, secFetchMode: null, peer: "192.168.1.33", lan: LAN, ...over };
}

describe("Host allow-list", () => {
  it.each([
    ["127.0.0.1:3000", true],
    ["localhost:4123", true],
    ["[::1]:3000", true],
    ["192.168.1.20:3000", true],
    ["turnier-laptop:3000", true],
    ["TURNIER-LAPTOP.local:3000", true],
    ["[fe80::1]:3000", true],
    ["192.168.1.20:3001", false],
    ["192.168.1.20", false],
    ["evil.example:3000", false],
    ["192.168.1.21:3000", false],
    [null, false],
  ])("%s → %s with the LAN on", (host, ok) => {
    expect(isAllowedHost(host, LAN)).toBe(ok);
  });

  it("LAN off: loopback only, the machine's own addresses refused", () => {
    expect(isAllowedHost("192.168.1.20:3000", { ...LAN, on: false })).toBe(false);
    expect(isAllowedHost("192.168.1.20:3000")).toBe(false);
    expect(isAllowedHost("127.0.0.1:3000")).toBe(true);
  });

  it("a rebinding name pointing at this machine is still refused", () => {
    expect(offlineRequestRefusal(facts({ host: "attacker-rebind.example:3000" }))?.code).toBe("FOREIGN_HOST");
  });
});

describe("peer", () => {
  it("normalizes IPv4-mapped IPv6 and recognizes loopback", () => {
    expect(normalizePeerAddress("::ffff:192.168.1.33")).toBe("192.168.1.33");
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("127.8.9.1")).toBe(true);
    expect(isLoopbackAddress("::1")).toBe(true);
    expect(isLoopbackAddress("192.168.1.33")).toBe(false);
  });

  it("a missing stamp is loopback only while the LAN is off (the listener is 127.0.0.1)", () => {
    expect(peerIsLoopback(null, false)).toBe(true);
    expect(peerIsLoopback(null, true)).toBe(false);
    expect(peerIsLoopback("unknown", true)).toBe(false);
  });

  it.each(["/api/offline/local/lan", "/api/offline/demo-data", "/sync", "/admin/users", "/api/admin/users", "/api/me/tokens", "/account/tokens", "/api/auth/email-link/verify", "/api/mcp"])(
    "%s is loopback-only",
    (p) => {
      expect(isLoopbackOnlyPath(p)).toBe(true);
      expect(offlineRequestRefusal(facts({ pathname: p }))?.code).toBe("LOOPBACK_ONLY");
      expect(offlineRequestRefusal(facts({ pathname: p, peer: "127.0.0.1", host: "127.0.0.1:3000" }))).toBeNull();
    },
  );

  it.each(["/", "/public/tournaments/x", "/public/kiosk/x", "/login", "/api/public/tournaments/x/portal", "/syncx", "/administrator"])("%s is reachable from another device", (p) => {
    expect(isLoopbackOnlyPath(p)).toBe(false);
    expect(offlineRequestRefusal(facts({ pathname: p }))).toBeNull();
  });

  it("a personal API token works only from loopback", () => {
    expect(offlineRequestRefusal(facts({ pathname: "/api/tournaments", apiToken: true }))?.code).toBe("LOOPBACK_ONLY");
    expect(offlineRequestRefusal(facts({ pathname: "/api/tournaments", apiToken: true, peer: "127.0.0.1", host: "127.0.0.1:3000" }))).toBeNull();
  });

  it("a spoofed loopback Host from another device does not open owner paths", () => {
    expect(offlineRequestRefusal(facts({ pathname: "/api/offline/local/lan", host: "127.0.0.1:3000" }))?.code).toBe("LOOPBACK_ONLY");
  });
});

describe("same-origin rule for every mutating request", () => {
  it.each(["POST", "PUT", "PATCH", "DELETE"])("%s needs it", (m) => expect(needsSameOrigin(m, "/api/anything")).toBe(true));
  it.each(["GET", "HEAD", "OPTIONS"])("%s does not", (m) => expect(needsSameOrigin(m, "/api/anything")).toBe(false));

  const post = (over: Partial<OfflineRequestFacts>) => offlineRequestRefusal(facts({ method: "POST", pathname: "/api/public/tournaments/x/results", ...over }));
  it("same origin over the LAN address passes", () => {
    expect(post({ origin: "http://192.168.1.20:3000", secFetchSite: "same-origin", secFetchMode: "cors" })).toBeNull();
  });
  it("another site on the LAN or the internet is refused", () => {
    expect(post({ origin: "http://192.168.1.99:8080", secFetchSite: "cross-site" })?.code).toBe("CROSS_ORIGIN_REQUEST");
    expect(post({ origin: "https://evil.example", secFetchSite: null })?.code).toBe("CROSS_ORIGIN_REQUEST");
    expect(post({ origin: "http://127.0.0.1:3000", secFetchSite: null })?.code).toBe("CROSS_ORIGIN_REQUEST");
    expect(post({ origin: "null" })?.code).toBe("CROSS_ORIGIN_REQUEST");
    expect(post({ origin: null, secFetchSite: "same-site" })?.code).toBe("CROSS_ORIGIN_REQUEST");
    expect(post({ origin: null, secFetchMode: "no-cors" })?.code).toBe("CROSS_ORIGIN_REQUEST");
  });
  it("browser-like without Origin: refused with a cookie; passes with no cookie or with an API token (nothing ambient)", () => {
    const local = { peer: "127.0.0.1", host: "127.0.0.1:3000" };
    expect(post({ ...local, origin: null, secFetchMode: "cors", cookie: true })?.code).toBe("CROSS_ORIGIN_REQUEST");
    expect(post({ ...local, origin: null, secFetchMode: "cors" })?.code).toBe("CROSS_ORIGIN_REQUEST");
    expect(post({ ...local, origin: null, secFetchMode: "cors", cookie: false })).toBeNull();
    expect(post({ ...local, origin: null, secFetchMode: "cors", cookie: true, apiToken: true })).toBeNull();
    // A foreign Origin is refused whatever the credentials.
    expect(post({ ...local, origin: "http://evil.example", secFetchMode: "cors", cookie: false })?.code).toBe("CROSS_ORIGIN_REQUEST");
  });

  it("a non-browser client without Origin passes the CSRF rule (CSRF needs a victim browser)", () => {
    expect(post({ origin: null })).toBeNull();
  });
  it("an https Origin against the http server is another origin", () => {
    expect(post({ origin: "https://192.168.1.20:3000" })?.code).toBe("CROSS_ORIGIN_REQUEST");
  });
});

describe("sessions of other devices", () => {
  it.each([
    [true, false, "ADMIN", "keep"],
    [true, false, null, "keep"],
    [false, false, "ARBITER", "drop"],
    [false, true, "ARBITER", "keep"],
    [false, true, "PLAYER", "keep"],
    [false, true, "ADMIN", "drop"],
    [false, true, "SUPER_ADMIN", "drop"],
  ] as const)("loopback %s, switch %s, role %s → %s", (peerLoopback, arbiterSignIn, role, expected) => {
    expect(lanSessionDecision({ peerLoopback, arbiterSignIn, role })).toBe(expected);
  });

  it("strips the session cookie (and its chunks), keeps the rest", () => {
    expect(withoutSessionCookies("a=1; authjs.session-token=x; NEXT_LOCALE=de; authjs.session-token.0=y; __Secure-authjs.session-token=z")).toBe("a=1; NEXT_LOCALE=de");
    expect(withoutSessionCookies("authjs.session-token=x")).toBeNull();
    expect(withoutSessionCookies(null)).toBeNull();
  });
});
