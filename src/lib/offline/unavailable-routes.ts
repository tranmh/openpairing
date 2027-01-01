/**
 * The HTTP surface of the features the offline profile switches off
 * (`features.ts`): one table, checked once in `src/proxy.ts` (in the offline
 * branch only). A matching request is rewritten to `/api/offline/unavailable`,
 * which answers the explained refusal (409 `{ error, code:
 * "OFFLINE_UNAVAILABLE", feature }`, `offlineProfile.featureUnavailable` in the
 * request's language). The routes themselves are untouched.
 *
 * One place instead of a check per route: the MCP tools reach these routes
 * through the same proxy (loopback REST calls), and a route that is moved
 * fails `__tests__/unavailable-routes.test.ts`, which holds every entry to an
 * existing route file.
 *
 * Mail: a route that only mails is listed (feature `mail`); the profile
 * claim's e-mail mode is refused by one call in its route (the by-code mode
 * stays); the admin password reset is not refused — without mail it hands
 * the reset link to the admin (one call in its route, as without SMTP_HOST); every
 * other mail is a side effect of a request that succeeds, skipped silently
 * (`mail.ts`).
 *
 * Not listed, with why: `/api/internal/fide-import` (outside the proxy
 * matcher; fail-closed without `FIDE_IMPORT_SECRET`, which the profile never
 * sets); the push routes (push is "not configured", `getPushConfig`, and they
 * answer their own refusal); the club refresh and coordinate upload (local
 * data, no network).
 */
import type { OfflineOffFeature } from "./features";

export interface UnavailableRoute {
  method: string;
  /** The route as its folder names it (`[id]` = one segment). */
  route: string;
  feature: OfflineOffFeature;
}

