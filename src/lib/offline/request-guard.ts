/**
 * Who may talk to the offline binary's server (docs/plans/offline-single-
 * binary.md, finding 71). Pure, no imports: the proxy calls it inside its
 * offline branch (`src/proxy.ts`, lazy import), so it runs before any route.
 *
 * The binary listens on 127.0.0.1 only, and its session cookie is
 * `SameSite=Lax`. That is not enough on loopback:
 *
 * - **DNS rebinding.** A web page at `http://evil.example:<port>` whose name
 *   resolves to 127.0.0.1 reaches this server with `Host: evil.example:<port>`.
 *   Its requests carry no session cookie (the cookie belongs to 127.0.0.1),
 *   but they could read every unauthenticated answer and the sign-in pages.
 *   So a request whose `Host` is not a loopback name is refused, whatever the
 *   path.
 * - **Cross-site requests from another local origin.** `SameSite` compares
 *   sites, not origins, and ignores the port: a page served by any other
 *   program at `http://127.0.0.1:8080` is "same-site" and gets the Lax cookie
 *   on its POST / PUT / DELETE. The binary's own routes that act on its
 *   connection to openpairing.org and its data (`/api/offline/local/*`,
 *   `/api/offline/demo-data`) therefore require a same-ORIGIN request for
 *   every method but GET / HEAD / OPTIONS: an `Origin` equal to this server's
 *   own (`Origin: null` refused), a `Sec-Fetch-Site` of `same-origin` when
 *   sent, and a browser request (one sending `Sec-Fetch-*`) without `Origin`
 *   refused. A request with neither (not a browser: the launcher, curl, the
 *   e2e API drivers) passes — a page cannot strip those headers.
 *
 * Phase 4 (LAN, threat model in the plan doc): with "allow other devices" on,
 * the binary listens on every interface; then
 *
 * - the `Host` may also be one of this machine's own current addresses, its
 *   host name or `<host name>.local`, on the server's port;
 * - the same-origin rule covers EVERY mutating request (any path), not only
 *   the binary's own routes;
 * - the owner's surfaces answer only a loopback PEER — the TCP socket's
 *   address, stamped by `peer-stamp.ts` before Next sees the request (client
 *   copies of the stamp and of every forwarded header are deleted there):
 *   `/api/offline/**`, `/sync`, `/admin/**`, `/api/admin/**`, the API-token
 *   routes, the owner's one-time sign-in link, and any request carrying a
 *   personal API token.
 */

/** Hostnames a request to the binary may name (it listens on loopback only). */
export const LOOPBACK_HOSTNAMES = ["127.0.0.1", "localhost", "[::1]", "::1"] as const;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface OfflineRequestFacts {
  method: string;
  pathname: string;
  /** The peer stamp (`PEER_HEADER`), null when absent. */
  peer?: string | null;
  /** LAN state; absent = LAN off. */
  lan?: LanFacts;
  /** The request carries `Authorization: Bearer opk_…` (a personal API token). */
  apiToken?: boolean;
  /**
   * The request carries a `Cookie` header (ambient credentials a forged
   * request could ride on); absent = assumed yes.
   */
  cookie?: boolean;
  /** The `Host` header. */
  host: string | null;
  /** The request URL's protocol (`http:` on loopback). */
  protocol: string;
  origin: string | null;
  secFetchSite: string | null;
  secFetchMode: string | null;
}

export type OfflineRequestRefusal = { status: 403; code: "FOREIGN_HOST" | "CROSS_ORIGIN_REQUEST" | "LOOPBACK_ONLY"; reason: string };

/** The hostname of a `Host` header value (`[::1]:3000` → `[::1]`, `127.0.0.1:3000` → `127.0.0.1`). */
export function hostnameOf(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith("[")) {
    const end = h.indexOf("]");
    return end === -1 ? h : h.slice(0, end + 1);
  }
  const colon = h.lastIndexOf(":");
  return colon === -1 ? h : h.slice(0, colon);
}

export function isLoopbackHost(host: string | null): boolean {
  if (!host) return false;
  return (LOOPBACK_HOSTNAMES as readonly string[]).includes(hostnameOf(host));
}

/**
 * Whether a request must be same-origin. Phase 4: every mutating request of
 * the offline profile (the LAN serves browsers of other people; a page on any
 * site must not drive a result submit, a check-in or a sign-in). Finding 71
 * began it for `/api/offline/local/*` and `/api/offline/demo-data` only.
 */
