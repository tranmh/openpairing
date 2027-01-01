/**
 * Every route of the app classified for a peer on the venue network
 * (docs/plans/offline-single-binary.md, finding 88). Pure data; the ratchet
 * `__tests__/lan-routes.test.ts` enumerates every `route.ts` (through the MCP
 * catalogue, `API_CATALOG` + `EXCLUDED_ROUTES`, which its completeness test
 * pins to the files — the enumeration of the checkout-lock table) and every
 * `page.tsx` / non-API `route.ts` under `src/app`, and FAILS for a route no
 * rule matches (default deny): a route added later cannot silently become
 * reachable from the LAN. It also holds the table to the request guard
 * (`request-guard.ts`): `loopback-only` here ⇔ refused there.
 *
 * Classes:
 * - `public` — anyone on the LAN (what openpairing.org shows anyone: public
 *   pages, kiosk, the portal and its slip sign-in, online play's player
 *   routes, the sign-in itself).
 * - `session` — needs a session. `lanRoles`: the roles that may hold a session
 *   from a LAN device AND reach the route. A LAN session exists only while the
 *   owner allows arbiter sign-in from other devices, and never for ADMIN /
 *   SUPER_ADMIN (the proxy drops it), so `[]` means "admin-tier only: never
 *   from the LAN".
 * - `loopback-only` — the owner's surfaces: 403 `LOOPBACK_ONLY` to any other
 *   peer, whatever the session.
 * - `secret` — outside the proxy (its matcher skips `/api/internal/`):
 *   server-to-server routes behind a Bearer secret the offline profile never
 *   sets — they answer 401 to everyone.
 *
 * Patterns: the path with `{param}` segments as the catalogue writes them;
 * `*` = one segment, `**` = any rest (also none). First match wins.
 */

export type LanRole = "PLAYER" | "ARBITER";

export type LanRouteClass =
  | { kind: "public"; why: string }
  | { kind: "session"; lanRoles: readonly LanRole[]; why: string }
  | { kind: "loopback-only"; why: string }
  | { kind: "secret"; why: string };

export interface LanRouteRule {
  pattern: string;
  class: LanRouteClass;
}

const OWNER = { kind: "loopback-only", why: "the local owner's surface: decided by the socket's peer in the proxy (request-guard.ts)" } as const;
const PUBLIC_SITE = { kind: "public", why: "what the hosted site shows anyone; nothing private by design" } as const;
const ARBITER = { kind: "session", lanRoles: ["ARBITER"], why: "arbiter surface: requireTournamentAccess / canManageTournaments in the handler or page; a LAN session only with arbiter sign-in on" } as const;
const ACCOUNT = { kind: "session", lanRoles: ["PLAYER", "ARBITER"], why: "the signed-in user's own account (requireAuth); a LAN session only with arbiter sign-in on" } as const;