export const OFFLINE_UNAVAILABLE_ROUTES: readonly UnavailableRoute[] = [
  { method: "POST", route: "/api/rating-lists/dwz-sync", feature: "federationSync" },
  { method: "POST", route: "/api/rating-lists/fide-sync", feature: "federationSync" },
  { method: "POST", route: "/api/admin/jobs/dwz-sync", feature: "federationSync" },
  { method: "POST", route: "/api/admin/jobs/fide-sync", feature: "federationSync" },
  { method: "POST", route: "/api/admin/jobs/db-backup", feature: "dbBackupJob" },
  { method: "POST", route: "/api/admin/rankings/refresh", feature: "rankingRebuilds" },
  { method: "POST", route: "/api/admin/percentiles/backfill", feature: "rankingRebuilds" },
  { method: "POST", route: "/api/admin/milestones/backfill", feature: "rankingRebuilds" },
  { method: "POST", route: "/api/tournaments/import-url", feature: "urlImport" },
  { method: "POST", route: "/api/admin/ingest-feeds/[id]/sync", feature: "urlImport" },
  // Mail (finding 11): the routes that do nothing but mail a link or a report.
  { method: "POST", route: "/api/auth/forgot-password", feature: "mail" },
  { method: "POST", route: "/api/auth/email-link/request", feature: "mail" },
  { method: "POST", route: "/api/public/tournaments/[slugOrId]/magic-link", feature: "mail" },
  { method: "POST", route: "/api/tournaments/[id]/notify-completed", feature: "mail" },
  // Team leagues, Phase 3: postponement requests run online only (the
  // arbiter sets the new date directly through the match facts PATCH).
  { method: "POST", route: "/api/tournaments/[id]/team-matches/[matchId]/postponements", feature: "postponementRequests" },
  { method: "PATCH", route: "/api/tournaments/[id]/postponements/[requestId]", feature: "postponementRequests" },
  // Team leagues, Phase 4: squad lists are season data administered online
  // (the binary validates lineups against the teams' read-only snapshots);
  // a participation confirmation is checked against the season's deadline.
  { method: "GET", route: "/api/league/seasons/[id]/squads", feature: "squadLists" },
  { method: "POST", route: "/api/league/seasons/[id]/squads", feature: "squadLists" },
  { method: "PATCH", route: "/api/league/seasons/[id]/squads/[entryId]", feature: "squadLists" },
  { method: "DELETE", route: "/api/league/seasons/[id]/squads/[entryId]", feature: "squadLists" },
  { method: "PUT", route: "/api/league/seasons/[id]/squads/order", feature: "squadLists" },
  { method: "GET", route: "/api/league/seasons/[id]/squad-settings", feature: "squadLists" },
  { method: "PUT", route: "/api/league/seasons/[id]/squad-settings", feature: "squadLists" },
  { method: "PUT", route: "/api/tournaments/[id]/teams/[teamId]/participation", feature: "squadLists" },
  // League WTO port, phase 6: moving a team between divisions of a season is
  // season administration (the binary carries one division, not the season).
  { method: "POST", route: "/api/tournaments/[id]/teams/[teamId]/move", feature: "squadLists" },
  // Team leagues, Phase 5: the captain and club accounts are online only
  // (session routes; `/api/league/**` is loopback-only on the LAN as well).
  { method: "GET", route: "/api/league/me", feature: "captainAccounts" },
  { method: "GET", route: "/api/league/teams/[teamId]", feature: "captainAccounts" },
  { method: "GET", route: "/api/league/teams/[teamId]/matches/[matchId]", feature: "captainAccounts" },
  { method: "PUT", route: "/api/league/teams/[teamId]/matches/[matchId]/lineup", feature: "captainAccounts" },
  { method: "PUT", route: "/api/league/teams/[teamId]/participation", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/teams/[teamId]/matches/[matchId]/report", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/teams/[teamId]/matches/[matchId]/postponements", feature: "postponementRequests" },
  { method: "PATCH", route: "/api/league/teams/[teamId]/matches/[matchId]/postponements/[requestId]", feature: "postponementRequests" },
  { method: "GET", route: "/api/league/teams/[teamId]/officials", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/teams/[teamId]/officials", feature: "captainAccounts" },
  { method: "DELETE", route: "/api/league/teams/[teamId]/officials/[officialId]", feature: "captainAccounts" },
  { method: "DELETE", route: "/api/league/teams/[teamId]/officials/invites/[inviteId]", feature: "captainAccounts" },
  { method: "GET", route: "/api/league/clubs/[id]/officials", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/clubs/[id]/officials", feature: "captainAccounts" },
  { method: "DELETE", route: "/api/league/clubs/[id]/officials/[officialId]", feature: "captainAccounts" },
  { method: "DELETE", route: "/api/league/clubs/[id]/officials/invites/[inviteId]", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/invites/accept", feature: "captainAccounts" },
  // A club's own rating and its members' games: accounts and clubs live on the
  // hosted server (docs/plans/club-rating.md).
  { method: "GET", route: "/api/league/clubs/[id]/rating", feature: "captainAccounts" },
  { method: "PUT", route: "/api/league/clubs/[id]/rating", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/clubs/[id]/members", feature: "captainAccounts" },
  { method: "PUT", route: "/api/league/clubs/[id]/members/[memberId]", feature: "captainAccounts" },
  { method: "DELETE", route: "/api/league/clubs/[id]/members/[memberId]", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/clubs/[id]/members/[memberId]/invite", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/clubs/[id]/tournaments", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/clubs/[id]/rating-tournaments", feature: "captainAccounts" },
  { method: "PATCH", route: "/api/league/clubs/[id]/rating-tournaments/[tournamentId]", feature: "captainAccounts" },
  { method: "DELETE", route: "/api/league/clubs/[id]/rating-tournaments/[tournamentId]", feature: "captainAccounts" },
  { method: "PUT", route: "/api/league/clubs/[id]/rating-tournaments/[tournamentId]/players", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/clubs/[id]/games", feature: "captainAccounts" },
  { method: "PUT", route: "/api/league/clubs/[id]/games/[gameId]", feature: "captainAccounts" },
  { method: "DELETE", route: "/api/league/clubs/[id]/games/[gameId]", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/clubs/[id]/games/[gameId]/decision", feature: "captainAccounts" },
  { method: "POST", route: "/api/league/clubs/join", feature: "captainAccounts" },
  // Team leagues, Phase 6: the season-wide public league data (every division
  // of a season, the club directory) is online only; a division's own public
  // JSON (division, statistics, team, match card) answers from the carried division.
  { method: "GET", route: "/api/public/events/[slug]/league.json", feature: "leagueSeasonPages" },
  { method: "GET", route: "/api/public/events/[slug]/statistics.json", feature: "leagueSeasonPages" },
  { method: "GET", route: "/api/public/events/[slug]/clubs/[clubId]/club.json", feature: "leagueSeasonPages" },
];

/** Where the proxy sends a refused request. */
export const OFFLINE_UNAVAILABLE_PATH = "/api/offline/unavailable";

function matches(route: string, pathname: string): boolean {
  const want = route.split("/");
  const got = pathname.replace(/\/+$/, "").split("/");
  if (want.length !== got.length) return false;
  return want.every((seg, i) => (/^\[[^\]]+\]$/.test(seg) ? got[i] !== "" : seg === got[i]));
}

/** The feature a request belongs to when it is switched off, else null. */
export function offlineUnavailableFeature(method: string, pathname: string): OfflineOffFeature | null {
  const m = method.toUpperCase();
  return OFFLINE_UNAVAILABLE_ROUTES.find((r) => r.method === m && matches(r.route, pathname))?.feature ?? null;
}

/**
 * The path (with query) the proxy rewrites a refused request to, or null.
 * Called by `src/proxy.ts` in the offline profile only.
 */
export function offlineRefusalPath(method: string, pathname: string): string | null {
  const feature = offlineUnavailableFeature(method, pathname);
  return feature ? `${OFFLINE_UNAVAILABLE_PATH}?feature=${feature}` : null;
}