export function needsSameOrigin(method: string, _pathname: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

/**
 * The owner's surfaces: answered only to a loopback peer (Phase 4). A page
 * prefix matches the path and everything below it.
 */
export const LOOPBACK_ONLY_PATH_PREFIXES = [
  "/api/offline/",
  "/sync",
  "/admin",
  "/api/admin/",
  // Personal API tokens: minting and the token page (finding 88: the rule named
  // `/api/account/tokens`, a path no route has — the routes are `/api/me/tokens`).
  "/api/me/tokens",
  "/account/tokens",
  "/api/auth/email-link/",
  "/api/mcp",
  // Team leagues (docs/plans/team-leagues.md, Phase 2): the club directory and
  // the season rollover are administered online; the laptop's owner only, never
  // from the venue network (their tables are not part of the offline payload).
  "/api/league/",
  "/league",
] as const;

export function isLoopbackOnlyPath(pathname: string): boolean {
  return LOOPBACK_ONLY_PATH_PREFIXES.some((p) =>
    p.endsWith("/") ? pathname.startsWith(p) || pathname === p.slice(0, -1) : pathname === p || pathname.startsWith(`${p}/`),
  );
}

/** The header the peer stamp sets from the TCP socket (`peer-stamp.ts`); client copies are deleted first. */
export const PEER_HEADER = "x-openpairing-peer";

/** `::ffff:192.168.1.5` → `192.168.1.5`; brackets and zone ids removed; lower case. */
export function normalizePeerAddress(address: string | null | undefined): string | null {
  if (!address) return null;
  let a = address.trim().toLowerCase();
  if (a.startsWith("[") && a.endsWith("]")) a = a.slice(1, -1);
  const zone = a.indexOf("%");
  if (zone !== -1) a = a.slice(0, zone);
  if (a.startsWith("::ffff:") && /^\d{1,3}(\.\d{1,3}){3}$/.test(a.slice(7))) a = a.slice(7);
  return a || null;
}

/** 127.0.0.0/8 and ::1. */
export function isLoopbackAddress(address: string | null | undefined): boolean {
  const a = normalizePeerAddress(address);
  if (!a) return false;
  if (a === "::1" || a === "0:0:0:0:0:0:0:1") return true;
  return /^127(\.\d{1,3}){3}$/.test(a);
}

/**
 * Whether the peer is loopback. The stamp is set by the offline start-up for
 * every request; a missing stamp (a unit test calling `proxy()` directly)
 * counts as loopback only while the server listens on loopback (LAN off) —
 * with the LAN on it counts as a foreign peer (fail closed).
 */
export function peerIsLoopback(peer: string | null, lanOn: boolean): boolean {
  if (peer === null || peer === "") return !lanOn;
  return isLoopbackAddress(peer);
}

/** The LAN side of a request's facts (absent = LAN off, the Phase 3b rules). */
export interface LanFacts {
  /** "Allow other devices on this network" is in effect for this server process. */
  on: boolean;
  /** The server's port (`PORT`): a LAN `Host` must name it. */
  port: string | null;
  /** Hostnames this machine answers to besides loopback: its current addresses, host name, `<host name>.local` (lower case, IPv6 in brackets). */
  ownHostnames: readonly string[];
}

/** Whether a `Host` header names this machine: loopback (any port), or — LAN on — an own name on the server's port. */
export function isAllowedHost(host: string | null, lan?: LanFacts): boolean {
  if (isLoopbackHost(host)) return true;
  if (!host || !lan?.on) return false;
  const name = hostnameOf(host);
  const h = host.trim().toLowerCase();
  const port = h.startsWith("[") ? h.slice(h.indexOf("]") + 1).replace(/^:/, "") : h.includes(":") ? h.slice(h.lastIndexOf(":") + 1) : "";
  if (lan.port && (port || "80") !== lan.port) return false;
  return lan.ownHostnames.includes(name);
}

/** Null = the request may go on; else the 403 to answer. */
export function offlineRequestRefusal(f: OfflineRequestFacts): OfflineRequestRefusal | null {
  if (!isAllowedHost(f.host, f.lan)) {
    return { status: 403, code: "FOREIGN_HOST", reason: "this server answers only requests addressed to this machine" };
  }
  if (!peerIsLoopback(f.peer ?? null, f.lan?.on === true)) {
    if (isLoopbackOnlyPath(f.pathname)) return { status: 403, code: "LOOPBACK_ONLY", reason: "only on the computer that runs OpenPairing" };
    if (f.apiToken) return { status: 403, code: "LOOPBACK_ONLY", reason: "personal API tokens work only on the computer that runs OpenPairing" };
  }
  if (!needsSameOrigin(f.method, f.pathname)) return null;
  const site = f.secFetchSite?.toLowerCase() ?? null;
  if (site !== null && site !== "same-origin") {
    return { status: 403, code: "CROSS_ORIGIN_REQUEST", reason: `Sec-Fetch-Site: ${site}` };
  }
  const browserLike = site !== null || f.secFetchMode !== null;
  if (f.origin === null) {
    // Every current browser sends Origin with a non-GET request, so a forged one is caught above / below.
    // A browser-like request without it is refused only when it could ride on something: a cookie, not
    // a personal API token (never ambient) — so Node's fetch (Sec-Fetch-Mode: cors) with a token, or with
    // no credentials at all (a sign-in form, the MCP handshake), passes like any non-browser client.
    const ambient = f.cookie !== false && !f.apiToken;
    return browserLike && ambient ? { status: 403, code: "CROSS_ORIGIN_REQUEST", reason: "a browser request without Origin" } : null;
  }
  let origin: URL;
  try {
    origin = new URL(f.origin);
  } catch {
    return { status: 403, code: "CROSS_ORIGIN_REQUEST", reason: "Origin is not a URL (or null)" };
  }
  const own = `${f.protocol}//${(f.host ?? "").trim().toLowerCase()}`;
  if (`${origin.protocol}//${origin.host}` !== own) {
    return { status: 403, code: "CROSS_ORIGIN_REQUEST", reason: "Origin is not this server" };
  }
  return null;
}

/**
 * Pages that exist only in the offline profile (finding 72). In the hosted
 * profile the proxy rewrites them to {@link OFFLINE_ONLY_NOT_FOUND_PATH},
 * which matches no route: Next answers its not-found page with a real 404
 * status, decided before the dashboard layout starts streaming (a
 * `notFound()` inside the page answers 200 once the layout has streamed).
 * `/download` is a hosted page and not in the list.
 */
export const OFFLINE_ONLY_PAGES = ["/sync"] as const;

/** A path no route matches (the hosted 404 of an offline-only page). */
export const OFFLINE_ONLY_NOT_FOUND_PATH = "/_offline-only-page";

export function isOfflineOnlyPage(pathname: string): boolean {
  return OFFLINE_ONLY_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Pages that exist only in the hosted profile (docs/plans/offline-arbiter-
 * activity.md: the SUPER_ADMIN views of the offline app's activity log). In
 * the offline profile the proxy rewrites them like the offline-only pages
 * above, for the same reason: a real 404 before the dashboard layout streams.
 */
export const HOSTED_ONLY_PAGES = ["/admin/offline"] as const;

export function isHostedOnlyPage(pathname: string): boolean {
  return HOSTED_ONLY_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export type OfflineProxyRule = OfflineRequestRefusal | { status: 404; code: "OFFLINE_ONLY_PAGE" | "HOSTED_ONLY_PAGE"; rewriteTo: string };

/**
 * The proxy's one decision for this module, in both profiles: hosted → the
 * 404 of an offline-only page; offline → `offlineRequestRefusal`, then the
 * 404 of a hosted-only page. Null = go on as before.
 */
export function offlineProxyRule(offline: boolean, f: OfflineRequestFacts): OfflineProxyRule | null {
  if (!offline) {
    return isOfflineOnlyPage(f.pathname) ? { status: 404, code: "OFFLINE_ONLY_PAGE", rewriteTo: OFFLINE_ONLY_NOT_FOUND_PATH } : null;
  }
  const refusal = offlineRequestRefusal(f);
  if (refusal) return refusal;
  return isHostedOnlyPage(f.pathname) ? { status: 404, code: "HOSTED_ONLY_PAGE", rewriteTo: OFFLINE_ONLY_NOT_FOUND_PATH } : null;
}

/**
 * Whether a request's session stays (Phase 4). A loopback peer: always. A LAN
 * peer: only when the owner allowed arbiter sign-in from other devices, and
 * never an admin-tier session (the local owner works at the laptop). `role`
 * null = no session cookie or it could not be read (nothing to keep).
 */
export function lanSessionDecision(input: { peerLoopback: boolean; arbiterSignIn: boolean; role: string | null }): "keep" | "drop" {
  if (input.peerLoopback) return "keep";
  if (!input.arbiterSignIn) return "drop";
  if (input.role === "ADMIN" || input.role === "SUPER_ADMIN") return "drop";
  return "keep";
}

/** Session cookie names Auth.js uses in this code base (both, whatever the profile set). */
export const SESSION_COOKIE_NAMES = ["authjs.session-token", "__Secure-authjs.session-token"] as const;

/** A `Cookie` header without the session cookies (and their chunked `.0`, `.1` … parts). */
export function withoutSessionCookies(cookieHeader: string | null): string | null {
  if (!cookieHeader) return cookieHeader;
  const kept = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .filter((c) => {
      const name = c.slice(0, c.indexOf("=") === -1 ? c.length : c.indexOf("=")).trim();
      return !SESSION_COOKIE_NAMES.some((n) => name === n || name.startsWith(`${n}.`));
    });
  return kept.length > 0 ? kept.join("; ") : null;
}
