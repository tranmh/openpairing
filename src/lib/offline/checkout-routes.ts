/**
 * Every mutating route of a tournament × what it does while the tournament
 * is checked out to the offline app (docs/plans/offline-single-binary.md,
 * Phase 3a, "Writer table"). The enumeration is the MCP catalogue
 * (`API_CATALOG` + `EXCLUDED_ROUTES`, itself pinned against the route files
 * on disk); `__tests__/checkout-routes.integration.test.ts` calls every one of
 * them on a checked-out tournament and checks the answer, so a new route
 * fails there until it is blocked or listed here with its reason.
 *
 * - Arbiter routes (`/api/tournaments/{id}/…`): blocked by
 *   `requireTournamentAccess` (TOURNAMENT_CHECKED_OUT) unless listed in
 *   `ARBITER_ROUTE_EXCEPTIONS`.
 * - Portal routes (`/api/public/tournaments/{slugOrId}/…`): each listed in
 *   `PORTAL_ROUTE_RULES` — blocked ("run on site") or allowed, with why.
 *
 * Pure: no database access.
 */

export type CheckoutRouteRule =
  | { kind: "blocked"; why: string }
  | { kind: "allowed"; why: string }
  /** Cannot happen during a checkout (refused by its own state), with why. */
  | { kind: "notApplicable"; why: string };

/** Arbiter routes that do not take the checkout lock, with why. */
export const ARBITER_ROUTE_EXCEPTIONS: Readonly<Record<string, CheckoutRouteRule>> = {
  "POST /api/tournaments/{id}/broadcast/ingest": {
    kind: "allowed",
    why: "the venue's relay (own ingest token) writes feed games and pending result submissions: kept rows, the push keeps them; nothing the laptop owns",
  },
  "POST /api/tournaments/{id}/copy": {
    kind: "allowed",
    why: "reads the source (the state of the last upload) and writes a NEW tournament, never checked out (the sync columns are not cloneable); the source stays locked",
  },
  "POST /api/tournaments/{id}/offline/checkout": { kind: "allowed", why: "the sync's own route (its own checks)" },
  "DELETE /api/tournaments/{id}/offline/checkout": { kind: "allowed", why: "the break-glass release" },
  "POST /api/tournaments/{id}/offline/push": { kind: "allowed", why: "the holder's push" },
  "POST /api/tournaments/{id}/offline/checkin": { kind: "allowed", why: "the holder's check-in" },
};

const RUN_ON_SITE = "writes the tournament's own rows the laptop owns; its next push would overwrite them: refused with \"run on site\"";