export const LAN_ROUTE_RULES: readonly LanRouteRule[] = [
  // ── The owner's surfaces (request-guard.ts LOOPBACK_ONLY_PATH_PREFIXES) ──
  { pattern: "/api/offline/**", class: OWNER },
  { pattern: "/sync", class: OWNER },
  { pattern: "/sync/**", class: OWNER },
  { pattern: "/admin", class: OWNER },
  { pattern: "/admin/**", class: OWNER },
  { pattern: "/api/admin/**", class: OWNER },
  { pattern: "/api/me/tokens", class: { kind: "loopback-only", why: "personal API tokens: minted and used only on the laptop (threat model 3)" } },
  { pattern: "/api/me/tokens/**", class: { kind: "loopback-only", why: "personal API tokens: revoked only on the laptop" } },
  { pattern: "/account/tokens", class: { kind: "loopback-only", why: "the token page" } },
  { pattern: "/api/auth/email-link/**", class: { kind: "loopback-only", why: "the owner's one-time sign-in link (threat model 2)" } },
  { pattern: "/api/league/**", class: { kind: "loopback-only", why: "team leagues: club directory, season rollover, and (Phase 5) the captain and club accounts — online only, answered OFFLINE_UNAVAILABLE in the binary (unavailable-routes.ts); the owner only (request-guard.ts)" } },
  { pattern: "/league/**", class: { kind: "loopback-only", why: "team leagues: the club pages and (Phase 5) the captain / club-admin pages and the invitation page, online only; the owner only" } },
  { pattern: "/api/mcp", class: { kind: "loopback-only", why: "the MCP server: Bearer tokens, loopback only" } },

  // ── Outside the proxy ──
  { pattern: "/api/internal/**", class: { kind: "secret", why: "server-to-server, Bearer secret (FIDE_IMPORT_SECRET, BACKUP_STATUS_SECRET) the profile never sets: 401 for everyone; the proxy matcher skips it (body size)" } },

  // ── Sign-in, registration, password ──
  { pattern: "/api/auth/{...nextauth}", class: { kind: "public", why: "Auth.js: csrf, session, credentials sign-in (refuses an admin-tier account from the LAN, and anyone while arbiter sign-in is off), sign-out" } },
  { pattern: "/api/auth/register", class: { kind: "public", why: "creates an ordinary account; it holds a LAN session only while arbiter sign-in is on" } },
  { pattern: "/api/auth/forgot-password", class: { kind: "public", why: "mail is off in the profile: the explained 409 (unavailable-routes.ts)" } },
  { pattern: "/api/auth/reset-password", class: { kind: "public", why: "needs a reset token, which only the owner's admin reset hands out (on the laptop)" } },
  { pattern: "/api/auth/end-impersonation", class: { kind: "session", lanRoles: [], why: "ends an admin's impersonation: an admin-tier session, never from the LAN" } },
  { pattern: "/login", class: PUBLIC_SITE },
  { pattern: "/register", class: PUBLIC_SITE },
  { pattern: "/forgot-password", class: PUBLIC_SITE },
  { pattern: "/reset-password", class: PUBLIC_SITE },

  // ── Public site, kiosk, portal, online play ──
  { pattern: "/", class: PUBLIC_SITE },
  { pattern: "/projector/**", class: { kind: "public", why: "the hall's projector view: a published tournament's pairings; any other only for who may open it in the dashboard (the page checks)" } },
  { pattern: "/print/**", class: ARBITER },
  { pattern: "/public/**", class: { kind: "public", why: "public tournament / player / club pages, kiosk, the portal and its slip sign-in, the online-play page (seat by the portal or slip cookie)" } },
  { pattern: "/api/public/**", class: { kind: "public", why: "public reads, kiosk submit, the portal routes (portal / slip / walk-in identity), online play's player routes; mutating ones same-origin only (request-guard.ts)" } },
  { pattern: "/api/health", class: { kind: "public", why: "liveness, no data" } },
  { pattern: "/api/og/**", class: { kind: "public", why: "share images of public data" } },
  { pattern: "/help", class: PUBLIC_SITE },
  { pattern: "/help/arbiter", class: PUBLIC_SITE },
  { pattern: "/help/admin", class: PUBLIC_SITE },
  { pattern: "/help/dev", class: PUBLIC_SITE },
  { pattern: "/help/offline", class: PUBLIC_SITE },
  { pattern: "/help/leagues", class: PUBLIC_SITE },
  { pattern: "/impressum", class: PUBLIC_SITE },
  { pattern: "/datenschutz", class: PUBLIC_SITE },
  { pattern: "/archive", class: PUBLIC_SITE },
  { pattern: "/archive/**", class: PUBLIC_SITE },
  { pattern: "/download", class: PUBLIC_SITE },
  { pattern: "/download/**", class: { kind: "public", why: "the offline downloads (hosted); answers not-found in the binary" } },
  { pattern: "/offline", class: { kind: "public", why: "the service worker's fallback page" } },
  { pattern: "/serwist/**", class: { kind: "public", why: "the service worker script (never registered on plain-http LAN addresses)" } },

  // ── Signed-in surfaces ──
  { pattern: "/me", class: ACCOUNT },
  { pattern: "/api/me/**", class: ACCOUNT },
  { pattern: "/account", class: ACCOUNT },
  { pattern: "/account/**", class: ACCOUNT },
  { pattern: "/api/account/**", class: ACCOUNT },
  { pattern: "/tournaments", class: ARBITER },
  { pattern: "/tournaments/**", class: ARBITER },
  { pattern: "/api/tournaments", class: ARBITER },
  { pattern: "/api/tournaments/**", class: ARBITER },
  { pattern: "/api/hall-templates", class: ARBITER },
  { pattern: "/api/hall-templates/**", class: ARBITER },
  { pattern: "/events", class: ARBITER },
  { pattern: "/events/**", class: ARBITER },
  { pattern: "/api/events", class: ARBITER },
  { pattern: "/api/events/**", class: ARBITER },
  { pattern: "/rating-lists", class: ARBITER },
  { pattern: "/api/rating-lists/dwz-sync", class: { kind: "session", lanRoles: [], why: "requireAdmin: admin-tier only" } },
  { pattern: "/api/rating-lists/fide-sync", class: { kind: "session", lanRoles: [], why: "requireAdmin: admin-tier only" } },
  { pattern: "/api/rating-lists", class: { kind: "session", lanRoles: ["ARBITER"], why: "GET: any arbiter reads the lists; POST (import): refused below admin tier in the handler" } },
  { pattern: "/api/rating-lists/search", class: ARBITER },
  { pattern: "/api/rating-lists/{id}", class: { kind: "session", lanRoles: [], why: "DELETE: admin-tier only (inline role check)" } },
  { pattern: "/api/users/search", class: ARBITER },
];

function segmentsMatch(pattern: readonly string[], path: readonly string[]): boolean {
  if (pattern.length === 0) return path.length === 0;
  const [head, ...rest] = pattern;
  if (head === "**") {
    for (let i = 0; i <= path.length; i += 1) if (segmentsMatch(rest, path.slice(i))) return true;
    return false;
  }
  if (path.length === 0) return false;
  return (head === "*" || head === path[0]) && segmentsMatch(rest, path.slice(1));
}

const split = (p: string) => p.split("/").filter(Boolean);

/** Whether a route path (`/api/tournaments/{id}`) matches a rule pattern. */
export function matchesLanPattern(pattern: string, path: string): boolean {
  return segmentsMatch(split(pattern), split(path));
}

/** The first rule for a route path, or null (unclassified: the ratchet fails). */
export function lanRouteRule(path: string, rules: readonly LanRouteRule[] = LAN_ROUTE_RULES): LanRouteRule | null {
  return rules.find((r) => matchesLanPattern(r.pattern, path)) ?? null;
}

/** A concrete request path for a route path: every `{param}` / `{...rest}` becomes a sample segment. */
export function sampleLanPath(path: string): string {
  return path.replace(/\{\.\.\.[^}]+\}/g, "x1/x2").replace(/\{[^}]+\}/g, "x1");
}
