// Route classification for personal API tokens (docs/plans/mcp-full-surface.md
// Part A2). Pure and dependency-free so both the edge proxy (src/proxy.ts) and
// the Node-side session resolver (./session.ts) — and later the MCP tool
// catalogue — share ONE source of truth.
//
// Adding a route that irreversibly destroys data or touches credentials?
// Add it to DESTRUCTIVE_ROUTES below, otherwise a READ_WRITE token without
// `allowDestructive` can call it.

import { looksLikeApiToken } from "./constants";

/** Request-header hints the proxy stamps on every request (client copies are stripped first). */
export const API_METHOD_HINT_HEADER = "x-openpairing-method";
export const API_PATH_HINT_HEADER = "x-openpairing-path";

const NON_MUTATING_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isMutatingMethod(method: string): boolean {
  return !NON_MUTATING_METHODS.has(method.toUpperCase());
}

/**
 * Canonicalise a pathname for matching: percent-decode (so `/api/%61uth`
 * cannot dodge the `/api/auth` rule), collapse duplicate slashes, drop a
 * trailing slash and any query/hash.
 */
export function normalizeApiPath(path: string): string {
  let p = path.split(/[?#]/, 1)[0] ?? "";
  try {
    p = decodeURIComponent(p);
  } catch {
    // Malformed escape: match on the raw string.
  }
  p = p.replace(/\/{2,}/g, "/");
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p;
}

type RouteRule = { methods: readonly string[] | "*"; pattern: string };

function splitSegments(path: string): string[] {
  return path.split("/").filter((s) => s.length > 0);
}

/**
 * Pattern syntax: literal segments, `:name` for exactly one dynamic segment,
 * and a trailing `**` for "this prefix and anything below it".
 */
function matchesPattern(pattern: string, path: string): boolean {
  const pat = splitSegments(pattern);
  const segs = splitSegments(path);
  for (let i = 0; i < pat.length; i++) {
    const p = pat[i];
    if (p === "**") return true;
    const s = segs[i];
    if (s === undefined) return false;
    if (p.startsWith(":")) continue;
    if (p !== s) return false;
  }
  return pat.length === segs.length;
}

function matchesAny(rules: readonly RouteRule[], method: string, path: string): boolean {
  const m = method.toUpperCase();
  const p = normalizeApiPath(path);
  return rules.some(
    (r) => (r.methods === "*" || r.methods.includes(m)) && matchesPattern(r.pattern, p),
  );
}

const T = "/api/tournaments/:id";

/**
 * Routes a Bearer token may never call, whatever its scope: a token must not
 * mint tokens, rotate passwords, impersonate, or drive the NextAuth surface.
 */
export const COOKIE_ONLY_ROUTES: readonly RouteRule[] = [
  { methods: "*", pattern: "/api/auth/**" },
  { methods: ["POST"], pattern: "/api/account/change-password" },
  { methods: ["POST"], pattern: "/api/admin/users/:id/impersonate" },
  { methods: ["POST"], pattern: "/api/me/tokens" },
  // The offline binary stores the openpairing.org token it is given here: a
  // credential, set by the signed-in owner in the browser only (Phase 3b).
  { methods: "*", pattern: "/api/offline/local/connection" },
  // Phase 5: replacing the laptop's data at the next start, and the download of all of it — the owner in the browser only.
  { methods: "*", pattern: "/api/offline/local/backups" },
  { methods: "*", pattern: "/api/offline/local/export-everything" },
  // Team leagues, Phase 5: accepting an invitation creates or links an
  // account (an account bootstrap, as the registration) — the browser only.
  { methods: ["POST"], pattern: "/api/league/invites/accept" },
  // Club rating: links the signed-in account to a club member — the browser only.
  { methods: ["POST"], pattern: "/api/league/clubs/join" },
];

/**
 * Irreversible data loss or credential effects — require `allowDestructive`.
 *
 * Explicitly NOT here (write, not destructive): round `regenerate` (PAIRED
 * rounds only, no results lost, auto-backup), `reopen` round/stage,
 * convert-type, collaborators, invite-token rotation, report-layout delete,
 * me/aliases, profile erase (scheduled, cancellable).
 */
export const DESTRUCTIVE_ROUTES: readonly RouteRule[] = [
  { methods: ["DELETE"], pattern: T },
  { methods: ["POST"], pattern: `${T}/reset` },
  { methods: ["POST"], pattern: `${T}/restore` },
  // Updating from a SwissChess file replaces rounds and removes players the file lacks.
  { methods: ["POST"], pattern: `${T}/swt-import` },
  { methods: ["POST", "DELETE"], pattern: `${T}/backups/:backupId` },
  { methods: ["DELETE"], pattern: `${T}/rounds/:roundNumber` },
  { methods: ["DELETE"], pattern: `${T}/players` },
  { methods: ["DELETE"], pattern: `${T}/players/:playerId` },
  { methods: ["POST"], pattern: `${T}/players/reset-rating-snapshot` },
  { methods: ["DELETE"], pattern: `${T}/teams/:teamId` },
  { methods: ["DELETE"], pattern: `${T}/stages/:stageId` },
  { methods: ["POST"], pattern: `${T}/stages/from-preset` },
  { methods: ["DELETE"], pattern: `${T}/subgroups/:subgroupId` },
  { methods: ["DELETE"], pattern: `${T}/wam-groups` },
  { methods: ["DELETE"], pattern: `${T}/images/:imageId` },
  { methods: ["DELETE"], pattern: `${T}/broadcast/sources/:sourceId` },
  { methods: ["DELETE"], pattern: "/api/events/:id" },
  // A league club with its venues (team leagues).
  { methods: ["DELETE"], pattern: "/api/league/clubs/:id" },
  // A squad entry of a season's list (team leagues, Phase 4 review finding m10).
  { methods: ["DELETE"], pattern: "/api/league/seasons/:id/squads/:entryId" },
  // Team leagues, Phase 5: granting (an invitation) and revoking another
  // person's access to a team or club — credential effects.
  { methods: ["POST"], pattern: "/api/league/teams/:teamId/officials" },
  { methods: ["DELETE"], pattern: "/api/league/teams/:teamId/officials/:officialId" },
  { methods: ["DELETE"], pattern: "/api/league/teams/:teamId/officials/invites/:inviteId" },
  { methods: ["POST"], pattern: "/api/league/clubs/:id/officials" },
  { methods: ["DELETE"], pattern: "/api/league/clubs/:id/officials/:officialId" },
  { methods: ["DELETE"], pattern: "/api/league/clubs/:id/officials/invites/:inviteId" },
  // Club rating: an invitation link grants an account access to the club; the
  // others drop rows a rating is computed from.
  { methods: ["POST"], pattern: "/api/league/clubs/:id/members/:memberId/invite" },
  { methods: ["DELETE"], pattern: "/api/league/clubs/:id/members/:memberId" },
  { methods: ["DELETE"], pattern: "/api/league/clubs/:id/rating-tournaments/:tournamentId" },
  { methods: ["DELETE"], pattern: "/api/league/clubs/:id/games/:gameId" },
  { methods: ["DELETE"], pattern: "/api/rating-lists/:id" },
  // The offline binary's demo data: removes its tournaments, edited ones included.
  { methods: ["DELETE"], pattern: "/api/offline/demo-data" },
  // Break-glass release of an offline checkout: the laptop's offline work can
  // no longer be pushed (docs/plans/offline-single-binary.md, Phase 3a).
  { methods: ["DELETE"], pattern: `${T}/offline/checkout` },
  // The same for a whole event (Phase 3b): every tournament of it is released.
  { methods: ["DELETE"], pattern: "/api/events/:id/offline/checkout" },
  // Credential creation (new login) and role change (privilege escalation).
  { methods: ["POST"], pattern: "/api/admin/users" },
  { methods: ["PATCH", "DELETE"], pattern: "/api/admin/users/:id" },
  { methods: ["POST"], pattern: "/api/admin/users/:id/reset-password" },
  { methods: ["DELETE"], pattern: "/api/admin/ingest-feeds/:id" },
  { methods: ["POST"], pattern: "/api/admin/jobs/backup-purge" },
  // Switching the admin alerts off silences the 5xx / job-failure alerting.
  { methods: ["PUT"], pattern: "/api/admin/settings" },
  { methods: ["POST"], pattern: "/api/account/players/:profileKey/split" },
];

export function isCookieOnlyApiRoute(method: string, path: string): boolean {
  return matchesAny(COOKIE_ONLY_ROUTES, method, path);
}

export function isDestructiveApiRoute(method: string, path: string): boolean {
  return matchesAny(DESTRUCTIVE_ROUTES, method, path);
}

export interface ApiRequestClass {
  mutating: boolean;
  destructive: boolean;
  cookieOnly: boolean;
}

export function classifyApiRequest(method: string, path: string): ApiRequestClass {
  return {
    mutating: isMutatingMethod(method),
    destructive: isDestructiveApiRoute(method, path),
    cookieOnly: isCookieOnlyApiRoute(method, path),
  };
}

export type ProxyApiTokenAction =
  | { action: "continue" }
  | { action: "reject"; status: 403; error: "apiTokenCookieOnly" };

/**
 * Edge-proxy decision (no DB, no crypto): a request whose Bearer value looks
 * like a personal API token (`opk_…`) is refused on cookie-only routes before
 * it reaches the App Router. Any other Authorization value passes through
 * unchanged (NextAuth ignores it; resolveApiSession() still 401s a non-token
 * Bearer on token-aware routes). Token validity, scope and destructive checks
 * happen later in resolveApiSession().
 */
export function decideProxyApiTokenAction(
  method: string,
  pathname: string,
  authorization: string | null | undefined,
): ProxyApiTokenAction {
  if (hasApiTokenBearer(authorization) && isCookieOnlyApiRoute(method, pathname)) {
    return { action: "reject", status: 403, error: "apiTokenCookieOnly" };
  }
  return { action: "continue" };
}

/** Extract the token from an `Authorization: Bearer <token>` header value. */
export function parseBearer(header: string | null | undefined): string | null {
  if (!header) return null;
  const m = /^\s*Bearer\s+(\S+)\s*$/i.exec(header);
  return m ? m[1] : null;
}

/** True when the header is `Bearer <value>` and `<value>` has the API-token shape. */
export function hasApiTokenBearer(header: string | null | undefined): boolean {
  return looksLikeApiToken(parseBearer(header));
}

/** True when the header carries any Bearer credential (even a malformed one). */
export function hasBearerAuthorization(header: string | null | undefined): boolean {
  return !!header && /^\s*Bearer(\s|$)/i.test(header);
}