/** Every mutating portal route of a tournament. */
export const PORTAL_ROUTE_RULES: Readonly<Record<string, CheckoutRouteRule>> = {
  "POST /api/public/tournaments/{slugOrId}/register": {
    kind: "allowed",
    why: "a PENDING registration (never a Player); the push keeps it and hands it to the laptop",
  },
  "PATCH /api/public/tournaments/{slugOrId}/registrations/{registrationId}": { kind: "blocked", why: "the laptop may have approved the entry already" },
  "POST /api/public/tournaments/{slugOrId}/register-team": { kind: "allowed", why: "as register" },
  "POST /api/public/tournaments/{slugOrId}/magic-link": { kind: "allowed", why: "portal sign-in: a kept token, no tournament row" },
  "POST /api/public/tournaments/{slugOrId}/portal/slip": { kind: "allowed", why: "Phase 4: access-slip sign-in — reads a kept token (slips are per server), sets a cookie, no tournament row" },
  "DELETE /api/public/tournaments/{slugOrId}/portal/slip": { kind: "allowed", why: "ends the slip session: a cookie only" },
  "PUT /api/public/tournaments/{slugOrId}/push/follows": { kind: "allowed", why: "followers' devices: kept rows" },
  "POST /api/public/tournaments/{slugOrId}/push/follows/query": { kind: "allowed", why: "a read of the device's follows" },
  "PATCH /api/public/tournaments/{slugOrId}/highlights/{highlightId}": { kind: "allowed", why: "dismisses a feed item: a kept row" },
  "POST /api/public/tournaments/{slugOrId}/images": { kind: "allowed", why: "media on the server, outside the payload (server-only)" },
  "POST /api/public/tournaments/{slugOrId}/online/games/{gameId}/chat": {
    kind: "allowed",
    why: "chat of a game (kept); no online game runs during a checkout (the checkout refuses running games, starting a round is blocked)",
  },
  "POST /api/public/tournaments/{slugOrId}/online/games/{gameId}/move": {
    kind: "notApplicable",
    why: "no online game can run while checked out (the checkout refuses running games; starting a round, restart and resume go through the blocked arbiter routes): the move is refused as for a game that is not running",
  },
  "POST /api/public/tournaments/{slugOrId}/online/games/{gameId}/action": { kind: "notApplicable", why: "as move" },
  "POST /api/public/tournaments/{slugOrId}/results": { kind: "blocked", why: RUN_ON_SITE },
  "POST /api/public/tournaments/{slugOrId}/results/confirm": { kind: "blocked", why: RUN_ON_SITE },
  "POST /api/public/tournaments/{slugOrId}/results/dispute": { kind: "blocked", why: RUN_ON_SITE },
  "POST /api/public/tournaments/{slugOrId}/disputes": { kind: "blocked", why: RUN_ON_SITE },
  "POST /api/public/tournaments/{slugOrId}/kiosk/submit-result": { kind: "blocked", why: RUN_ON_SITE },
  "POST /api/public/tournaments/{slugOrId}/check-in": { kind: "blocked", why: RUN_ON_SITE },
  "PUT /api/public/tournaments/{slugOrId}/armageddon": { kind: "blocked", why: RUN_ON_SITE },
  "POST /api/public/tournaments/{slugOrId}/byes": { kind: "blocked", why: RUN_ON_SITE },
  "DELETE /api/public/tournaments/{slugOrId}/byes": { kind: "blocked", why: RUN_ON_SITE },
  "POST /api/public/tournaments/{slugOrId}/my-round": { kind: "blocked", why: RUN_ON_SITE },
  "PUT /api/public/tournaments/{slugOrId}/score-sheets/{gameId}": { kind: "allowed", why: "a player's own score sheet: a server-only row, no game is written" },
  "POST /api/public/tournaments/{slugOrId}/score-sheets/{gameId}/photos": { kind: "allowed", why: "as the score sheet; the file is on the server" },
  "POST /api/public/tournaments/{slugOrId}/score-sheets/{gameId}/read": { kind: "allowed", why: "reads photos, writes nothing" },
  "DELETE /api/public/tournaments/{slugOrId}/score-sheets/photos/{photoId}": { kind: "allowed", why: "as the score sheet" },
  "POST /api/public/tournaments/{slugOrId}/survey": { kind: "allowed", why: "an answer to the survey: server-only rows" },
  "POST /api/public/tournaments/{slugOrId}/withdraw": { kind: "blocked", why: RUN_ON_SITE },
  "POST /api/public/tournaments/{slugOrId}/accept-rules": { kind: "blocked", why: RUN_ON_SITE },
};

export const ARBITER_PREFIX = "/api/tournaments/{id}/";
export const PORTAL_PREFIX = "/api/public/tournaments/{slugOrId}/";

/**
 * Every OTHER mutating route of the platform — outside `/api/tournaments/{id}`
 * and `/api/public/tournaments/{slugOrId}` — by what it does to a checked-out
 * tournament (finding 53). Keyed `METHOD path`; `* path` for a route the MCP
 * catalogue excludes as a whole (every exported method). The enumeration is
 * `API_CATALOG` + `EXCLUDED_ROUTES`, which the catalogue's completeness test
 * pins to the route files on disk; `__tests__/checkout-routes.test.ts` fails
 * on an unclassified or stale entry.
 *
 * - `notTournamentScoped`: writes no row of an existing tournament (or only
 *   rows the push never touches: server-only / kept ones).
 * - `blocked`: refused (TOURNAMENT_CHECKED_OUT) when it would touch a
 *   checked-out tournament; proven by `checkout-coverage.integration.test.ts`.
 * - `allowed`: writes a column / row of a checked-out tournament the push
 *   keeps (server-kept), with why.
 */
export type OtherRouteRule =
  | { kind: "notTournamentScoped"; why: string }
  | { kind: "blocked"; why: string }
  | { kind: "allowed"; why: string };

