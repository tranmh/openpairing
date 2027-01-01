# MCP endpoint

`/api/mcp` is openpairing2's [Model Context Protocol](https://modelcontextprotocol.io)
server. An MCP client (Claude Desktop, Claude Code, any other agent) can use it
to run a tournament end to end: create it, add players and teams, generate
rounds, enter results, read standings, export files, and administer users and
rating lists. Without a token it serves the public read-only tools (rating
lists, clubs, published tournaments, the legacy DWZ archive).

- **Transport**: Streamable HTTP (stateless; SSE is not exposed), implemented
  with `mcp-handler` in `src/app/api/mcp/route.ts`. Server name
  `openpairing2-mcp`, version `2.0.0`.
- **URL**: `https://<host>/api/mcp` (locally `http://localhost:3000/api/mcp`).
- **Auth**: optional personal API token, `Authorization: Bearer opk_…`.
- **Design**: `docs/plans/mcp-full-surface.md`. Code: `src/lib/mcp/` (see
  `src/lib/mcp/CLAUDE.md`) and `src/lib/api-token/`.

## Authentication

### Personal API tokens

Create a token on **`/account/tokens`** (account menu, "API tokens"). The
plaintext (`opk_` + 64 hex chars) is shown exactly once; only its sha256 hash
is stored. The page also shows a ready-made MCP client config.

| Property | Values | Effect |
|---|---|---|
| role | inherited from the owner | a token can do what its owner can do, never more |
| `scope` | `READ` (default) or `READ_WRITE` | `READ` refuses every non-GET/HEAD/OPTIONS request |
| `allowDestructive` | `false` (default) or `true`, requires `READ_WRITE` | gates irreversible routes: delete tournament / round / players / teams / stages / events / rating lists, reset, restore backup, admin user create / role change / delete / password reset, runtime settings (`PUT /api/admin/settings`: switching the admin alerts off), … (the list is `isDestructiveApiRoute()` in `src/lib/api-token/scope.ts`) |
| expiry | 30 / 90 / 365 days or never (REST: `expiresInDays` 1–365 or `null`) | expired tokens are rejected |

Other rules:

- At most 25 active tokens per user.
- A token stops working while its owner must change their password.
- PLAYER accounts may hold tokens; they reach only the `public` and `player`
  tier tools (`/api/me/**`).
- Admins list and revoke anyone's tokens from the admin user table ("API tokens" action), or via
  `GET /api/admin/users/{id}/tokens` and
  `DELETE /api/admin/users/{id}/tokens/{tokenId}`. Admin-tier targets need
  SUPER_ADMIN. Creation and revocation are written to the admin audit log
  (`API_TOKEN_CREATED`, `API_TOKEN_REVOKED`, with `by: self|admin`).
- Cookie-only routes: a token can never mint tokens, change passwords,
  impersonate or drive the NextAuth surface. Bearer requests to `/api/auth/**`,
  `POST /api/account/change-password`, `POST /api/admin/users/{id}/impersonate`
  and `POST /api/me/tokens` are refused by the proxy with
  `403 {"error":"apiTokenCookieOnly"}`.

The same token works against the whole REST API
(`curl -H "Authorization: Bearer opk_…" https://<host>/api/tournaments`):
every `require*` guard in `src/lib/auth-helpers.ts` resolves the caller through
`resolveApiSession()` (`src/lib/api-token/session.ts`).

### Status codes