const nts = (why: string): OtherRouteRule => ({ kind: "notTournamentScoped", why });
const NEW_TOURNAMENT = "creates a NEW tournament (never checked out); no existing tournament is written";
const ACCOUNT = "the caller's own account, tokens or aliases; no tournament row";
const ADMIN_LIST = "rating lists / clubs / rankings / derived statistics; players carry ratings as values, no tournament row";
const AUTH = "sign-in, session or credential bootstrap; no tournament row";
const LEAGUE_CLUBS = "league clubs and their venues: server-only rows (Team.leagueClubId is server-kept), no tournament row";
const CLUB_RATING = "a club's own rating (docs/plans/club-rating.md): server-only rows, computed from the tournament's results as read, no tournament row";
const SQUADS = "squad lists of a league season (Phase 4): SquadEntry rows are season rows the push never touches, no tournament row (a checked-out division validates against the snapshot it took)";

const CAPTAIN_MATCH = "a team official's step on a division's match (lineup, results, report, dispute, postponement): rows the push carries";
const OFFICIALS = "TeamOfficial rows (kept by the push: a checked-out division's officials stay the server's), LeagueInvite / ClubOfficial rows (server-only); no carried column";
const TEAM_OFFICIALS =
  "a division's team officials and their invitations: refused while the division is checked out, for the director and the club admin of the team's club alike (teamOfficialsManager) — nobody changes a checked-out division's officials online";

export const OTHER_ROUTE_RULES: Readonly<Record<string, OtherRouteRule>> = {
  "* /api/auth/email-link/request": nts(AUTH),
  "* /api/auth/email-link/verify": nts(AUTH),
  "* /api/auth/forgot-password": nts(AUTH),
  "* /api/auth/register": nts(AUTH),
  "* /api/auth/reset-password": nts(AUTH),
  "* /api/auth/{...nextauth}": nts(AUTH),
  "POST /api/auth/end-impersonation": nts(AUTH),
  "POST /api/admin/users/{id}/impersonate": nts("starts an admin session as the user; every write after it goes through the guarded routes"),
  "POST /api/account/change-password": nts(AUTH),
  "POST /api/hall-templates": nts("the account's own hall plan templates, no tournament row"),
  "DELETE /api/hall-templates/{templateId}": nts("the account's own hall plan templates, no tournament row"),
  "POST /api/public/geo/nearest": nts("computes the nearest postal code, writes nothing"),
  "POST /api/me/tokens": nts(ACCOUNT),
  "DELETE /api/me/tokens/{id}": nts(ACCOUNT),
  "POST /api/me/aliases": nts(ACCOUNT),
  "DELETE /api/me/aliases/{id}": nts(ACCOUNT),
  "PATCH /api/me/profile": nts(ACCOUNT),
  "PUT /api/public/email-preferences": nts("mail preferences of an address; no tournament row"),
  "* /api/internal/backup-status": nts("database backup bookkeeping (server-to-server)"),
  "* /api/internal/fide-import": nts(ADMIN_LIST),
  "* /api/mcp": nts("the MCP server: every tool calls the REST routes through the loopback dispatcher (src/lib/mcp/api-client.ts), so each write meets the guard of the route it calls; no tool writes with the database client"),
  "* /api/offline/demo-data": nts("the binary's demo data (offline profile only; 404 on the server)"),
  "* /api/offline/unavailable": nts("the binary's explained refusal (offline profile only)"),
  "* /api/offline/local/connection": nts("the binary's stored connection (offline profile only; 404 on the server)"),
  "* /api/offline/local/remote": nts("the binary's read of the server's lists (offline profile only; 404 on the server)"),
  "* /api/offline/local/sync": nts("the binary's sync actions on its LOCAL database (offline profile only; 404 on the server)"),
  "* /api/offline/local/rating-lists": nts("rating lists downloaded into the binary (offline profile only; 404 on the server)"),
  "* /api/offline/local/lan": nts("Phase 4: the binary's LAN switches in its data directory (offline profile only; 404 on the server)"),
  "* /api/offline/local/backups": nts("Phase 5 A: the binary's backups (list, a restore request in its data directory; offline profile only; 404 on the server)"),
  "* /api/offline/local/export-everything": nts("Phase 5 A: a read — every tournament's backup as one zip (offline profile only; 404 on the server)"),
  "* /api/offline/disk-full": nts("Phase 5 C: the explained 507 of a write refused for a full disk; writes nothing (offline profile only; 404 on the server)"),
  "* /api/offline/local/hello": nts("Phase 3c: the binary's own hello switch / notice / update hint in its LOCAL database (offline profile only; 404 on the server)"),
  "POST /api/offline/hello": nts("Phase 3c: the offline app's daily hello — writes only the statistics tables, never a tournament (404 in the offline profile)"),
  "POST /api/offline/tournaments": nts("Phase 3b upload: creates a NEW tournament from a sync payload, checked out to the uploading device; ids already on the server are refused (SYNC_ID_COLLISION), so no existing tournament is written"),
  "* /api/events/{id}/offline/checkout": {
    kind: "allowed",
    why: "the event sync's own route: checkout refuses when a tournament of the event is checked out alone (EVENT_TOURNAMENT_CHECKED_OUT); DELETE is the event's break-glass release",
  },
  "POST /api/events/{id}/offline/push": { kind: "allowed", why: "the event holder's push (one unit: the event row + all its tournaments)" },
  "POST /api/events/{id}/offline/checkin": { kind: "allowed", why: "the event holder's check-in" },
  "POST /api/tournaments": nts(NEW_TOURNAMENT),
  "POST /api/tournaments/import": nts(NEW_TOURNAMENT),
  "POST /api/tournaments/import-url": nts(NEW_TOURNAMENT),
  "POST /api/tournaments/swi-import": nts(NEW_TOURNAMENT),
  "POST /api/tournaments/swt-import": nts(NEW_TOURNAMENT),
  "POST /api/tournaments/trf-import": nts(NEW_TOURNAMENT),
  "POST /api/events": nts("creates an event; attaching a tournament goes through PUT /api/tournaments/{id}/event (guarded)"),
  "PUT /api/events/{id}": {
    kind: "blocked",
    why: "writes the Event row only (no tournament column) — but an event checked out as a whole (Phase 3b) is the laptop's: refused while the event is checked out (requireEventAccess(id, { eventLock: true })); a tournament of it checked out alone does not lock the event",
  },
  "DELETE /api/events/{id}": {
    kind: "blocked",
    why: "would detach the event's tournaments (eventId SetNull) under the laptop: refused while one of them (or, Phase 3b, the event) is checked out — requireEventAccess(id, { checkoutLock: true })",
  },
  // Team leagues (Phase 2): the club directory writes LeagueClub / ClubVenue
  // rows only (a club that fields a team is never deleted); the rollover reads
  // the season and creates a NEW event with NEW divisions.
  "POST /api/league/clubs": nts(LEAGUE_CLUBS),
  "PUT /api/league/clubs/{id}": nts(LEAGUE_CLUBS),
  "DELETE /api/league/clubs/{id}": nts(`${LEAGUE_CLUBS}; refused while the club fields a team`),
  "POST /api/league/clubs/{id}/venues": nts(LEAGUE_CLUBS),
  "PUT /api/league/clubs/{id}/venues/{venueId}": nts(LEAGUE_CLUBS),
  "DELETE /api/league/clubs/{id}/venues/{venueId}": nts(LEAGUE_CLUBS),
  "PUT /api/league/clubs/{id}/rating": nts(CLUB_RATING),
  "POST /api/league/clubs/{id}/members": nts(CLUB_RATING),
  "PUT /api/league/clubs/{id}/members/{memberId}": nts(CLUB_RATING),
  "DELETE /api/league/clubs/{id}/members/{memberId}": nts(CLUB_RATING),
  "POST /api/league/clubs/{id}/members/{memberId}/invite": nts(CLUB_RATING),
  "POST /api/league/clubs/{id}/join-requests": nts(CLUB_RATING),
  "DELETE /api/league/clubs/{id}/join-requests": nts(CLUB_RATING),
  "POST /api/league/clubs/{id}/join-requests/{requestId}/decision": nts(CLUB_RATING),
  "POST /api/league/clubs/{id}/tournaments": nts("creates a new tournament of a club; no existing tournament row"),
  "POST /api/league/clubs/{id}/rating-tournaments": nts(CLUB_RATING),
  "PATCH /api/league/clubs/{id}/rating-tournaments/{tournamentId}": nts(CLUB_RATING),
  "DELETE /api/league/clubs/{id}/rating-tournaments/{tournamentId}": nts(CLUB_RATING),
  "PUT /api/league/clubs/{id}/rating-tournaments/{tournamentId}/players": nts(CLUB_RATING),
  "POST /api/league/clubs/{id}/games": nts(CLUB_RATING),
  "PUT /api/league/clubs/{id}/games/{gameId}": nts(CLUB_RATING),
  "DELETE /api/league/clubs/{id}/games/{gameId}": nts(CLUB_RATING),
  "POST /api/league/clubs/{id}/games/{gameId}/decision": nts(CLUB_RATING),
  "POST /api/league/clubs/join": nts(CLUB_RATING),
  "POST /api/league/seasons/{id}/squads": nts(SQUADS),
  "PATCH /api/league/seasons/{id}/squads/{entryId}": nts(SQUADS),
  "DELETE /api/league/seasons/{id}/squads/{entryId}": nts(`${SQUADS}; an entry that played is refused, a materialised player keeps its value`),
  "PUT /api/league/seasons/{id}/squads/order": nts(SQUADS),
  "PUT /api/league/seasons/{id}/squad-settings": {
    kind: "blocked",
    why: "writes the Event row's squad settings only (no tournament column) — refused while the event is checked out as a whole, as the event PUT (requireEventAccess(id, { eventLock: true }))",
  },
  "POST /api/league/seasons/{id}/rollover": nts(`reads the season; ${NEW_TOURNAMENT} (a new event, its divisions and teams)`),
  // Team leagues (Phase 3): the season calendar writes the divisions' round
  // days (RoundSchedule, a carried model) — refused while a tournament of the
  // season is checked out (requireEventAccess(id, { checkoutLock: true })).
  "PUT /api/league/seasons/{id}/calendar": {
    kind: "blocked",
    why: "writes the RoundSchedule rows of the season's divisions (carried by a push): refused while one of them (or the event) is checked out — requireEventAccess(id, { checkoutLock: true })",
  },
  // Team leagues, Phase 5 (captain and club accounts). The captain's match
  // routes write the division's rows (lineups, boards, report columns,
  // disputes, postponement requests): refused while the division is checked
  // out — requireTeamOfficialAccess runs the checkout guard (TOURNAMENT_CHECKED_OUT).
  "PUT /api/league/teams/{teamId}/matches/{matchId}/lineup": { kind: "blocked", why: CAPTAIN_MATCH },
  "POST /api/league/teams/{teamId}/matches/{matchId}/report": { kind: "blocked", why: CAPTAIN_MATCH },
  "POST /api/league/teams/{teamId}/matches/{matchId}/postponements": { kind: "blocked", why: CAPTAIN_MATCH },
  "PATCH /api/league/teams/{teamId}/matches/{matchId}/postponements/{requestId}": { kind: "blocked", why: CAPTAIN_MATCH },
  // The officials and invitations: TeamOfficial is kept by the push (sync-columns), LeagueInvite / ClubOfficial are server-only.
  // Phase 5 review m2: nobody changes a checked-out division's officials
  // online — the director (requireTournamentAccess) and a club admin of the
  // team's club (teamOfficialsManager runs the same checkout guard) alike.
  "POST /api/league/teams/{teamId}/officials": { kind: "blocked", why: TEAM_OFFICIALS },
  "DELETE /api/league/teams/{teamId}/officials/{officialId}": { kind: "blocked", why: TEAM_OFFICIALS },
  "DELETE /api/league/teams/{teamId}/officials/invites/{inviteId}": { kind: "blocked", why: TEAM_OFFICIALS },
  // League WTO port, phase 3: the officials' participation confirmation writes
  // the division's Team row (participationConfirmedAt) — refused while it is
  // checked out, as the director's participation PUT (the guards' checkout check).
  "PUT /api/league/teams/{teamId}/participation": {
    kind: "blocked",
    why: "writes Team.participationConfirmedAt of the division: requireTeamOfficialAccess / teamOfficialsManager refuse while it is checked out (TOURNAMENT_CHECKED_OUT)",
  },
  "POST /api/league/clubs/{id}/officials": nts(`${OFFICIALS}; a club's admins are no tournament row`),
  "DELETE /api/league/clubs/{id}/officials/{officialId}": nts(`${OFFICIALS}; a club's admins are no tournament row`),
  "DELETE /api/league/clubs/{id}/officials/invites/{inviteId}": nts(`${OFFICIALS}; a club's admins are no tournament row`),
  "POST /api/league/invites/accept": {
    kind: "blocked",
    why: `${OFFICIALS}; a team invitation of a checked-out division waits for the check-in (409 TOURNAMENT_CHECKED_OUT, review m2); a club-admin invitation names no tournament`,
  },
  "POST /api/rating-lists": nts(ADMIN_LIST),
  "DELETE /api/rating-lists/{id}": nts(ADMIN_LIST),
  "POST /api/rating-lists/dwz-sync": nts(ADMIN_LIST),
  "POST /api/rating-lists/fide-sync": nts(ADMIN_LIST),
  "POST /api/admin/clubs/coordinates": nts(ADMIN_LIST),
  "POST /api/admin/clubs/refresh": nts(ADMIN_LIST),
  "POST /api/admin/rankings/refresh": nts(ADMIN_LIST),
  "POST /api/admin/milestones/backfill": nts(ADMIN_LIST),
  "POST /api/admin/percentiles/backfill": nts(ADMIN_LIST),
  "POST /api/admin/jobs/dwz-sync": nts(ADMIN_LIST),
  "POST /api/admin/jobs/fide-sync": nts(ADMIN_LIST),
  "POST /api/admin/jobs/db-backup": nts("a database dump; reads only"),
  "POST /api/admin/jobs/backup-purge": nts("deletes old TournamentBackup rows: server-only, the push never reads them"),
  "PUT /api/admin/settings": nts("runtime settings; switching offline.syncEnabled off leaves open checkouts working (finding 56 (4))"),
  "POST /api/admin/ingest-feeds": nts("feed configuration rows only"),
  "PATCH /api/admin/ingest-feeds/{id}": nts("feed configuration rows only"),
  "DELETE /api/admin/ingest-feeds/{id}": nts("feed configuration (the feed's tournaments stay)"),
  "POST /api/admin/ingest-feeds/{id}/sync": {
    kind: "blocked",
    why: "an external re-sync (src/lib/ingest/sync.ts) skips a checked-out tournament with `conflict` (it would overwrite the laptop's rows)",
  },
  "POST /api/admin/users": nts("creates a user account; no tournament row"),
  "PATCH /api/admin/users/{id}": {
    kind: "allowed",
    why: "a role change of the holder: a demoted holder's next push / check-in is refused SYNC_NOT_ALLOWED (403, explained); the owner or an admin releases the checkout",
  },
  "DELETE /api/admin/users/{id}": {
    kind: "allowed",
    why: "deleting the holder (an owner cannot be deleted while owning tournaments): the lock stays, checkedOutById has no foreign key, the banner and the status show an unknown holder, nobody can push; the owner or an admin releases the checkout",
  },
  "DELETE /api/admin/users/{id}/tokens/{tokenId}": nts(ACCOUNT),
  "POST /api/admin/users/{id}/reset-password": nts(AUTH),
  "POST /api/public/profile/claim": {
    kind: "allowed",
    why: "links a Player to an account (Player.userId / claim code): server-kept columns, the push keeps the server's value for the same player id",
  },
  "* /api/public/profile/{key}/erase": {
    kind: "allowed",
    why: "records an erasure request; the cron executes it on the server and the next push re-applies it to the pushed players (reapplyErasures)",
  },
  "POST /api/account/players/{profileKey}/split": {
    kind: "allowed",
    why: "moves Player.userId to a new account: a server-kept column, the push keeps the server's value",
  },
};