| Situation | `/api/mcp` | REST routes |
|---|---|---|
| no `Authorization` header | anonymous; public tools work | 401 on protected routes |
| invalid, malformed, revoked or expired token | **HTTP 401** + `WWW-Authenticate: Bearer error="invalid_token", …` before any tool runs (never downgraded to anonymous) | 401 `apiTokenInvalid` (never falls back to a cookie) |
| tool needs a token, none sent | tool result `isError`, `structuredContent {code:"UNAUTHENTICATED", required:<tier>}` | — |
| token below the tool's tier | tool result `isError`, `structuredContent {code:"FORBIDDEN", required:<tier>}` | — |
| `READ` token on a mutating route | (same, `required:"write"`) | 403 `apiTokenReadOnly` |
| destructive route without `allowDestructive` | (same, `required:"destructive"`) | 403 `apiTokenDestructiveRequired` |
| cookie-only route | `call_api` refuses (`cookieOnly`) | 403 `apiTokenCookieOnly` |
| REST guard refuses (e.g. not your tournament) | tool result `isError` with the REST status, see [Errors](#errors) | 403 / 404 |

### Tiers

Each tool has a tier; the MCP layer checks it first for a clear refusal, and
the REST route behind the tool enforces it again (REST is the single source
of truth).

| Tier | Passes when |
|---|---|
| `public` | always |
| `player` | any valid token (PLAYER included) |
| `read` | token of an ARBITER, ADMIN or SUPER_ADMIN |
| `write` | `read` + scope `READ_WRITE` |
| `destructive` | `write` + `allowDestructive` |
| `admin` | ADMIN or SUPER_ADMIN, scope `READ_WRITE` (read-only admin tools also accept a `READ` token) |
| `super_admin` | `admin` + SUPER_ADMIN |

A tool that wraps a destructive route needs `allowDestructive` on top of its
tier (for example `delete_user`: admin + READ_WRITE + destructive). Foreign
arbiters can read every tournament but write only their own and their
collaborations, exactly as in the UI.

## Profiles

Large tool lists cost context in every conversation and some clients degrade
above ~100–150 tools, so the server exposes three nested profiles:

| Profile | Tools | `tools/list` payload | Contents |
|---|---|---|---|
| `lean` | 90 | ~85 KB | public tools, tournaments, players, rounds, tournament settings, exports and backups (create/list), escape hatch |
| `core` (default) | 154 | ~140 KB | lean + me, teams (incl. league fixtures and `postpone_team_match`), stages/subgroups/WAM groups, operations (registrations, check-in, submissions, disputes, collaborators), events, rating lists, admin jobs |
| `full` | 187 | ~166 KB | core + league season operations (`create_next_season`, `move_team`), report layouts, backup get/restore/delete, broadcast, images, user and ingest-feed administration, system status |

Select per connection with `?profile=lean|core|full`
(`https://<host>/api/mcp?profile=lean`), or set the server default with the
`MCP_TOOL_PROFILE` environment variable (default `core`; invalid values fall
back). A tool outside the selected profile is still reachable through
`call_api`.

## Tools

Tools are grouped by domain. Every authenticated tool calls the REST route(s)
in the REST column with the caller's token. Descriptions in `tools/list` say
which of the seven tournament types (SWISS, ROUND_ROBIN, WAM, KNOCKOUT,
SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM) a tool applies to; using the wrong tool for
a type returns the REST 400 unchanged (for example `enter_results` on a team
round: use `enter_board_results`).

Conventions:

- Inputs reuse the REST Zod schemas from `src/lib/validations/`.
- `get_*` / `list_*` responses are trimmed to the useful fields; pass
  `verbose: true` for the raw REST body.
- `update_*` tools for resources without a partial-update route read the
  current record, merge the given fields and save the full form (last write
  wins, like the UI). `update_tournament` sends only the given fields: the
  settings PUT keeps every field its body leaves out.
- `create_tournament` / `update_tournament` expose the ~25 common form fields;
  everything else goes in `extra` and is validated by REST.

The table below is generated from the registry by
`npx tsx scripts/mcp-tool-table.ts --write`; `src/lib/mcp/__tests__/docs-sync.test.ts`
fails when it is stale.

<!-- mcp-tool-table:start -->
Path shorthand: `T` = `/api/tournaments/{id}`, `R` = `T/rounds/{roundNumber}`, `P` = `/api/public/tournaments/{slugOrId}`. Profile is the smallest profile that lists the tool (lean ⊂ core ⊂ full).

#### Public (no token) (24)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `search_players` | public | lean | (direct) | Search the merged current DWZ/FIDE rating-list data for players by name, FIDE id, national id, or PKZ. |
| `get_player_rating_history` | public | lean | (direct) | Chronological rating-history series (DWZ + FIDE standard/rapid/blitz) for one player, identified by pkz or fideId. |
| `search_clubs` | public | lean | (direct) | Search clubs by name or club key. |
| `get_club_profile` | public | lean | (direct) | One club's profile plus its top active players by DWZ. |
| `search_legacy_tournaments` | public | lean | (direct) | Search the archived (pre-2026) Portal64 DWZ-evaluated tournaments by name, organising club (vkz), and/or finish year. |
| `get_legacy_tournament` | public | lean | (direct) | One archived tournament plus its per-player DWZ evaluations (capped at 500 rows). |
| `get_health` | public | lean | (direct) | Cheap liveness probe with row counts for the main data tables. |
| `list_public_tournaments` | public | lean | `GET /api/public/tournaments` | Search published tournaments of all seven types (filter by text, type, status, start-date range; sorted, paginated ≤60/page). |
| `get_public_tournament` | public | lean | `GET P/info.json`<br>`GET P/tournament.json` | Public overview of a published tournament (any type): metadata such as type, status, dates, time control, organizer. |
| `get_public_standings` | public | lean | `GET P/info.json`<br>`GET P/snapshot/standings`<br>`GET P/snapshot/team-standings` | Public standings of a published tournament. |
| `get_public_pairings` | public | lean | `GET P/pairings.json` | Public pairings and results of one round of a published tournament (individual boards, WAM groups, or team matches with boards). |
| `get_public_crosstable` | public | lean | `GET P/crosstable.json` | Public crosstable of a published SWISS, ROUND_ROBIN, WAM, SWISS_TEAM or RR_TEAM tournament. |
| `get_public_bracket` | public | lean | `GET P/bracket.json` | Public knockout bracket (KNOCKOUT single/double elimination, KNOCKOUT_TEAM) with every round's matches and results. |
| `get_public_players` | public | lean | `GET P/players.json` | Public participant list of a published tournament (any type): starting rank, name, title, ratings, federation, club, active flag. |
| `get_public_player` | public | lean | `GET P/players/{playerId}/player.json` | One participant of a published tournament with their round-by-round games and results. |
| `get_public_schedule` | public | lean | `GET P/schedule.json` | Per-round schedule of a published tournament (any type): round status merged with scheduled date/time. |
| `get_public_games_pgn` | public | lean | `GET P/games.pgn` | PGN text of all broadcast games of a published tournament (individual and team types), optionally one round. |
| `get_public_audit` | public | lean | `GET P/audit` | Public (redacted) audit trail of a published tournament: result changes, pairings, status changes. |
| `get_public_event` | public | lean | `GET /api/public/events/{slug}` | A public event (festival grouping several tournaments) by slug or id, with its tournaments (type, status, dates, player counts). |
| `get_arbiter_profile` | public | lean | `GET /api/public/arbiters/{slugOrId}/stats`<br>`GET /api/public/arbiters/{slugOrId}/tournaments` | Public arbiter profile by slug or id: aggregate stats (tournaments hosted, players, games, federations, years) plus one page of their published tournaments wit… |
| `get_ranking_dataset` | public | lean | `GET /api/public/players/rankings.json`<br>`GET /api/public/players/talents.json`<br>`GET /api/public/players/talent-index.json`<br>`GET /api/public/players/milestones.json`<br>`GET /api/public/players/movers.json`<br>`GET /api/public/players/percentile-map.json`<br>`GET /api/public/players/perf-gap.json`<br>`GET /api/public/clubs/talent-pipeline.json` | Public rating-list leaderboards: rankings (DWZ/FIDE top lists), talents, talent_index (age-adjusted), milestones, movers, percentile_map, perf_gap, club_talent… |
| `list_public_clubs` | public | lean | `GET /api/public/clubs` | Public club directory: filter by name, postcode prefix or city; sort by members or average rating; paginated (≤100 per page). |
| `get_public_feed` | public | lean | `GET /api/public/stats`<br>`GET /api/public/activity`<br>`GET /api/public/highlights`<br>`GET /api/public/leaderboards`<br>`GET /api/public/live-standings` | Site-wide public feeds: stats (platform totals), activity (recent tournaments/results), highlights, leaderboards, live_standings (tournaments in progress). |
| `get_legacy_player` | public | lean | `GET /api/public/dwz-archive/players/{pkz}` | Historical DWZ archive person by PKZ: master data, full per-tournament DWZ evaluation career, club-membership periods and archived game count. |

#### Me (any token) (9)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `whoami` | player | lean | (direct) | Identity behind the API token of this MCP session: user id, email, role, token scope (READ/READ_WRITE) and whether destructive actions are allowed. |
| `get_my_profile` | player | core | `GET /api/me/profile` | The token owner's account and public arbiter-profile settings: name, email, public slug, profile enabled, arbiter title/federation, bio, avatar/banner, accent… |
| `update_my_profile` | player | core | `PATCH /api/me/profile` | Partially update the token owner's public profile (only the fields given; null clears). |
| `list_my_aliases` | player | core | `GET /api/me/aliases` | Arbiter-name aliases the token owner has claimed (historical tournaments credited to their public arbiter profile). |
| `suggest_aliases` | read | core | `GET /api/me/aliases/suggest` | Up to 10 unclaimed arbiter-name aliases that fuzzily match the token owner's name. |
| `claim_alias` | write | core | `POST /api/me/aliases` | Claim an arbiter-name alias (by aliasId from suggest_aliases, or by rawName) so its historical tournaments count on the owner's public profile. |
| `remove_alias` | player | core | `DELETE /api/me/aliases/{id}` | Unclaim one of the token owner's arbiter aliases (the alias itself is kept, only the link to the user is removed). |
| `list_my_tokens` | player | core | `GET /api/me/tokens` | The token owner's personal API tokens (name, prefix, scope, destructive flag, status, expiry, last use). |
| `revoke_my_token` | player | core | `DELETE /api/me/tokens/{id}` | Revoke one of the owner's API tokens (idempotent). |

#### Tournaments (21)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_tournaments` | read | lean | `GET /api/tournaments` | Paginated tournaments the token owner can see: id, name, slug, type, status, dates, rounds, player count, access (OWNER/FULL/OPERATIONS/READ_ONLY). |
| `get_tournament` | read | lean | `GET T` | One tournament's settings plus player/team counts, rounds (number + status) and tiebreak order. |
| `create_tournament` | write | lean | `POST /api/tournaments` | Create a tournament of any of the seven types. |
| `update_tournament` | write | lean | `PUT T` | Change tournament settings: PUTs only the given fields (plus `extra`); the rest keep their stored values; cross-field rules are checked on the merged record. |
| `set_tournament_status` | write | lean | `PUT T` | Manually mark a tournament COMPLETED (finished) or reopen it as IN_PROGRESS, independent of round completion. |
| `convert_tournament_type` | write | lean | `PUT T` | Convert to targetType of the same family (all seven types). |
| `auto_assign_groups` | write | lean | `PUT T` | ROUND_ROBIN with rrMode scheveningen only (any other tournament: 400 AUTO_ASSIGN_GROUPS_NOT_SCHEVENINGEN): split the active players by rating into group A (top… |
| `delete_tournament` | destructive | lean | `DELETE T` | Permanently delete a tournament with all players, rounds, results, backups and images (owner only, irreversible). |
| `copy_tournament` | write | lean | `POST T/copy` | New tournament with the same settings, players, teams, configs. |
| `split_tournament` | write | lean | `POST T/split` | Create one new tournament per player group (splitBy=group) or per category (splitBy=category), copying settings and the matching players. |
| `reset_tournament` | destructive | lean | `POST T/reset` | Delete every round, pairing and result plus registrations, check-ins, forbidden pairs and portal links; status back to SETUP, players and settings kept. |
| `import_tournament_backup` | write | lean | `POST /api/tournaments/import` | Create a NEW tournament (named '<name> (Imported)', new slug) from an OpenPairing backup JSON (as returned by export_backup): settings, players, teams, stages,… |
| `import_tournament_from_url` | write | lean | `POST /api/tournaments/import-url` | Fetch a TRF16 file from a public URL (allowlisted hosts, size/time capped) and create a new SWISS or ROUND_ROBIN tournament with its players, rounds and result… |
| `import_tournament_file` | write | lean | `POST /api/tournaments/trf-import`<br>`POST /api/tournaments/swi-import`<br>`POST /api/tournaments/swt-import` | Create a tournament with players, rounds and results from a FIDE TRF16 (format=trf), SWI-XML (swi) or SwissChess .SWT (swt, contentBase64 only) file. |
| `update_tournament_from_swt` | destructive | lean | `POST T/swt-import` | DESTRUCTIVE: make the tournament the mirror of its SwissChess .SWT file: players matched one-to-one (FIDE id, PKZ, ZPS-member, name+birth, unique name; never g… |
| `get_tournament_checklist` | read | lean | `GET T/checklist` | Arbiter control sheet: per active player the score, colour history (W/B/bye per round), opponents with results, and float status (up/down) — the classic Swiss… |
| `get_impact_summary` | read | lean | `GET T/impact-summary` | Counts of what delete/reset would remove: players (active), teams, rounds, pairings, entered results, team pairings, registrations, backups, plus publicSlug (n… |
| `get_opponent_history` | read | lean | `GET T/opponent-history` | Who has already met whom (color-agnostic; byes excluded), per player id, for rematch checks while editing pairings. |
| `get_audit_log` | read | lean | `GET T/audit` | Full (unredacted) audit trail of a tournament: settings changes, pairings, results, status changes, with actor. |
| `attach_tournament_to_event` | write | lean | `PUT T/event` | Attach the tournament to an event (eventId from list_events) or detach it (eventId null). |
| `issue_walkin_slips` | write | lean | `POST T/walkin-slips` | Issue printable walk-in portal slips (login link + 6-digit claim code) for every active player. |

#### Players (15)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_players` | read | lean | `GET T/players` | All players of a tournament (any of the 7 types; team players included) by starting rank, trimmed to id/rank/name/title/ratings/club/group/subgroup/active/rema… |
| `add_player` | write | lean | `POST T/players` | Add one player at the next starting rank. |
| `add_players_bulk` | write | lean | `POST T/players/bulk` | Add many players in one call (same fields as add_player, appended in the given order). |
| `update_player` | write | lean | `GET T/players`<br>`PUT T/players/{playerId}` | Edit a player: only the given fields change (reads the player, merges, PUTs the full form; last write wins). |
| `patch_player` | write | lean | `PATCH T/players/{playerId}` | Quick-edit one player: active (withdraw/reinstate for future rounds), group, subgroupId (null unassigns). |
| `remove_player` | destructive | lean | `DELETE T/players/{playerId}` | Permanently delete one player. |
| `remove_all_players` | destructive | lean | `DELETE T/players` | Permanently delete EVERY player of the tournament. |
| `set_all_players_active` | write | lean | `PATCH T/players/bulk-active` | Set active = true/false on every player of the tournament (decides who is paired next). |
| `set_seeding` | write | lean | `PATCH T/players/seeding` | KNOCKOUT / KNOCKOUT_TEAM with koSeedingMethod MANUAL only: set the full seeding order (player ids, seed 1 first). |
| `resort_players` | write | lean | `POST T/players/resort` | Re-number starting ranks by rating → FIDE title → name (RATING) or randomly (RANDOM); confirmSlug = publicSlug once rounds exist. |
| `move_players` | write | lean | `POST T/players/move` | Move players into another tournament of the same event, any time. |
| `set_player_missed_rounds` | write | lean | `PUT T/players/{playerId}/missed-rounds` | Add, change or remove (result null) the byes of a late entrant in completed rounds it missed: ZERO_POINT_BYE, HALF_POINT_BYE or BYE. |
| `update_ratings_from_list` | write | lean | `POST T/players/update-ratings` | Refresh live player ratings (DWZ or FIDE) from an imported rating list (ratingListId from list_rating_lists). |
| `reset_rating_snapshot` | destructive | lean | `POST T/players/reset-rating-snapshot` | Clear every player's frozen start rating so it is re-captured when round 1 is generated. |
| `get_player_dwz_history` | read | lean | `GET T/players/{playerId}/dwz-history` | DWZ rating history of one tournament player from the DSB rating database (404 when the player is unknown). |

#### Rounds, pairings, results, standings (17)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `generate_round` | write | lean | `POST T/rounds` | Pair the next round. |
| `preview_round` | write | lean | `POST T/rounds` | Dry run of generate_round for all seven types: the round(s) that would be created (boards, colours, byes, team matches, bracket slots; a ROUND_ROBIN / RR_TEAM… |
| `get_round` | read | lean | `GET R` | One round with its pairings. |
| `enter_results` | write | lean | `PATCH R` | Individual types (SWISS, ROUND_ROBIN, WAM, KNOCKOUT): set game results by pairingId (KNOCKOUT multi-game matches have several pairings per slot). |
| `enter_board_results` | write | lean | `PATCH R` | Team types only (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM): set board results by boardPairingId (from get_round matches[].boards[]); match scores are recomputed. |
| `set_board_lineup` | write | lean | `PATCH R` | Team types only (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM): change which team members play on which board of a match (white/black player per boardPairingId). |
| `fill_round_random` | write | lean | `POST R/fill-random` | TEST COPIES ONLY (copy_tournament test=true): fill the round's open games with seeded random results (all seven types; knockout matches never level unless avoi… |
| `reopen_round` | write | lean | `PATCH R` | Reopen a COMPLETED round (status → IN_PROGRESS) to correct a result; later rounds are untouched and the round re-locks once all results are in. |
| `delete_round` | destructive | lean | `DELETE R` | Delete a round (auto-backup first). |
| `edit_pairings` | write | lean | `PATCH R/pairings` | Manually update, delete and add pairings of a PAIRED or IN_PROGRESS round in one batch (blackPlayerId null = bye); a game with a result stays as it is (409 PAI… |
| `swap_colors` | write | lean | `POST R/pairings/swap-colors` | Swap white/black of one or more games of a PAIRED or IN_PROGRESS round. |
| `regenerate_round` | write | lean | `POST R/regenerate` | Re-pair a PAIRED round that has no results yet with the Swiss engine (e.g. |
| `get_round_exclusions` | read | lean | `GET R/exclusions` | Player ids excluded from pairing in a round (approved bye requests / arbiter exclusions: playerIds) and players' bye requests still awaiting the arbiter (pendi… |
| `set_round_exclusions` | write | lean | `PUT R/exclusions` | Replace the arbiter's list of players excluded from pairing in a round (empty list clears). |
| `resolve_tied_match` | write | lean | `POST R/resolve-tied-match` | KNOCKOUT and KNOCKOUT_TEAM only: declare the winner of a tied match slot (slotNumber = koBracketSlot from get_round) so the bracket can advance. |
| `set_starting_position` | write | lean | `PUT R/starting-position` | Chess960 tournaments (any type): override the starting position of a round, or of one game (pairingId / boardPairingId), with exactly one of sp (0-959), fen or… |
| `get_standings` | read | lean | `GET T/standings` | Standings of any of the 7 types (individual rows, team match/game points, WAM groups, grouped round-robin stages one table per group, KNOCKOUT entries), option… |

#### Teams (11)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_teams` | read | core | `GET T/teams` | Teams of a SWISS_TEAM, RR_TEAM or KNOCKOUT_TEAM tournament by starting rank, each with its members (board order, player id/name/ratings). |
| `create_team` | write | core | `POST T/teams` | Create a team (name, optional shortName) at the next starting rank. |
| `update_team` | write | core | `PATCH T/teams/{teamId}` | Rename a team or change its short name (only the given fields); active: false withdraws the team (never paired again, its played matches stay), active: true re… |
| `delete_team` | destructive | core | `DELETE T/teams/{teamId}` | Permanently delete a team (its players stay in the tournament, unassigned). |
| `set_team_members` | write | core | `PUT T/teams/{teamId}/members` | Replace a team's roster and board order: members = [{playerId, boardNumber}], board numbers 1..n without gaps, players of this tournament not on another team (… |
| `sort_teams` | write | core | `POST T/teams/sort` | Re-number team starting ranks: alphabetical, rating_avg (average member rating), random, or manual (order = team ids, required). |
| `list_team_registrations` | read | core | `GET T/team-registrations` | Online team registrations of a team tournament (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM), newest first, optionally filtered by status. |
| `review_team_registration` | write | core | `PATCH T/team-registrations/{registrationId}` | Approve (creates the team from the registration) or reject (optional rejectionNote) a PENDING team registration; 409 if already reviewed. |
| `list_team_fixtures` | read | core | `GET T/fixtures` | A team division's fixtures in calendar order: per match its id (teamPairingId, for postpone_team_match), round, teams, score, decided flag and facts (own sched… |
| `postpone_team_match` | write | core | `PATCH T/team-matches/{matchId}` | Director: move an open match of a team tournament (SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM) to scheduledAt as a postponement (first original date kept), or null = b… |
| `move_team` | write | full | `POST T/teams/{teamId}/move` | League seasons: move a team with its members, officials and club link to another division (targetTournamentId) of the same season, to correct the placements af… |

#### Stages, subgroups, WAM groups (16)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_stages` | read | core | `GET T/stages` | List a tournament's stage pipeline in order (index, name, pairingSystem, rounds, status, config, transitionRule, groups with slot counts). |
| `create_stage` | write | core | `POST T/stages` | Append a stage. |
| `update_stage` | write | core | `PATCH T/stages/{stageId}` | Change a stage's name, planned rounds, config (full replacement; pairingSystem fixed) or transitionRule (null clears). |
| `delete_stage` | destructive | core | `DELETE T/stages/{stageId}` | Permanently delete one stage with its groups and slot roster. |
| `reorder_stages` | write | core | `PUT T/stages/reorder` | Rewrite the stage order: orderedStageIds must be a permutation of every stage id (400 otherwise). |
| `apply_stage_preset` | destructive | core | `POST T/stages/from-preset` | Replace ALL stages (groups, slots) by a preset pipeline: SWISS_TO_KO, GROUPS_TO_KO or SWISS_TO_PLACEMENT, sized by optional registrationCount/totalRounds. |
| `preview_stage_qualifiers` | read | core | `GET T/stages/{stageId}/qualifiers` | Preview the cut of the finished current stage: qualifiers, eliminated, ties at the cut and next-stage seeding, plus the previewHash that close_stage requires. |
| `close_stage` | write | core | `POST T/stages/{stageId}/close` | Close a finished stage and seed its qualifiers into the next stage (WAM: per group). |
| `reopen_stage` | write | core | `POST T/stages/{stageId}/reopen` | Undo close_stage: drops the next stage's qualifier roster (and an inserted playoff stage), sets this stage ACTIVE again. |
| `list_subgroups` | read | core | `GET T/subgroups` | List the tournament's subgroups with their members (id, name, startingRank). |
| `create_subgroup` | write | core | `POST T/subgroups` | Create a named subgroup (individual SWISS). |
| `rename_subgroup` | write | core | `PATCH T/subgroups/{subgroupId}` | Rename a subgroup (individual SWISS). |
| `delete_subgroup` | destructive | core | `DELETE T/subgroups/{subgroupId}` | Delete a subgroup (individual SWISS); its members become unassigned. |
| `set_subgroup_members` | write | core | `PUT T/subgroups/{subgroupId}/players` | Replace a subgroup's member set (individual SWISS): listed players are assigned (moved out of any other subgroup), unlisted current members are unassigned. |
| `create_wam_groups` | write | core | `POST T/wam-groups` | WAM tournaments only, in SETUP: deal the active players into groups before generate_round: SEQUENTIAL (by strength, clubs kept apart; recommended), SERPENTINE… |
| `clear_wam_groups` | destructive | core | `DELETE T/wam-groups` | WAM: remove every player's group assignment. |

#### Settings (6)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `get_tournament_settings` | read | lean | `GET T/tiebreaks`<br>`GET T/categories`<br>`GET T/forbidden-pairs`<br>`GET T/prizes`<br>`GET T/schedule` | Read one settings section of a tournament: tiebreaks (ordered list with parameters), categories (age / rating / school-grade categories), forbidden_pairs (play… |
| `set_tournament_settings` | write | lean | `PUT T/tiebreaks`<br>`PUT T/categories`<br>`PUT T/forbidden-pairs`<br>`PUT T/prizes`<br>`PUT T/schedule` | Replace one settings section (the whole list; omitted entries are deleted). |
| `list_report_layouts` | read | full | `GET T/report-layouts` | Saved print/report column layouts of a tournament (columns, font, lines per page, default flag), optionally for one reportType (e.g. |
| `create_report_layout` | write | full | `POST T/report-layouts` | Save a print/report column layout for one reportType (columns with key/label/visible, font size/family, lines per page). |
| `update_report_layout` | write | full | `PATCH T/report-layouts/{layoutId}` | Partially update a saved report layout (only the given fields: name, columns, font, lines per page, isDefault). |
| `delete_report_layout` | write | full | `DELETE T/report-layouts/{layoutId}` | Delete a saved report layout (reports fall back to the default columns). |

#### Operations (17)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_registrations` | read | core | `GET T/registrations` | Online player registrations of a tournament, newest first, optionally filtered by status (PENDING \| APPROVED \| REJECTED), with the created player when approved. |
| `review_registration` | write | core | `PATCH T/registrations/{registrationId}` | Approve (creates the player in the tournament) or reject (optional rejectionNote) one PENDING registration. |
| `review_registrations_bulk` | write | core | `POST T/registrations/bulk` | Approve (creates players) or reject many registrations at once by id. |
| `list_check_ins` | read | core | `GET T/check-ins` | Check-in status of every active player (checkedIn, method, time) with totals. |
| `check_in_player` | write | core | `POST T/check-ins/manual` | Manually check a player in (method MANUAL; idempotent, an existing check-in is kept). |
| `mark_absent_players` | write | core | `POST T/check-ins/mark-absent` | Set every active player without a check-in to inactive so they are not paired. |
| `list_result_submissions` | read | core | `GET T/result-submissions` | Results submitted by players (portal/kiosk), newest first, optionally for one round, with pairing and players. |
| `review_result_submission` | write | core | `PATCH T/result-submissions/{submissionId}` | APPROVE writes the player-claimed result to the pairing; OVERRIDE writes `result` instead. |
| `list_disputes` | read | core | `GET T/disputes` | Result disputes raised by players, newest first, optionally by status (PENDING \| RESOLVED \| REJECTED): claimed vs current result, reason, round/board, players. |
| `resolve_dispute` | write | core | `PATCH T/disputes/{disputeId}` | Close a result dispute with a resolution note. |
| `create_invite_token` | write | core | `POST T/invite-token` | Create or rotate the tournament's registration invite token (returns { registrationToken }). |
| `revoke_invite_token` | write | core | `DELETE T/invite-token` | Remove the registration invite token so existing invite links stop working. |
| `list_collaborators` | read | core | `GET T/collaborators` | Co-arbiters of a tournament: collaborator id, user (id, name, email) and permission (FULL \| OPERATIONS). |
| `add_collaborator` | write | core | `POST T/collaborators` | Add an arbiter/admin account (userId from search_users) as co-arbiter with FULL or OPERATIONS permission. |
| `update_collaborator` | write | core | `PUT T/collaborators/{collaboratorId}` | Change a co-arbiter's permission (FULL \| OPERATIONS). |
| `remove_collaborator` | write | core | `DELETE T/collaborators/{collaboratorId}` | Remove a co-arbiter from the tournament (owner, or the collaborator removing themself). |
| `search_users` | read | core | `GET /api/users/search` | Find arbiter/admin accounts by name or e-mail (case-insensitive) to pass to add_collaborator. |

#### Exports and backups (12)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `export_trf` | read | lean | `GET T/export/trf` | FIDE TRF16 file (text) for SWISS and ROUND_ROBIN tournaments (other types → 400). |
| `export_dwz_xml` | read | lean | `GET T/export/dwz` | DSB DWZ rating report XML (text) of all completed rounds, individual and team types (KO tiebreak playoffs excluded). |
| `export_swt` | read | lean | `GET T/export/swt` | SwissChess .SWT file of an individual or team Swiss / round-robin tournament, open round included, as an embedded binary file. |
| `export_excel` | read | lean | `GET T/export/excel` | Excel workbook (.xlsx, ≤ 4 MB) of one report (`type`, optional `round`) or several as sheets (`reports`; bulk entries of pairings/results/standings* need a `ro… |
| `export_rating_report` | read | lean | `GET T/export/rating-report` | FIDE rating report workbook (.xlsx, embedded file ≤ 4 MB) with the rated games of the tournament, for submission to the rating officer. |
| `export_backup` | read | lean | `GET T/export/backup` | Full tournament backup JSON built now (players, teams, stages, rounds, pairings, configs), any tournament type. |
| `list_backups` | read | lean | `GET T/backups` | Stored backups of a tournament, newest first: id, trigger (MANUAL, automatic before rounds/restores, …), roundNumber, createdAt. |
| `create_backup` | write | lean | `POST T/backups` | Store a MANUAL backup of the tournament's current state (any type) and return its id/createdAt. |
| `get_backup` | read | full | `GET T/backups/{backupId}` | Payload of one stored backup (full tournament JSON). |
| `restore_backup` | destructive | full | `POST T/backups/{backupId}` | DESTRUCTIVE: replace ALL current tournament data (players, teams, stages, rounds, results, configs) with a stored backup. |
| `delete_backup` | destructive | full | `DELETE T/backups/{backupId}` | DESTRUCTIVE: permanently delete one stored backup. |
| `restore_from_payload` | destructive | full | `POST T/restore` | DESTRUCTIVE: replace ALL tournament data with a backup payload (export_backup / get_backup JSON, as `backup`). |

#### Broadcast (8)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_broadcast_sources` | read | full | `GET T/broadcast/sources` | Live-broadcast sources of a tournament (PGN_URL polling, LIVECHESS, PGN_UPLOAD): kind, status (ACTIVE/PAUSED/ERROR), url, pollSeconds, round scope, board mappi… |
| `create_broadcast_source` | write | full | `POST T/broadcast/sources` | Add a broadcast source: PGN_URL (http(s) URL polled every pollSeconds) or LIVECHESS (ws:// address or host:port; the response carries the venue-relay ingest to… |
| `update_broadcast_source` | write | full | `PATCH T/broadcast/sources/{sourceId}` | Change a broadcast source (only the given fields): url, pollSeconds, roundId, boardMapping {offset, manual}, suggestResults, or status ACTIVE/PAUSED to resume/… |
| `delete_broadcast_source` | destructive | full | `DELETE T/broadcast/sources/{sourceId}` | DESTRUCTIVE: delete a broadcast source together with all games ingested from it. |
| `list_broadcast_games` | read | full | `GET T/broadcast/games` | Ingested broadcast games (optionally for one round by its round id): status (UNMATCHED/LIVE/FINISHED), moves, result tag, venue board, clocks, White/Black name… |
| `match_broadcast_game` | write | full | `POST T/broadcast/games/{gameId}/match` | Link an ingested game to a pairing of the same round: pairingId (individual types) or boardPairingId (team types), never both; both null clears the link. |
| `test_broadcast_connection` | write | full | `POST T/broadcast/test-connection` | Try to reach a DGT LiveChess address (ws(s):// URL or host:port, 5 s timeout) without saving anything; returns the connection result. |
| `upload_broadcast_pgn` | write | full | `POST T/broadcast/upload` | Ingest PGN text (one or more games, ≤ 2 MB) into the tournament's PGN_UPLOAD source (created on first upload). |

#### Images (3)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_tournament_images` | read | full | `GET T/images` | All images of a tournament incl. |
| `moderate_tournament_image` | write | full | `PATCH T/images/{imageId}` | Approve/reject an image (status), set caption or sortOrder, or promote to BANNER (an approved banner replaces the previous one, which is deleted). |
| `delete_tournament_image` | destructive | full | `DELETE T/images/{imageId}` | DESTRUCTIVE: delete an image row and both stored files (full + thumbnail). |

#### Events (7)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_events` | read | core | `GET /api/events` | Events (groups of tournaments under one public page) the token owner created; admins see all. |
| `get_event` | read | core | `GET /api/events/{id}` | One event with all its fields and its tournaments (id, name, type, status, slug, dates, player count). |
| `create_event` | write | core | `POST /api/events` | Create an event that groups tournaments of any type under one public page. |
| `update_event` | write | core | `GET /api/events/{id}`<br>`PUT /api/events/{id}` | Change an event: reads the current event, merges only the given fields and saves the full form (an empty string clears a text field). |
| `delete_event` | destructive | core | `DELETE /api/events/{id}` | Permanently delete an event. |
| `list_event_eligible_tournaments` | read | core | `GET /api/events/{id}/eligible-tournaments` | Tournaments (id, name, current eventId) that can be attached to this event: the owner's tournaments (admins: all) that are standalone or in another event, up t… |
| `create_next_season` | write | full | `POST /api/league/seasons/{id}/rollover` | League seasons (SVW WTO § 11): previews by default (nothing written) the promotion / relegation plan per division with refusals; resend with preview: false to… |

#### Rating lists (4)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_rating_lists` | player | core | `GET /api/rating-lists` | Imported rating lists (id, type DWZ / FIDE_STANDARD / FIDE_RAPID / FIDE_BLITZ / NATIONAL, validity period, import date, player count), newest first. |
| `search_rating_list` | player | core | `GET /api/rating-lists/search` | Arbiter rating lookup (DWZ / FIDE) across all non-empty imported rating lists, e.g. |
| `import_fide_rating_list` | write | core | `POST /api/rating-lists` | Download the current FIDE rating list (standard, rapid or blitz) from fide.com and import it, replacing the stored list of that type for the same period, then… |
| `delete_rating_list` | destructive | core | `DELETE /api/rating-lists/{id}` | Permanently delete an imported rating list and all its entries (tournament players keep their copied ratings). |

#### Admin (15)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_users` | admin | full | `GET /api/admin/users` | All user accounts (id, email, name, role, isSystemAdmin, createdAt), oldest first. |
| `create_user` | admin | full | `POST /api/admin/users` | Create an account with a random temporary password (returned once as `tempPassword`; the user must change it at first login). |
| `update_user` | admin | full | `PATCH /api/admin/users/{id}` | Change a user's name and/or role. |
| `delete_user` | admin | full | `DELETE /api/admin/users/{id}` | DESTRUCTIVE: delete a user account. |
| `reset_user_password` | admin | full | `POST /api/admin/users/{id}/reset-password` | DESTRUCTIVE: start a password reset for another user: e-mails a reset link, or returns it as `fallbackUrl` when SMTP is not configured. |
| `list_jobs` | admin | core | `GET /api/admin/jobs` | Recent background job runs, newest first (kind, trigger MANUAL/CRON, status RUNNING/SUCCESS/FAILED, start/finish, error, metadata, who triggered). |
| `get_job` | admin | core | `GET /api/admin/jobs/{id}` | One job run with the tail of its output (live buffer while RUNNING). |
| `run_admin_job` | admin | core | `POST /api/admin/jobs/dwz-sync`<br>`POST /api/admin/jobs/fide-sync`<br>`POST /api/admin/jobs/db-backup`<br>`POST /api/admin/clubs/refresh`<br>`POST /api/admin/rankings/refresh`<br>`POST /api/admin/milestones/backfill`<br>`POST /api/admin/percentiles/backfill` | Start an admin job: dwz-sync, fide-sync (options.fideSync.type), db-backup (background, 202 {id} → get_job); clubs-refresh, rankings-refresh, milestones-backfi… |
| `purge_backups` | super_admin | full | `POST /api/admin/jobs/backup-purge` | Start the backup-purge job that deletes old database backups according to the retention policy (background, 202 {id} → get_job). |
| `get_system_status` | super_admin | full | `GET /api/admin/system` | System health for SUPER_ADMIN: database connectivity, last migration, latest DWZ-sync / DB-backup / backup-purge runs, and which configuration variables are se… |
| `list_ingest_feeds` | super_admin | full | `GET /api/admin/ingest-feeds` | External tournament ingest feeds the cron polls (TRF_URL, LICHESS, CHESS_RESULTS, OPENPAIRING_JSON): source, ref, mode, status, interval, publish/rated flags,… |
| `create_ingest_feed` | super_admin | full | `POST /api/admin/ingest-feeds` | Add an ingest feed: source + ref (tournament URL / Lichess id for SINGLE, team id for ENUMERATE). |
| `update_ingest_feed` | super_admin | full | `PATCH /api/admin/ingest-feeds/{id}` | Change an ingest feed. |
| `delete_ingest_feed` | super_admin | full | `DELETE /api/admin/ingest-feeds/{id}` | DESTRUCTIVE: delete an ingest feed (already ingested tournaments stay). |
| `sync_ingest_feed` | super_admin | full | `POST /api/admin/ingest-feeds/{id}/sync` | Run one ingest feed now as a background job (202 { jobId }; follow with get_job). |

#### Escape hatch (2)

| Tool | Tier | Profile | REST | Description |
|---|---|---|---|---|
| `list_api_routes` | public | lean | (direct) | List the OpenPairing REST routes callable through call_api: method, path template, required tier, destructive flag, body/query description and the curated tool… |
| `call_api` | public | lean | any catalogue route | Call any catalogued OpenPairing REST route (see list_api_routes) with your token. |
<!-- mcp-tool-table:end -->

## Escape hatch: `list_api_routes` and `call_api`

Every REST route is either in the catalogue (`src/lib/mcp/api-catalog.ts`,
229 method/path pairs, 24 of them destructive) or explicitly excluded
(`EXCLUDED_ROUTES`). A completeness test walks every `route.ts` and fails when
a route is in neither list.

- **`list_api_routes {group?, method?, search?, includeSchemas?}`** (public)
  returns compact catalogue rows: method, path template, tier, destructive
  flag, response kind, query parameters, curated tools. With
  `includeSchemas: true` each row carries the JSON Schema of its body, but only
  when at most 30 routes match. The same list is the `openpairing://api-catalog`
  resource.
- **`call_api {method, path, query?, body?, files?, accept?}`** (public tier;
  the route's own tier applies per call) calls one catalogue route. `path` is
  concrete (`/api/tournaments/abc/rounds/2`), without a query string. `files`
  sends multipart (≤ 8 MB). `accept: "file"` returns a successful JSON or text
  body as an attached file (large backups, CSV).

Gate order of `call_api`:

1. `path` must start with `/api/` and contain no `?` / `#` → else `invalidPath`.
2. Cookie-only route → `cookieOnly`.
3. Resolve against the catalogue (App Router precedence: static > dynamic >
   catch-all segment by segment, then method) → `unknownRoute`,
   `excludedRoute` (with the reason) or `methodNotAllowed`.
4. `requireTier(route.tier)`.
5. Destructive route → additionally `requireTier("destructive")`.
6. Body on a GET → `invalidBody`.
7. Loopback call; the REST result is mapped like any tool result.

Thirty-four catalogue routes have no curated tool and are reachable only
through `call_api` (for example `GET T/report-layouts/{layoutId}`,
the late-entry and missed-rounds reads, `GET T/rounds/next/readiness`,
`POST T/check-ins/scan`, image and description uploads,
`GET|DELETE /api/admin/users/{id}/tokens[/{tokenId}]`, the remaining public
snapshot, club and DWZ-archive routes).

### Exclusions

Never curated, and `call_api` refuses them:

| Reason | Routes |
|---|---|
| `auth-bootstrap` | NextAuth, register, forgot/reset password, e-mail link, `account/change-password`, `account/players/{profileKey}/split`, `POST /api/me/tokens` |
| `impersonation` | `admin/users/{id}/impersonate`, `auth/end-impersonation` |
| `internal` | `internal/*` server-to-server routes |
| `self` | `/api/mcp` itself, `/api/health` (use `get_health`) |
| `ingest-token` | `T/broadcast/ingest` (authenticated by the source's ingest token) |
| `browser-asset` | `*.ics`, `*.rss`, iCal, check-in QR, `report.pdf`, `badge.svg`, image file streams |
| `sse` | `admin/jobs/{id}/stream` (use `get_job` for the output tail) |
| `portal-cookie` | player self-service authenticated by the portal cookie or an e-mail token: withdraw, byes, check-in, result submit/confirm/dispute, kiosk submit, accept rules, magic link, registration, profile claim/erase/export, e-mail preferences |
| `push-device` | `P/push/follows`, `P/push/follows/query` (anonymous web push follows keyed by the device's push subscription) |
| `duplicate` | `rating-lists/dwz-sync`, `rating-lists/fide-sync` (use `run_admin_job`) |

## Resources

| URI | Tier | Content |
|---|---|---|
| `players://{pkz}` | public | a player's merged DWZ + FIDE rating history |
| `clubs://{clubKey}` | public | a club's profile and top players |
| `tournaments://{id}` | read | same as `get_tournament` |
| `tournaments://{id}/standings` | read | same as `get_standings` |
| `tournaments://{id}/rounds/{n}` | read | same as `get_round` |
| `tournaments://{id}/players` | read | same as `list_players` |
| `openpairing://api-catalog` | public | the REST catalogue behind `call_api` |

The tournament resources run the curated tool handlers, so access control and
response shape are identical to the tools.

## Prompts

| Prompt | Arguments | What it does |
|---|---|---|
| `run_next_round` | `tournamentId` | checks the tournament is ready, generates the next round, reports the pairings |
| `enter_results_from_sheet` | `tournamentId`, `round`, `sheet` | parses a pasted result sheet and enters it after confirmation |
| `tournament_health_check` | `tournamentId` | audits missing results, open disputes, pending submissions and setup problems |
| `setup_tournament_from_brief` | `brief` | creates and configures a tournament from a free-text brief |
| `close_stage_and_advance` | `tournamentId`, `stageId?` | previews qualifiers, closes the active stage, starts the next one |

## Errors

A failing REST call becomes a tool result with `isError: true`, a text line
`HTTP <status>: <error>` (plus `Details: …` when present), and

```json
{ "structuredContent": { "status": 409, "error": "…", "code": "PARTICIPANTS_NOT_SORTED", "details": null } }
```

`error`, `code` and `details` are passed through from the REST body
(`{ error, details?, code? }`). Examples: a `publicSlug` another tournament
holds answers 409 `PUBLIC_SLUG_TAKEN` on `create_tournament` /
`update_tournament` (`POST /api/tournaments`, `PUT T`); one another event
holds answers 409 `slugAlreadyInUse` with `details.field: "publicSlug"` on
`update_event` (`PUT /api/events/{id}`) and on `create_event`
(`POST /api/events`) when it was taken after the route's probe (a new or
changed tournament or event `publicSlug` is words of a-z / 0-9 joined by
single hyphens, 3-80 characters, not shaped like a record id; a stored one
sent back unchanged keeps saving — decision D5.5);
`edit_pairings` (`PATCH R/pairings`) on a team tournament answers 400 — team
matches are edited with `PATCH R/team-pairings`.

The MCP dispatcher requests English messages
(`NEXT_LOCALE=en`) unless the MCP client sent a `NEXT_LOCALE` cookie or an
`Accept-Language` header naming a supported locale.

### Language of names written to the database

Some calls make the server generate names that are stored and shown on
public pages and exports: the stages of `apply_stage_preset`, the group labels
of a grouped round-robin stage (`apply_stage_preset`, `create_stage`,
`update_stage`), the playoff stage `close_stage` inserts on a `PLAYOFF` cut
tie, and the implicit stage of `create_tournament`. These do **not** follow
the English message default. The dispatcher sends a separate
`x-openpairing-name-locale` header to REST:

1. an explicit choice wins — `apply_stage_preset` takes an optional `locale`
   argument (one of the 31 supported locales);
2. otherwise the locale the MCP client sent (`NEXT_LOCALE` cookie, then
   `Accept-Language`);
3. otherwise the application default locale (German) — the names an MCP
   client without a locale always got.

Error and validation messages keep using the message locale above.
`call_api` gets the same header (rules 2 and 3). Browsers never send it, so
the web UI keeps naming data in the user's UI locale. Existing names are never
rewritten.

Tier refusals carry `structuredContent: { code: "UNAUTHENTICATED" | "FORBIDDEN", required: <tier> }`;
rate-limit refusals carry `{ code: "RATE_LIMITED", retryAfterSeconds }`.

## File results

Text exports (`export_trf`, `export_dwz_xml`, PGN) come back as text content.
Binary results (`export_excel`, `export_rating_report`, `export_swt` — a
SwissChess `.swt`, or a `.zip` with one `.swt` per group for a WAM without
`group` —, `call_api` with `accept: "file"`) are attached as an embedded resource
`openpairing://files/<name>` with a base64 `blob`, plus a text line naming the
file, type and size. The cap is **4 MB** decoded; a larger file is an error
that names the REST path to download it from directly (with the same token).
`export_backup {summary: true}` returns counts only.

`export_excel` in bulk mode (`reports: [{type, round?}, …]`): every entry of a
round-specific type (`pairings`, `results`, `standings`, `standings-2col`)
needs its `round` (the tool refuses a round-less one; single mode defaults to
the latest completed round). REST never builds less than was asked for: a
round-less round-specific entry is a 400 naming it, and so is a knockout's
standings / standings-2col / crosstable entry (as in single mode), also next
to other entries; a multi-stage pipeline gets its stage sheets instead. Like the reports page, `export_excel`
offers a report only where the page does (`src/lib/reports/availability.ts`):
player cards, norm list and IT1 only for SWISS / ROUND_ROBIN / WAM, the
progress table not for knockouts, the FIDE reports (norm list, IT1, IT3,
rating report) only for a FIDE-rated tournament. Any other type answers 400
`Report unavailable: <type>`, single and bulk.

## Rate limits

Every tool call and resource read goes through the shared, persisted limiter
(`src/lib/mcp/rate-limit.ts`):

| Caller | Bucket key | Limit |
|---|---|---|
| anonymous | `mcp:<tool>:<ip>` | 30 requests/minute |
| API token | `mcp:<tool>:token:<tokenId>` | 240 requests/minute |

Tools that dispatch to REST also hit that route's own per-IP limiter (the
client IP is forwarded); the two limits stack by design.

## Architecture

```
MCP client ──Bearer opk_…──▶ /api/mcp  (withMcpAuth, required: false)
                               │ tier gate → rate limit → tool handler
                               ▼
                    callApi()  src/lib/mcp/api-client.ts
                               │ loopback HTTP + Authorization: Bearer
                               ▼
                    src/proxy.ts (cookie-only refusal, method/path hints)
                               ▼
                    route.ts → requireAuth() → resolveApiSession()
                               ▼
                    unchanged business logic, audit, auto-backup, error shape
```

Tools do not reimplement business logic: they call the REST route handlers
over loopback HTTP with the caller's token, so auth, validation, audit,
auto-backup and the error shape are identical for UI and MCP callers. The
loopback target is `INTERNAL_API_BASE_URL`, default
`http://127.0.0.1:${PORT:-3000}`; set it only for multi-instance deploys or a
non-default listener, never to the public origin. The dispatcher forwards the
client IP as `x-forwarded-for`, sends only the `NEXT_LOCALE` cookie (never the
MCP client's cookies), refuses redirects, propagates cancellation, times out
after 55 s (the route's `maxDuration` is 60 s) and caps responses and uploads
at 8 MB. The seven DB-direct public tools (`search_players`,
`get_player_rating_history`, `search_clubs`, `get_club_profile`,
`search_legacy_tournaments`, `get_legacy_tournament`, `get_health`) and
`whoami` do not use the loopback.

Adding a REST route: add it to `src/lib/mcp/api-catalog.ts` (or
`EXCLUDED_ROUTES`), and to `isDestructiveApiRoute()` in
`src/lib/api-token/scope.ts` when it is destructive. The completeness test
fails otherwise.

## Client configuration

Public setup instructions: [`/help#mcp`](https://openpairing.org/help#mcp)
(copy-and-paste snippets in all 31 locales; source
`src/app/help/mcp-snippets.ts`).

A client that accepts remote servers in an `mcpServers` JSON file (Streamable
HTTP, e.g. Cursor), with a token:

```json
{
  "mcpServers": {
    "openpairing2": {
      "url": "https://<your-host>/api/mcp",
      "headers": { "Authorization": "Bearer opk_<your-token>" }
    }
  }
}
```

Anonymous (public tools only): drop `headers`. Smaller tool list: append
`?profile=lean` to the URL.

Claude Code:

```bash
claude mcp add --transport http openpairing2 https://<your-host>/api/mcp \
  --header "Authorization: Bearer opk_<your-token>"
```

Claude Desktop's `claude_desktop_config.json` only starts local (stdio)
servers; there, add the URL as a custom connector in the app settings
(anonymous) or use the `mcp-remote` bridge below. A stdio-only client can
bridge with `mcp-remote --header`. Pass the token
through an environment variable so it does not show up in process listings:

```json
{
  "mcpServers": {
    "openpairing2": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote", "https://<your-host>/api/mcp",
        "--header", "Authorization:${OPENPAIRING_AUTH}"
      ],
      "env": { "OPENPAIRING_AUTH": "Bearer opk_<your-token>" }
    }
  }
}
```

### Raw JSON-RPC example

```bash
curl -s https://<your-host>/api/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'Authorization: Bearer opk_<your-token>' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"whoami","arguments":{}}}'
```

The answer may arrive as plain JSON or as one SSE `data:` frame.

## History

The endpoint replaced the retired `portal64gomcp` Go service (WP5 of
`docs/plans/portal64-legacy-dwz-migration.md`). Its rating data is local
(`search_players`, `get_player_rating_history`), its archive tools are
explicitly legacy-scoped (`search_legacy_tournaments`,
`get_legacy_tournament`), and its cache/health admin tools were dropped in
favour of `get_health`.