/**
 * Writers that run without a request (crons, background jobs) × a checked-out
 * tournament (finding 53). Documented in the plan's writer table; each either
 * writes only rows the push never rewrites (server-only / kept) or skips.
 */
export const BACKGROUND_WRITERS: Readonly<Record<string, { kind: "serverOnly" | "skips" | "reapplied" | "notApplicable"; why: string }>> = {
  "src/lib/ingest/sync.ts (TRF / external re-sync)": { kind: "skips", why: "answers `conflict` for a checked-out tournament" },
  "src/lib/jobs/profile-erasure (cron)": { kind: "reapplied", why: "runs (a legal duty); the next push re-applies it to the pushed players" },
  "src/lib/online/sweeper.ts (1 s flag tick)": { kind: "notApplicable", why: "no game runs during a checkout (the checkout refuses running games)" },
  "broadcast ingest (relay token)": { kind: "serverOnly", why: "feed games and pending suggestions: kept rows" },
  "src/lib/badges/award.ts (badge sync)": { kind: "serverOnly", why: "badge rows of player profiles; no tournament row" },
  "src/lib/jobs/tournament-reminders.ts (reminders, completion mail)": { kind: "serverOnly", why: "ReminderSent rows (server-only)" },
  "src/lib/jobs/push-prune.ts": { kind: "serverOnly", why: "deletes dead PushSubscription rows; PushFollow rows of the tournament are kept rows" },
  "src/lib/backup-purge-cron.ts": { kind: "serverOnly", why: "TournamentBackup rows (server-only)" },
  "dwz-sync / fide-sync / rankings / clubs crons": { kind: "serverOnly", why: "rating lists and derived tables; no tournament row" },
};
