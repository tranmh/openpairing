# MCP full surface: every feature as an MCP tool, with arbiter/admin auth

> **Status: IMPLEMENTED (2026-11-07)** — see `docs/mcp-endpoint.md`. The "Final state" section at the end lists the counts and every deviation from this design.

## Context

`/api/mcp` exists today as a small, unauthenticated, read-only MCP server (7 tools over
DWZ players, clubs, legacy archive; `src/lib/mcp/tools.ts`). Nothing an arbiter or admin
does in the UI is reachable from an MCP client. Goal: every feature of the app is
available via MCP, for arbiters and admins too, so an LLM client (Claude Desktop, Claude
Code, other agents) can run a tournament end-to-end.

Decisions taken with the user (do not re-litigate):

| Topic | Decision |
|---|---|
| Transport | The existing in-app Streamable-HTTP endpoint (`mcp-handler` 1.1.0). No separate process. |
| Auth | Personal API tokens (Bearer), created on the account page; token inherits the user's role. Scope `READ` / `READ_WRITE`, separate `allowDestructive` flag, optional expiry, admins can list/revoke anyone's tokens. OAuth may come later; nothing here blocks it. |
| Endpoint | Same `/api/mcp` for public + authenticated tools. Tool list is static; tier is enforced per call. |
| Scope | Arbiter read+write, destructive actions, admin/super-admin, public reads, DWZ/ELO rating lists. Everything. |
| Dispatch | MCP tools reach business logic **through the existing REST route handlers** (loopback HTTP with the caller's token). No refactor of the 216 `route.ts` files, zero logic duplication. Bonus: the whole REST API becomes token-capable. |
| Tool shape | Full curated catalogue (~175 tools) **plus** generic `call_api` + `list_api_routes` escape hatch. |

Why dispatch through REST: ~95 routes write to the DB inline (result entry is an 869-line
route with four transactions; round generation in `src/lib/pairing/round-generation/*`
returns `NextResponse`). Extracting services first would be a multi-week refactor before
any coverage exists. Loopback keeps auth, validation, audit, auto-backup and error shape
identical for UI and MCP callers.

## Architecture overview

```
MCP client ──Bearer opk_…──▶ /api/mcp (withMcpAuth, required:false)
                                 │ tool call: requireTier(ctx, tool.tier) → rate limit
                                 ▼
                      callApi({method,path,body,auth})      src/lib/mcp/api-client.ts
                                 │ loopback http://127.0.0.1:3000/api/… + Authorization: Bearer
                                 ▼
                      src/proxy.ts  (adds x-openpairing-method/path hints, 403s cookie-only paths)
                                 ▼
                      route.ts → requireAuth() → resolveApiSession()   src/lib/api-token/session.ts
                                 │ Bearer? verify token, enforce scope/destructive → Session-shaped object
                                 │ no Bearer? NextAuth auth() as today
                                 ▼
                      unchanged business logic, audit, i18n error shape
```

Single enforcement point: the REST layer. The MCP `requireTier` check is only an early,
clearer refusal. `call_api` gets the same guarantees for free.

---

## Part A: API tokens, central session resolver, dispatcher

### A1. Schema + migration (`prisma/schema.prisma`)

```prisma
enum ApiTokenScope { READ  READ_WRITE }

model ApiToken {
  id               String        @id @default(cuid())
  userId           String
  user             User          @relation(fields: [userId], references: [id], onDelete: Cascade)
  name             String
  tokenHash        String        @unique      // sha256 hex; plaintext never stored
  tokenPrefix      String                     // "opk_a1b2c3" for display
  scope            ApiTokenScope @default(READ)
  allowDestructive Boolean       @default(false)
  expiresAt        DateTime?
  lastUsedAt       DateTime?
  revokedAt        DateTime?
  createdAt        DateTime      @default(now())
  @@index([userId, revokedAt])
  @@index([expiresAt])
}
```

Add `apiTokens ApiToken[]` to `User`; add `API_TOKEN_CREATED`, `API_TOKEN_REVOKED` to
`enum AdminAuditEventType`. Migration name: `add_api_tokens`.

**Production-data impact ritual**
1. Survives: every existing row/column untouched; purely additive.
2. Changes: none backfilled; `ApiToken` starts empty.
3. Locks: `CREATE TABLE` / `CREATE TYPE` take no lock on existing tables; `ALTER TYPE … ADD VALUE` holds a millisecond catalog lock. No `ALTER TABLE "User"` (FK lives on `ApiToken`).
4. Rollback: `DROP TABLE "ApiToken"; DROP TYPE "ApiTokenScope";` then `prisma migrate resolve --rolled-back add_api_tokens`. The two enum values stay (harmless, unused). Forward-fix preferred.

### A2. Token library: `src/lib/api-token/` (new)

- `token.ts` (pure): `API_TOKEN_PREFIX = "opk_"`, regex `/^opk_[0-9a-f]{64}$/`, `generateApiToken() → {plaintext, hash, prefix}` (32 random bytes hex, sha256; copy of `src/lib/broadcast/ingest-token.ts`), `hashApiToken`, `looksLikeApiToken`, `tokenStatus(row, now)`, `MAX_ACTIVE_TOKENS_PER_USER = 25`, `MAX_EXPIRY_DAYS = 365`.
- `scope.ts` (pure, the single source of truth for route classification; also consumed by the MCP catalogue):
  - `isMutatingMethod(method)` — anything but GET/HEAD/OPTIONS.
  - `isCookieOnlyApiRoute(method, path)` — `/api/auth/**`, `POST /api/account/change-password`, `POST /api/admin/users/:id/impersonate`, `POST /api/me/tokens` (a token must never mint tokens, rotate passwords, or impersonate).
  - `isDestructiveApiRoute(method, path)` — irreversible data loss or credential effects:
    `DELETE T`, `POST T/reset`, `POST T/restore`, `POST|DELETE T/backups/:id`, `DELETE T/rounds/:n`,
    `DELETE T/players` + `DELETE T/players/:id`, `POST T/players/reset-rating-snapshot`,
    `DELETE T/teams/:id`, `DELETE T/stages/:id`, `POST T/stages/from-preset` (replaces all stages),
    `DELETE T/subgroups/:id`, `DELETE T/wam-groups`, `DELETE T/images/:id`, `DELETE T/broadcast/sources/:id`,
    `DELETE /api/events/:id`, `DELETE /api/rating-lists/:id`,
    `POST /api/admin/users`, `PATCH /api/admin/users/:id`, `DELETE /api/admin/users/:id`, `POST /api/admin/users/:id/reset-password`, `DELETE /api/admin/ingest-feeds/:id`,
    `POST /api/admin/jobs/backup-purge`, `POST /api/account/players/:key/split`.
    Explicitly **write, not destructive**: `regenerate` (PAIRED rounds only, no results lost, auto-backup), `reopen` round/stage, `convert_type`, collaborators, invite-token rotation, report-layout delete, me/aliases, profile erase (scheduled, cancellable).
  - `classifyApiRequest(method, path) → {mutating, destructive, cookieOnly}`; header constants `x-openpairing-method`, `x-openpairing-path`.
- `verify.ts` (DB): `verifyApiToken(plaintext)` → regex gate → `findUnique({tokenHash})` with user → null if revoked / expired / `user.mustChangePassword` / user missing. `touchApiToken(id)` throttled to one write per 5 min, fire-and-forget. Never log tokens.
- `session.ts` (the choke point):
  ```ts
  export type ResolvedSession =
    | { kind: "session"; session: Session; authKind: "cookie" | "token"; apiToken?: { id; scope; allowDestructive } }
    | { kind: "anonymous" }
    | { kind: "denied"; status: 401 | 403; errorKey: "apiTokenInvalid" | "apiTokenReadOnly" | "apiTokenDestructiveRequired" | "apiTokenCookieOnly" };
  export async function resolveApiSession(): Promise<ResolvedSession>
  export async function requireCookieSession(): Promise<Session | null>   // grep-able intent for cookie-only routes
  ```
  Reads `Authorization` via `next/headers` `headers()` (try/catch: outside request scope → fall back to `auth()`). No Bearer → `auth()` as today. Bearer present but invalid → **denied, never falls back to cookie**. Valid → read the proxy hint headers (missing → 401, conservative), `classifyApiRequest`, enforce cookie-only (403), READ scope on mutating (403), destructive without flag (403), then build a `Session`-shaped object `{ user: {id, email, name, role, mustChangePassword:false}, expires }` with **no** `impersonatedBy`.

### A3. `src/lib/auth-helpers.ts` + direct `auth()` call sites

- `requireAuth()`: replace `await auth()` with `resolveApiSession()`; map `denied` to `NextResponse.json({error: te(errorKey)}, {status})`. Add `authKind` + `apiToken` to the success shape (additive). All of `requireAdmin / requireSuperAdmin / requireArbiterOrAdmin / requireTournamentAccess / requireTournamentReadAccess / requireEventAccess` inherit token support with this one edit.
- Switch to `requireAuth()`: `public/profile/[key]/export`, `public/profile/[key]/erase` (POST+DELETE), `account/players/[profileKey]/split`.
- **Must fix**: `admin/users/[id]/reset-password/route.ts:34` does a second `auth()` for its self-reset guard; with a token that is null and the guard silently passes. Use `authResult.user.id` instead.
- Stay cookie-only (switch to `requireCookieSession()` for clarity): `account/change-password`, `auth/end-impersonation`. `admin/users/[id]/impersonate` additionally checks `authKind === "token"` → 403 (defence in depth behind the proxy rule).
- Unchanged: `src/lib/current-user.ts`, `tournament-access.ts`, `public/chrome-data.ts`, dashboard pages, navbar (browser-only surfaces).
- Side fix found during survey: `GET T/players/[playerId]/dwz-history` has **no auth guard**; add `requireTournamentReadAccess`.

### A4. `src/proxy.ts`

After the scanner-probe 404, before the force-change block: if the request carries a Bearer header and `isCookieOnlyApiRoute(method, pathname)` → 403 `{error:"apiTokenCookieOnly"}`. At the end, delete any client-supplied copies and set `x-openpairing-method` / `x-openpairing-path` on every request. No DB access in the proxy. Pure decision function `decideProxyApiTokenAction(method, pathname, hasBearer)` lives in `scope.ts` for unit tests. Note: the proxy already runs for `/api/mcp` and for the loopback requests, so hints are always present on the REST side.

### A5. MCP auth wiring

- `src/lib/mcp/auth.ts`: `verifyMcpBearer(req, bearer?)` → no bearer → `undefined` (public tools keep working); invalid → **throw** (mcp-handler → 401 + `WWW-Authenticate`); valid → `AuthInfo { token, clientId: tokenId, scopes: ["read"|"write"|"destructive"…], expiresAt(sec), extra }`.
- Pinned contract for `AuthInfo.extra` (validated with Zod before trust):
  ```ts
  export interface McpAuthInfo { token: string; tokenId: string; userId: string; email: string; role: UserRole; scope: "READ"|"READ_WRITE"; allowDestructive: boolean }
  ```
- Route: `withMcpAuth(handler, verifyMcpBearer, { required: false, resourceUrl: getServerBaseUrl() })`; export as GET/POST/DELETE. `serverInfo.version` → `2.0.0`.
- Rate limit (`src/lib/mcp/rate-limit.ts`, moved from `tools.ts`): public tools unchanged (`mcp:<tool>:<ip>`, 30/min); authenticated tools `mcp:<tool>:token:<tokenId>`, 240/min (an agent driving a round makes many calls). The loopback REST call still hits each route's own per-IP limiter via forwarded `x-forwarded-for`.

### A6. Dispatcher: `src/lib/mcp/api-client.ts`

```ts
export interface CallApiOptions {
  method: "GET"|"POST"|"PUT"|"PATCH"|"DELETE";
  path: string;                                   // must start with "/api/", no ".." or "//"
  query?: Record<string, string|number|boolean|string[]|undefined>;
  body?: unknown;                                 // JSON unless `files` given
  files?: Array<{ field: string; filename: string; contentType: string; base64: string }>; // → multipart, ≤ 8 MB (proxy buffers 10 MB)
  auth: McpAuthInfo | null;                       // null → anonymous (public routes)
  locale?: string;                                // default "en" for MCP clients (LLM-readable errors); NEXT_LOCALE cookie/Accept-Language override
  clientIp?: string;                              // forwarded as x-forwarded-for
  timeoutMs?: number;                             // default 55_000 (mcp maxDuration 60s); propagate extra.signal
  maxResponseBytes?: number;                      // default 8 MB
}
export type CallApiResult = { status; ok; contentType; filename? } &
  ({ bodyKind:"json"; json } | { bodyKind:"text"; text } | { bodyKind:"binary"; base64 } | { bodyKind:"empty" });
export async function callApi(o: CallApiOptions): Promise<CallApiResult>;
export async function callApiJson<T>(o): Promise<T>;            // throws ApiCallError(status, error, details?, code?) on non-2xx
```
- Base URL: new `src/lib/url/internal-api-base-url.ts` → `INTERNAL_API_BASE_URL ?? http://127.0.0.1:${PORT ?? 3000}` (the container runs `node server.js` on 3000 behind Caddy; `getServerBaseUrl()` is hardcoded to the public https origin and must not be used for loopback). Document in `.env.example`.
- Headers sent: `Authorization` (only when `auth`), `Cookie: NEXT_LOCALE=<locale>` and nothing else (never forward MCP client cookies), `x-forwarded-for`, `x-openpairing-via: mcp`, `Accept`. `redirect: "manual"` (a 3xx is an error). Non-2xx JSON bodies pass through unchanged (`{error, details?, code?}`).
- Optional cheap pre-flight with `classifyApiRequest` for a friendlier error before the hop; REST remains the gate.

### A7. Token-management REST + UI

- `src/lib/validations/api-token.ts`: `apiTokenCreateSchema { name 1..80, scope default READ, allowDestructive default false, expiresInDays 1..365|null }` with refine `allowDestructive ⇒ READ_WRITE`; `serializeApiToken(row)` (never includes `tokenHash`).
- Routes (follow `.claude/skills/add-api-route`; model on `api/me/aliases` and `api/admin/users/[id]`):
  - `GET|POST /api/me/tokens` — list own; create (refuse `authKind==="token"` and `session.user.impersonatedBy`; 409 at 25 active; audit `API_TOKEN_CREATED`; 201 `{ token: plaintext, apiToken }` shown once).
  - `DELETE /api/me/tokens/[id]` — revoke own; audit `API_TOKEN_REVOKED` (`by:"self"`).
  - `GET /api/admin/users/[id]/tokens`, `DELETE /api/admin/users/[id]/tokens/[tokenId]` — `requireAdmin`; admin-tier target requires SUPER_ADMIN (same rule as reset-password); audit `by:"admin"`.
  - `src/lib/audit/admin-payload-summary.ts` + test: the two new types.
- UI: `src/app/(dashboard)/account/tokens/page.tsx` + `src/components/account/api-tokens-manager.tsx` (create form: name / scope / destructive (disabled unless READ_WRITE) / expiry 30-90-365-never; one-time plaintext dialog with copy + warning; table with status pill, prefix, last used, revoke-with-confirm; `sonner` toasts; MCP config snippet). Link from `account/profile/page.tsx` and `components/nav/user-menu.tsx`. Admin: `canManageTokens` in `src/lib/admin/user-management-ui.ts`, "Tokens" action in `components/admin/user-table.tsx` → `user-tokens-dialog.tsx`. QA matrix `docs/qa/api-tokens.md` per `src/components/CLAUDE.md`.
- i18n (author `de` + `en`, propagate to all 31, parity test): `apiError.apiTokenInvalid / apiTokenReadOnly / apiTokenDestructiveRequired / apiTokenCookieOnly / apiTokenImpersonationDenied / apiTokenLimitReached / apiTokenNotFound`; new namespace `apiTokens.*` (form, table, dialog copy); `admin.tokensAction / tokensDialogTitle / tokensEmpty / tokenRevoked`; `auditEvents.API_TOKEN_CREATED / API_TOKEN_REVOKED`; `pageTitle.apiTokens`.

---

## Part B: the tool catalogue

### B1. Tiers

| Tier | `requireTier(ctx, tier)` passes when |
|---|---|
| `public` | always (IP rate limit) |
| `player` | any valid token (PLAYER included) — `/api/me/**` only |
| `read` | token + `canManageTournaments(role)` |
| `write` | `read` + scope `READ_WRITE` |
| `destructive` | `write` + `allowDestructive` |
| `admin` | `write` + `isAdminTier(role)` |
| `super_admin` | `admin` + `SUPER_ADMIN` |

A tool's `destructive` tier is **derived** from `isDestructiveApiRoute()` over its REST mapping (same list as Part A), so UI copy, REST enforcement and MCP tiers cannot drift.

### B2. Conventions

- Path shorthand: `T` = `/api/tournaments/{id}`, `R` = `T/rounds/{n}`, `P` = `/api/public/tournaments/{slugOrId}`.
- Every tool whose REST body has a schema in `src/lib/validations/` **imports that schema as `inputSchema`** (the SDK accepts Zod v4 schemas directly, refinements included). Never duplicate.
- "2-call" tools do GET-then-PUT merges (no partial-update route exists); last write wins, same as the UI form.
- "trim" = compact response via pure functions in `trim.ts`; `verbose: true` returns raw.
- Descriptions (≤ 400 chars) state which tournament types the tool applies to and its side effects.

### B3. Catalogue (175 tools in `full`)

**Tournaments (20)** `tools/tournaments.ts`
`list_tournaments` (GET `/api/tournaments?scope&page&pageSize&q` — **new route**, read) · `get_tournament` (GET T, trim, read) · `create_tournament` (POST, `tournamentFormSchema` merged over `tournamentDefaults` so only name+type required, write) · `update_tournament` (2-call, write) · `set_tournament_status` (PUT T `{action:"setStatus"}`) · `convert_tournament_type` (PUT `{action:"convertType"}`) · `auto_assign_groups` · `delete_tournament` (DELETE T, `confirmSlug` **required argument**, destructive) · `copy_tournament` · `split_tournament` · `reset_tournament` (destructive) · `import_tournament_backup` (`backupSchema`) · `import_tournament_from_url` · `import_tournament_file` (`{format: trf|swi, content|contentBase64, filename}` → multipart) · `get_tournament_checklist` · `get_impact_summary` · `get_opponent_history` · `get_audit_log` · `attach_tournament_to_event` · `issue_walkin_slips`.

**Players (14)** `tools/players.ts`
`list_players` (trim; client-side `activeOnly/group/subgroupId` filters) · `add_player` (`playerFormSchema`) · `add_players_bulk` · `update_player` (2-call) · `patch_player` (`{active?, group?, subgroupId?}`) · `remove_player` (destructive) · `remove_all_players` (destructive) · `set_all_players_active` · `set_seeding` · `resort_players` (`mode RATING|RANDOM`, RANDOM needs `confirmSlug`) · `move_players` (`movePlayersSchema`) · `update_ratings_from_list` (`updateRatingsSchema`) · `reset_rating_snapshot` (destructive) · `get_player_dwz_history`.

**Rounds / pairings / results / standings (15)** `tools/rounds.ts`
`generate_round` (POST T/rounds `?force&manual&unratedLottery`; all 7 types, see B6) · `get_round` (trim individual vs team shape) · `enter_results` (PATCH R `{results}`, `updateResultsSchema`; individual types) · `enter_board_results` (PATCH R `{boardResults}`, `updateTeamResultsSchema`; team types) · `set_board_lineup` (`updateBoardPlayersSchema`) · `reopen_round` · `delete_round` (destructive; `breakGlass` for FIDE mode; RR/RR_TEAM/WAM delete *all* rounds) · `edit_pairings` (`batchPairingMutationSchema`) · `swap_colors` · `regenerate_round` (write; PAIRED rounds only) · `get_round_exclusions` / `set_round_exclusions` (`exclusionPutSchema`) · `resolve_tied_match` (`{slotNumber, winnerId}`; KO + KO_TEAM) · `set_starting_position` (`startingPositionOverrideSchema`, chess960) · `get_standings` (`?round&stageId&view`, trim tiebreak columns).

**Teams (8)** `tools/teams.ts`
`list_teams` · `create_team` (`teamFormSchema`) · `update_team` · `delete_team` (destructive) · `set_team_members` (`memberAssignmentSchema`) · `sort_teams` · `list_team_registrations` · `review_team_registration` (`registrationApprovalSchema`).

**Stages / subgroups / WAM groups (16)** `tools/stages.ts`
`list_stages` · `create_stage` · `update_stage` · `delete_stage` (destructive) · `reorder_stages` · `apply_stage_preset` (destructive) · `preview_stage_qualifiers` · `close_stage` (`stageCloseSchema` with `previewHash`) · `reopen_stage` · `list_subgroups` · `create_subgroup` · `rename_subgroup` · `delete_subgroup` (destructive) · `set_subgroup_members` · `create_wam_groups` (`SEQUENTIAL|SERPENTINE|RANDOM`) · `clear_wam_groups` (destructive).

**Settings (6)** `tools/settings.ts`
`get_tournament_settings {section: tiebreaks|categories|forbidden_pairs|prizes|schedule}` · `set_tournament_settings` (discriminated union over `tiebreakConfigPutSchema`, `categoryConfigPutSchema`, `forbiddenPairsPutSchema`, `prizeConfigListSchema`, `schedulePutSchema`) · `list_report_layouts` · `create_report_layout` · `update_report_layout` · `delete_report_layout` (write).

**Operations (17)** `tools/operations.ts`
`list_registrations` · `review_registration` · `review_registrations_bulk` · `list_check_ins` · `check_in_player` · `mark_absent_players` · `list_result_submissions` · `review_result_submission` · `list_disputes` (GET T/disputes — **new route**) · `resolve_dispute` · `create_invite_token` · `revoke_invite_token` · `list_collaborators` · `add_collaborator` · `update_collaborator` · `remove_collaborator` · `search_users` (needed for `add_collaborator`).

**Exports / backups (11)** `tools/exports.ts`
`export_trf` (text) · `export_dwz_xml` (text) · `export_excel` (binary `fileResult`) · `export_rating_report` (binary) · `export_backup` (`summary:true` → counts only) · `list_backups` · `create_backup` · `get_backup` · `restore_backup` (destructive) · `delete_backup` (destructive) · `restore_from_payload` (destructive).

**Broadcast (8)** `tools/broadcast.ts` — `list_broadcast_sources`, `create_broadcast_source`, `update_broadcast_source`, `delete_broadcast_source` (destructive), `list_broadcast_games`, `match_broadcast_game`, `test_broadcast_connection`, `upload_broadcast_pgn` (multipart from `{pgn}`).

**Images (3)** `tools/images.ts` — `list_tournament_images`, `moderate_tournament_image`, `delete_tournament_image` (destructive).

**Events (6)** `tools/events.ts` — `list_events`, `get_event`, `create_event` (`eventFormSchema`), `update_event`, `delete_event` (destructive), `list_event_eligible_tournaments`.

**Rating lists (4)** `tools/rating-lists.ts` — `list_rating_lists`, `search_rating_list` (DWZ/FIDE lookup for arbiters), `import_fide_rating_list` (`fideImportSchema`), `delete_rating_list` (destructive).

**Admin (14)** `tools/admin.ts` — `list_users`, `create_user`, `update_user`, `delete_user` (admin+destructive), `reset_user_password` (admin+destructive), `list_jobs`, `get_job` (output tail), `run_admin_job {kind}` (dwz-sync, fide-sync, db-backup, backup-purge [super_admin+destructive], clubs/rankings refresh, milestones/percentiles backfill), `get_system_status` (super_admin), `list/create/update/delete/sync_ingest_feed` (super_admin).

**Me (9, tier `player`)** `tools/me.ts` — `get_my_profile`, `update_my_profile`, `list_my_aliases`, `claim_alias`, `remove_alias`, `suggest_aliases`, `list_my_tokens`, `revoke_my_token`, `whoami` (returns `{userId, role, scope, allowDestructive}`; used by the e2e auth spec). Token *creation* is cookie-only by design.

**Public (25, tier `public`)** `tools/public.ts` — the existing 7 unchanged (DB-direct bodies), plus via anonymous `callApi`: `list_public_tournaments`, `get_public_tournament`, `get_public_standings` (2-call: `info.json` to pick team vs individual snapshot), `get_public_pairings`, `get_public_crosstable`, `get_public_bracket`, `get_public_players`, `get_public_player`, `get_public_schedule`, `get_public_games_pgn`, `get_public_audit`, `get_public_event`, `get_arbiter_profile`, `get_ranking_dataset {dataset}` (reuses the eight `*-query.ts` ranking schemas), `list_public_clubs`, `get_public_feed {feed: stats|activity|highlights|leaderboards|live_standings}`, `get_legacy_player`.

**Escape hatch (2)** `tools/escape-hatch.ts` — `list_api_routes`, `call_api` (B4).

### B4. Escape hatch

`src/lib/mcp/api-catalog.ts` (hand-maintained, test-enforced):
```ts
export interface ApiRouteEntry { method; path /* "/api/tournaments/{id}/rounds/{n}" */; tier: ApiTier; description; body?: z.ZodType|"multipart"|"none"; query?: string[]; response: "json"|"text"|"binary"|"empty"; curated?: string[]; group: ToolGroup }
export const API_CATALOG: ApiRouteEntry[];           // destructive flag computed via isDestructiveApiRoute()
export const EXCLUDED_ROUTES: Array<{ method?; path; reason }>;
export function findRoute(method, concretePath): ApiRouteEntry | undefined;
export function summarizeBody(entry): JsonSchema | "multipart" | null;   // z.toJSONSchema(schema, { io: "input" })
```
- `list_api_routes {group?, method?, search?, includeSchemas?}` → compact entries; schemas only on request. Tier `public` (same information as the docs).
- `call_api {method, path, query?, body?, files?, accept?}` → normalise, `findRoute` (unknown/excluded → error), tier from catalogue entry via `requireTier`, `callApi`, `apiResult`.
- **Completeness test** `__tests__/api-catalog-completeness.test.ts`: walks `src/app/api/**/route.ts`, extracts exported methods by regex, asserts every (method, path) is in `API_CATALOG` xor `EXCLUDED_ROUTES`, no stale catalogue rows, every `curated[]` name exists in the registry, every tool's `rest[]` resolves. Adding a route without deciding its MCP fate fails CI.

### B5. Exclusions (never curated; `call_api` refuses too)

| Routes | Reason |
|---|---|
| `auth/*` (NextAuth, register, forgot/reset-password, email-link), `auth/end-impersonation`, `admin/users/{id}/impersonate`, `account/change-password`, `account/players/{key}/split` | credential / session bootstrap and impersonation; a token holder is already authenticated; abuse surface |
| `internal/*`, `mcp/*`, `health` (covered by `get_health`) | server-to-server / self |
| `T/broadcast/ingest` | authenticated by the source's ingest token |
| Browser assets and redirects: `og/*`, `badge.svg`, `report.pdf`, `images/{id}/file`, `check-in/qr*`, `*.ics`, `*.rss`, `P/ical`, `admin/jobs/{id}/stream` (SSE) | no LLM value; `get_job` returns the output tail |
| Portal-cookie player self-service: `P/withdraw`, `byes`, `check-in`, `results[/confirm|/dispute]`, `disputes`, `kiosk/submit-result`, `accept-rules`, `magic-link`, `portal[/verify]`, `highlights/{id}`, `P/images` POST, `register`, `register-team`, `public/profile/claim`, `profile/{key}/erase|export`, `email-preferences` | authenticate via portal cookie / email token, cannot be driven by a Bearer loopback; several send email |
| `rating-lists/dwz-sync`, `fide-sync` | duplicated by `run_admin_job` (non-blocking job routes) |

Reachable only through `call_api` (catalogue `curated: []`): description/image uploads, `check-ins/scan`, `admin/clubs/coordinates`, `rating-lists` file-upload branch, remaining `P/snapshot/*`, `public/clubs/*` detail/export routes, `public/players/search|export`, `public/dwz/search`, `public/dwz-archive/*`, `public/tournaments/map`.

### B6. Seven-type coverage

| Type | generate | results | delete round | type-specific tools |
|---|---|---|---|---|
| SWISS | next round (`force`, `manual`, `unratedLottery`) | `enter_results` | latest only; FIDE mode `breakGlass` | `edit_pairings`, `swap_colors`, `regenerate_round`, `set_round_exclusions`, `resort_players`, `set_starting_position` |
| ROUND_ROBIN | whole Berger schedule in one call | `enter_results` | all rounds unless `rrMode: manual` | `convert_tournament_type` |
| WAM | whole schedule | `enter_results` | all rounds | `create_wam_groups` / `clear_wam_groups` before generate |
| KNOCKOUT (single/double × SINGLE_FINAL/BRACKET_RESET) | next bracket round incl. tiebreak rounds | `enter_results` (multi-game matches = several pairings per slot) | latest only | `resolve_tied_match`, `get_public_bracket`, `set_seeding` |
| SWISS_TEAM | next round | `enter_board_results`, `set_board_lineup` | latest, not COMPLETED | team tools, `list_team_registrations` |
| RR_TEAM | whole schedule | `enter_board_results` | all rounds unless manual | team tools |
| KNOCKOUT_TEAM (single-elim) | next bracket round | `enter_board_results` | latest only | `resolve_tied_match` with `winnerId = teamId` |

No tool branches on type in code except `get_public_standings` (snapshot choice) and `get_round` trimming. Wrong tool for the type → REST 400 passed through unchanged. `rounds.matrix.test.ts` asserts per type that the expected tool subset builds the right paths and that mismatches are passed through, never remapped.

### B7. Resources and prompts (modest)

Resources (`resources.ts`): keep `players://{pkz}`, `clubs://{clubKey}`; add `tournaments://{id}`, `tournaments://{id}/standings`, `tournaments://{id}/rounds/{n}`, `tournaments://{id}/players` (tier `read`), static `openpairing://api-catalog`. Resource reads call the tool handlers (one code path).

Prompts (`prompts.ts`): `run_next_round`, `enter_results_from_sheet`, `tournament_health_check`, `setup_tournament_from_brief`, `close_stage_and_advance`.

### B8. Profiles (tool-count mitigation)

Some clients degrade above ~100-150 tools and `tools/list` payload size costs context every conversation. `registry.ts` tags each tool with the lowest profile that includes it: `lean` (~75: public, tournaments, players, rounds, settings, exports, escape hatch), `core` (~130: lean + teams, stages, operations, events, rating lists, me, job tools), `full` (175). Selected per request via `?profile=lean|core|full`, env default `MCP_TOOL_PROFILE=core`. Everything not registered stays reachable through `call_api`. Registry test caps `core ≤ 140` and `tools/list` JSON < 300 KB; `create_tournament`/`update_tournament` expose the ~25 common fields plus `extra: Record<string,unknown>` merged into the body (REST validates the rest) to keep the 80-field `tournamentFormSchema` from inflating the list.

### B9. Module layout

```
src/lib/mcp/
  types.ts         ToolDefinition, McpContext, McpAuthInfo, McpTier, ToolGroup, ToolProfile
  context.ts       buildContext(extra), authInfoFromExtra(), requireTier(ctx, tier)
  result.ts        jsonResult, textResult, fileResult (embedded base64 resource, 4 MB cap), errorResult, apiResult(res, {trim})
  http.ts          path(...segments) with encodeURIComponent, qs(obj)
  trim.ts          trimTournament, trimPlayer, trimRound, trimStandings (pure)
  rate-limit.ts    enforceMcpRateLimit (IP or token keyed)
  auth.ts          verifyMcpBearer, McpAuthInfo zod parser                      (Part A5)
  api-client.ts    callApi, callApiJson, ApiCallError                          (Part A6)
  api-catalog.ts   API_CATALOG, EXCLUDED_ROUTES, findRoute, summarizeBody
  registry.ts      ALL_TOOLS, PROFILES, selectTools(profile)
  resources.ts  prompts.ts
  tools/           public.ts tournaments.ts players.ts rounds.ts teams.ts stages.ts settings.ts
                   operations.ts exports.ts broadcast.ts images.ts events.ts rating-lists.ts admin.ts me.ts escape-hatch.ts
  __tests__/       helpers.ts (makeCtx with recording mock callApi + token fixtures), one test per module,
                   registry.test.ts, api-catalog-completeness.test.ts, rounds.matrix.test.ts, trim.test.ts
```
`src/lib/mcp/tools.ts` becomes a re-export shim for one release, then is deleted.

```ts
export interface ToolDefinition<I extends ZodRawShape | ZodTypeAny> {
  name: string; title: string; description: string; group: ToolGroup; profile: ToolProfile; tier: McpTier;
  inputSchema: I; rest: Array<{ method; path }>;            // catalogue cross-reference
  annotations?: { readOnlyHint?; destructiveHint?; idempotentHint?; openWorldHint? };
  handler: (args, ctx: McpContext) => Promise<CallToolResult>;
}
export interface McpContext { auth: McpAuthInfo | null; headers; locale: string; callApi: (req: Omit<CallApiOptions,"auth">) => Promise<CallApiResult>; signal?: AbortSignal }
```
REST → MCP mapping (`apiResult`): 4xx/5xx → `{ isError: true, content: [text "HTTP <status>: <error>"], structuredContent: { status, error, code, details } }`; JSON → text JSON (trimmed); text/* → text; binary → embedded resource `openpairing://files/<name>` with `blob`; 204 → `{ok:true}`.

Route file after rewrite (`src/app/api/mcp/[transport]/route.ts`, ~60 lines): one `createMcpHandler` per profile (memoised) that loops `selectTools(profile)` → `server.registerTool(name, meta, async (args, extra) => { ctx = buildContext(extra); requireTier; rateLimit; try handler catch → errorResult })`, then `registerResources`, `registerPrompts`; wrapped in `withMcpAuth(..., { required: false })`.

### B10. Supporting REST changes (small)

- **New** `GET /api/tournaments` (`scope mine|all`, `page`, `pageSize`, `q`) delegating to `loadTournamentsPage`; move the loader from `src/app/(dashboard)/tournaments/loader.ts` to `src/lib/tournaments/load-tournaments-page.ts` so page and API share it.
- **New** `GET /api/tournaments/[id]/disputes` (list; `requireTournamentAccess`).
- **Lift inline Zod schemas** into `src/lib/validations/` so route and tool import the same object (two-line change per route, existing route tests cover behaviour): `disputeResolutionSchema`, `playerPatchSchema` / seeding / bulk-active / bulk, `teamSortSchema`, `resolveTiedMatchSchema`, `check-in.ts`, `standings-query.ts` (standings/trf/opponent-history queries), `admin-user.ts`, `admin-jobs.ts`, `wam.ts` (currently untyped `body.method`).

---

## Implementation order (one deliverable, merged as sequential PRs from a git worktree)

1. **A1 schema + migration** (ritual above), `prisma generate`.
2. **A2 token lib** + unit tests (`token`, `scope`, `verify`, `session`).
3. **A3 `requireAuth` switch + call-site edits + dwz-history guard**, **A4 proxy**. `npm test` must stay green (existing suites mock `@/lib/auth`; the resolver's `headers()` try/catch keeps them passing; add a global `next/headers` mock in `src/test/setup-intl.ts` if needed).
4. **A7 token REST + audit + i18n + route unit tests**, then Playwright `e2e/tests/api/api-tokens/{tokens-crud,rest-bearer,admin-tokens}.spec.ts`.
5. **A5/A6 MCP auth, rate-limit, `api-client.ts`**, `whoami` tool, `e2e/tests/api/mcp/mcp-bearer.spec.ts`.
6. **A7 UI** (account tokens page, admin dialog, QA matrix, screenshots).
7. **B10 new routes + schema lifts.**
8. **B9 infra** (`types`, `context`, `result`, `http`, `trim`, `rate-limit`) + **B4 catalogue** with all 216 routes classified + completeness test (forces every tier decision up front).
9. **B3 tools** in order: public (migrate 7 + 18), tournaments, players, rounds (+ matrix test), settings, teams, stages, operations, exports, events, rating-lists, me, admin, broadcast, images, escape-hatch. One test file per module.
10. **B7/B8 registry, profiles, resources, prompts, route rewrite**; remove `tools.ts` shim.
11. **E2E** `e2e/tests/api/mcp/mcp-server.spec.ts` (initialize, tools/list, SWISS flow create → bulk players → generate → get_round → enter_results → standings; SWISS_TEAM flow; destructive refusal; `call_api`; `?profile=lean`). Helper `e2e/helpers/api-token.ts` mints a token via `POST /api/me/tokens`.
12. **Docs**: rewrite `docs/mcp-endpoint.md` (auth, profiles, generated tool table via `scripts/mcp-tool-table.ts` with a test that the doc contains every tool name, resources, prompts, file results, rate limits, client config with `headers: { Authorization }` / `mcp-remote --header`); `src/app/api/CLAUDE.md` + `.claude/skills/add-api-route/SKILL.md` gain "new route ⇒ add to `api-catalog.ts` or `EXCLUDED_ROUTES`; destructive ⇒ add to `scope.ts`"; `CODEMAP.md` (`src/lib/mcp/`, `src/lib/api-token/`); `.env.example` (`INTERNAL_API_BASE_URL`, `MCP_TOOL_PROFILE`).

## Verification

- `npm test` (new: `src/lib/api-token/**`, `src/lib/mcp/**` incl. completeness/matrix/registry tests; parity test for i18n).
- `npm run test:e2e:api` (api-tokens + mcp specs) and `npm run lint`, `npm run build`.
- Manual: create a READ_WRITE+destructive token on `/account/tokens`; configure Claude Desktop with `{"url": "http://localhost:3000/api/mcp", "headers": {"Authorization": "Bearer opk_…"}}`; run the `run_next_round` prompt on a seeded Swiss tournament; confirm the audit log shows the actions attributed to the user; revoke the token and confirm 401.
- `curl -H "Authorization: Bearer opk_…" localhost:3000/api/tournaments` returns the list (REST token support).

## Risks

- **Tool count / payload**: mitigated by profiles + `call_api`; registry test caps size.
- **Binary results**: 4 MB cap with the REST download URL in the error; `export_backup summary:true`.
- **Loopback hop**: extra HTTP per tool call; slow paths (bbpPairings/JaVaFo, large exports) fit `maxDuration: 60`; propagate `extra.signal`.
- **Localized errors**: dispatcher defaults MCP calls to `en`; `structuredContent.error` carries the raw string either way.
- **Zod → JSON schema**: registry smoke test runs `z.toJSONSchema` on every tool; nest unsupported features if it throws.
- **Double rate limits** (token bucket + route's per-IP bucket): acceptable, documented.
- **Multi-instance deploys**: set `INTERNAL_API_BASE_URL`; single-container default works.
- **Worktree rule**: all edits in a git worktree (CLAUDE.md).

## Resolved open questions

- Multipart uploads: supported by `callApi.files` (≤ 8 MB); `import_tournament_file`, `upload_broadcast_pgn` use it.
- PLAYER tokens: allowed; only `player`-tier tools.
- `regenerate_round`, `reopen_*`, `convert_tournament_type`, `delete_report_layout`: `write`. `apply_stage_preset`: `destructive`.
- `register_for_tournament`: not curated (portal flow, sends email); public REST stays as is.
- Default profile: `core`; `full` via `?profile=full` or env.
- New routes `GET /api/tournaments`, `GET T/disputes`: included.

## B10 implementation notes

**New routes**

- `GET /api/tournaments?scope=mine|all&page&pageSize&q` (`src/app/api/tournaments/route.ts`). Guard: `requireAuth` + `canManageTournaments` (same tier as POST). Default `scope=mine` for every role (the dashboard defaults the admin tier to `all`; the API does not). `scope=all` widens only for ARBITER (read-only) and the admin tier, else silently falls back to `mine`. `pageSize` ≤ 60 (`TOURNAMENTS_PAGE_SIZE_MAX`; > 60 → 400). Response `{ tournaments, page, pageSize, total, scope }`; each row is `{ id, name, publicSlug, type, status, startDate, endDate, totalRounds, playerCount, createdById, createdByName, access }`, where `access` is `OWNER | FULL | OPERATIONS | READ_ONLY`. The loader now lives at `src/lib/tournaments/load-tournaments-page.ts` (with new optional `pageSize` and `q`), and the dashboard page imports it from there.
- `GET /api/tournaments/{id}/disputes?status=PENDING|RESOLVED|REJECTED` (`src/app/api/tournaments/[id]/disputes/route.ts`). Guard: `requireTournamentAccess` (READ_ONLY arbiters get 403, matching the dashboard page that bounces them). Newest first. Response `{ disputes: [{ id, status, claimedResult, reason, resolution, createdAt, resolvedAt, raisedBy{id,name}, resolvedBy{id,name}|null, pairingId, boardPairingId, teamPairingId, roundNumber, boardNumber, currentResult, white{id,name}, black{id,name}|null }] }`.

**Lifted / new schemas** (import by name; each has a JSDoc naming its route)

| Schema | File (`src/lib/validations/…`) | Route(s) |
|---|---|---|
| `tournamentListQuerySchema` (+ `TOURNAMENTS_PAGE_SIZE`, `TOURNAMENTS_PAGE_SIZE_MAX`) | `tournament-list-query.ts` | GET `/api/tournaments` (query, new) |
| `disputeResolutionSchema` | `dispute.ts` | PATCH `T/disputes/{disputeId}` |
| `disputeListQuerySchema` | `dispute.ts` | GET `T/disputes` (query, new) |
| `seedingSchema` | `player.ts` | PATCH `T/players/seeding` |
| `bulkActiveSchema` | `player.ts` | PATCH `T/players/bulk-active` |
| `bulkPlayersSchema` | `player.ts` | POST `T/players/bulk` |
| `playerPatchSchema` | `player.ts` | PATCH `T/players/{playerId}` (newly validated, see below) |
| `teamSortSchema` | `team.ts` | POST `T/teams/sort` |
| `resolveTiedMatchSchema` | `pairing.ts` | POST `R/resolve-tied-match` |
| `manualCheckInSchema` | `check-in.ts` | POST `T/check-ins/manual` |
| `checkInScanSchema` | `check-in.ts` | POST `T/check-ins/scan` |
| `standingsQuerySchema` | `standings-query.ts` | GET `T/standings` (query) |
| `trfExportQuerySchema` | `standings-query.ts` | GET `T/export/trf` (query) |
| `opponentHistoryQuerySchema` | `standings-query.ts` | GET `T/opponent-history` (query) |
| `adminUserCreateSchema` (+ `ADMIN_ASSIGNABLE_ROLES`) | `admin-user.ts` | POST `/api/admin/users` |
| `adminUserPatchSchema` | `admin-user.ts` | PATCH `/api/admin/users/{id}` |
| `fideSyncJobSchema` | `admin-jobs.ts` | POST `/api/admin/jobs/fide-sync` |
| `percentileBackfillSchema` | `admin-jobs.ts` | POST `/api/admin/percentiles/backfill` |
| `wamGroupsCreateSchema` (+ `WAM_GROUP_METHODS`) | `wam.ts` | POST `T/wam-groups` (newly validated, see below) |

Query schemas take raw `searchParams` strings; pass absent params as `undefined`, not `null`. The standings `round` is a digit string that is transformed to a number.

**Behaviour changes, limited to invalid input**

- `PATCH T/players/{playerId}`: a field with the wrong type (for example `active: "yes"`) now returns 400 `{ error: validationFailed, details }`. Before, it was silently dropped. Valid bodies behave as before: unknown keys are stripped, `null` unassigns, and an empty patch returns 400.
- `POST T/wam-groups`: a bad or missing `method` returns 400 `{ error: invalidMethod, details }`. The message is the same as before; `details` is new. A `null` body used to return 500 and now returns 400.

**Already importing from `validations/` (nothing to lift):** `T/players/move` (`movePlayersSchema`), `T/registrations/bulk`, `T/result-submissions/{id}`, `T/stages/**` (`stage.ts`, including `stageCloseSchema`), `T/subgroups/**`, `T/backups/{id}`, `T/restore` (`backup.ts`), `T/broadcast/**` (`broadcast.ts`), `T/images/{imageId}`, `/api/events/**`, `/api/rating-lists` (`rating-list.ts`), `/api/admin/ingest-feeds/**`, `/api/me/profile`, `/api/me/aliases` (`profile.ts`). These have no body: `T/copy`, `T/walkin-slips`, `T/invite-token`, `T/stages/{stageId}/reopen`, `T/backups` POST, `/api/me/aliases/{id}`, `/api/admin/ingest-feeds/{id}/sync`.

**Hand-validated, no Zod schema (not lifted, because adding one would change error behaviour; tool authors should describe the inputs by hand):** `T/event` PUT `{ eventId: string|null }`, `T/split` POST `{ splitBy, … }`, `T/reset` POST `{ confirmSlug }`, `T/players/resort` POST `{ mode: "RATING"|"RANDOM", confirmSlug? }`, query-only `T/registrations?status`, `T/result-submissions?roundNumber`, `T/broadcast/games?roundId`, `/api/users/search?q&limit&offset&excludeIds`, and `/api/rating-lists/search` (its query is parsed by `parseSearchParams` in `src/lib/rating-lists/search-query.ts`). `/api/rating-lists/fide-sync` keeps its inline schema because it is excluded from MCP (B5).

## B4 implementation notes

**Files**: `src/lib/mcp/api-catalog.ts`, `src/lib/mcp/tools/escape-hatch.ts` (`list_api_routes`, `call_api`, both tier `public`, profile `lean`, group `escape_hatch`), tests `src/lib/mcp/__tests__/{api-catalog-completeness,api-catalog,escape-hatch}.test.ts`. `escapeHatchTools` still has to be uncommented in `registry.ts`.

**Counts** (275 exported (method, path) pairs in 221 `route.ts` files):

| | Pairs |
|---|---|
| `API_CATALOG` | 219 (22 with derived `destructive: true`); by group: public 52, admin 24, tournaments 18, operations 18, stages 16, settings 15, players 14, rounds 12, exports 11, teams 8, broadcast 8, me 8, events 6, images 5, rating_lists 4 |
| `EXCLUDED_ROUTES` (49 rows; a row without `method` covers every method of the file) | 56 |
| `portal-cookie` | 23 |
| `auth-bootstrap` (NextAuth catch-all, register, forgot/reset-password, email-link ×2, `account/change-password`, `account/players/{profileKey}/split`, `POST /api/me/tokens`) | 10 |
| `browser-asset` (`*.ics` ×2, `*.rss` ×2, `P/ical`, `P/check-in/qr`, `P/check-in/qr-scan`, `P/players/{playerId}/report.pdf`, `public/players/{slugOrId}/badge.svg`, `T/images/{imageId}/file`) | 10 |
| `self` (`mcp/{transport}` ×3, `health`) | 4 |
| `internal` | 3 |
| `impersonation` | 2 |
| `duplicate` (`rating-lists/dwz-sync`, `fide-sync`) | 2 |
| `ingest-token` | 1 |
| `sse` | 1 |

**Templates use the directory names**, not the plan shorthand: `R` is `/api/tournaments/{id}/rounds/{roundNumber}` (not `{n}`), players `{playerId}`, teams `{teamId}`, stages `{stageId}`, etc. `findRoute()` matches any param name, so a tool's `rest[]` written with `{n}` still resolves, but prefer the catalogue spelling. Lookup follows App Router precedence: route file first (static > dynamic > catch-all, segment by segment), then method; `GET /api/admin/jobs/backup-purge` is `method_not_allowed`, not `GET /api/admin/jobs/{id}`. Each segment is percent-decoded on its own and an encoded `/` is refused.

**`call_api` gate order**: `?`/`#` in path or non-`/api/` path → `invalidPath`; `isCookieOnlyApiRoute` → `cookieOnly`; `resolveApiRoute` → `unknownRoute` / `excludedRoute` (with `reason`) / `methodNotAllowed`; `requireTier(entry.tier)`; then `requireTier("destructive")` when `entry.destructive || isDestructiveApiRoute(method, concretePath)` (so admin destructive routes need admin AND `allowDestructive`); body on GET → `invalidBody`; `ctx.callApi`; `apiResult` (thrown `ApiCallError` → `apiErrorResult`). `accept: "file"` attaches a successful JSON/text body as an embedded file (large backups, CSV). `list_api_routes` omits schemas when more than 30 routes match.

**Routes with `bodyHint`** (no complete Zod schema; tool authors describe inputs by hand):

- Hint only: `POST T/split` `{splitBy: "group"|"category"}`, `POST T/reset` `{confirmSlug}`, `PUT T/event` `{eventId: string|null}`, `POST T/players/resort` `{mode, confirmSlug?}`, `DELETE R` optional `{breakGlass: true}`.
- Schema plus hint: `PUT T` (`tournamentFormSchema`, plus the `setStatus` / `convertType` / `autoAssignGroups` action bodies), `POST /api/rating-lists` (`fideImportSchema`, plus the multipart upload branch).
- Multipart plus hint: `POST /api/tournaments/trf-import`, `swi-import`, `T/broadcast/upload`, `T/images`, `T/description/upload`, `/api/admin/clubs/coordinates`.
- `PATCH R` uses a catalogue-local `z.union` of `updateResultsSchema | updateTeamResultsSchema | updateBoardPlayersSchema | {action:"reopen"}`. `PATCH T/teams/{teamId}` uses `teamFormSchema.partial()`, which is what the route parses.

**`curated` names referenced** (167). Already registered: the `tools/public.ts` and `tools/me.ts` tools. `api-catalog.test.ts` checks that every registered tool's `rest[]` resolves to an entry whose `curated` lists it, and the reverse. Later tool agents must implement these exact names with matching `rest[]`:

`tournaments`: list_tournaments, get_tournament, create_tournament, update_tournament (GET T + PUT T), set_tournament_status, convert_tournament_type, auto_assign_groups (all PUT T), delete_tournament, copy_tournament, split_tournament, reset_tournament, import_tournament_backup, import_tournament_from_url, import_tournament_file (trf-import + swi-import), get_tournament_checklist, get_impact_summary, get_opponent_history, get_audit_log, attach_tournament_to_event (PUT T/event), issue_walkin_slips.
`players`: list_players, add_player, add_players_bulk, update_player (GET T/players + PUT T/players/{playerId}), patch_player, remove_player, remove_all_players, set_all_players_active, set_seeding, resort_players, move_players, update_ratings_from_list, reset_rating_snapshot, get_player_dwz_history.
`rounds`: generate_round, get_round, enter_results, enter_board_results, set_board_lineup, reopen_round (all four PATCH R), delete_round, edit_pairings, swap_colors, regenerate_round, get_round_exclusions, set_round_exclusions, resolve_tied_match, set_starting_position, get_standings.
`teams`: list_teams, create_team, update_team, delete_team, set_team_members, sort_teams, list_team_registrations, review_team_registration.
`stages`: list_stages, create_stage, update_stage, delete_stage, reorder_stages, apply_stage_preset, preview_stage_qualifiers, close_stage, reopen_stage, list_subgroups, create_subgroup, rename_subgroup, delete_subgroup, set_subgroup_members, create_wam_groups, clear_wam_groups.
`settings`: get_tournament_settings (GET tiebreaks|categories|forbidden-pairs|prizes|schedule), set_tournament_settings (the five PUTs), list_report_layouts, create_report_layout, update_report_layout, delete_report_layout.
`operations`: list_registrations, review_registration, review_registrations_bulk, list_check_ins, check_in_player (check-ins/manual), mark_absent_players, list_result_submissions, review_result_submission, list_disputes, resolve_dispute, create_invite_token, revoke_invite_token, list_collaborators, add_collaborator, update_collaborator, remove_collaborator, search_users.
`exports`: export_trf, export_dwz_xml, export_excel, export_rating_report, export_backup, list_backups, create_backup, get_backup, restore_backup, delete_backup, restore_from_payload.
`broadcast`: list_broadcast_sources, create_broadcast_source, update_broadcast_source, delete_broadcast_source, list_broadcast_games, match_broadcast_game, test_broadcast_connection, upload_broadcast_pgn.
`images`: list_tournament_images, moderate_tournament_image, delete_tournament_image.
`events`: list_events, get_event, create_event, update_event, delete_event, list_event_eligible_tournaments.
`rating_lists`: list_rating_lists, search_rating_list, import_fide_rating_list, delete_rating_list.
`admin`: list_users, create_user, update_user, delete_user, reset_user_password, list_jobs, get_job, run_admin_job (POST admin/jobs/{dwz-sync,fide-sync,db-backup,backup-purge}, admin/clubs/refresh, admin/rankings/refresh, admin/milestones/backfill, admin/percentiles/backfill), get_system_status, list_ingest_feeds, create_ingest_feed, update_ingest_feed, delete_ingest_feed, sync_ingest_feed.

**Reachable only through `call_api`** (28): `GET T/report-layouts/{layoutId}`, `POST T/check-ins/scan`, `POST T/images`, `POST T/description/upload`, `GET|DELETE /api/admin/users/{id}/tokens[/{tokenId}]`, `POST /api/admin/clubs/coordinates`, `GET /api/public/tournaments/map`, `P/standings.json`, `P/images`, `P/broadcast/snapshot`, `P/snapshot/{pairings,crosstable,ko-bracket,games,latest}`, `public/players/{rankings-export.json,rankings-export.csv,export.json,search}`, `public/dwz/search`, `public/clubs/{slugOrId}[/export.json]`, `public/clubs/{export.json,map,stats}`, `public/dwz-archive/tournaments[/{id}]`.

**Tiers that look odd but mirror the guard** (REST stays the gate):

- `GET /api/rating-lists` and `GET /api/rating-lists/search`: `player`. They use `requireAuth` only, with no `canManageTournaments`.
- `POST /api/me/aliases`: `write`. `GET /api/me/aliases/suggest`: `read`. Both check `canManageTournaments`; the other `/api/me/**` routes are `player`.
- Read-only admin GETs (`/api/admin/users`, `/api/admin/jobs[/{id}]`, `/api/admin/users/{id}/tokens`) are tier `admin`, which in the B1 ladder needs scope READ_WRITE, whereas REST `requireAdmin` would accept a READ admin token.
- `POST /api/admin/users/{id}/reset-password` and `DELETE /api/admin/users/{id}` are `admin` plus derived destructive.

## B9 implementation notes

**Modules** (`src/lib/mcp/`): `context.ts`, `result.ts`, `http.ts`, `trim.ts`, `registry.ts`,
`server.ts` (the registration loop; the route only builds one memoised `createMcpHandler` per
profile and calls `initializeMcpServer(server, profile)`), `resources.ts`, `prompts.ts`,
`tools/public.ts`, `tools/me.ts`. `tools.ts` keeps the seven DB-direct bodies (and its test);
`tools/public.ts` wraps them, so `tools.ts` is no longer imported by the route.

**Plugging in a tool module.** Create `src/lib/mcp/tools/<file>.ts` that exports
`export const tools: ToolDefinition[] = [defineTool({...}), ...]`, then in `registry.ts`
uncomment (or add) `import { tools as <group>Tools } from "./tools/<file>";` and the matching
`...<group>Tools` line in `ALL_TOOLS`. The import block for tournaments, players, rounds, teams,
stages, settings, operations, exports, broadcast, images, events, rating-lists and admin is
already there, commented out. Nothing else changes; `registry.test.ts` then checks the module.

**Invariants** (`registryViolations()` / `assertRegistryInvariants()`, run by `registry.test.ts`):
unique snake_case names; title and description non-empty; description ≤ 400 chars; `rest[]`
non-empty except `REST_EXEMPT_TOOLS` (the 7 DB-direct tools, `whoami`, `list_api_routes`,
`call_api`); rest paths are catalogue templates (`/api/…/{param}`, no `:param`, no query);
a tool whose `rest[]` hits `isDestructiveApiRoute()` must have tier `destructive`, `admin` or
`super_admin`; group `public` ⇒ tier `public`; `inputSchema` is a raw shape or a `z.object`
(refinements allowed; unions, pipes and transforms at the top level are rejected because
tools/list would show an empty schema); `z.toJSONSchema(…, { io: "input" })` must succeed
(no `z.date()`); profile caps `lean ≤ 90`, `core ≤ 140`. `registry.test.ts` also checks that
every `rest[]` entry exists in `API_CATALOG` and that the tool tier is not below the route's
catalogue tier, and that the full tools/list payload is < 300 KB.

**Tier gate.** The route calls `requireToolAccess(ctx, tool)`: `requireTier(ctx, tool.tier)`
per B1, plus a derived check. When any `rest[]` entry is destructive (scope.ts) and the tier is
not already `destructive`, the token also needs `allowDestructive`. So an `admin` tool such as
`delete_user` that wraps a destructive route needs admin + READ_WRITE + allowDestructive.
Note that `admin` per B1 requires READ_WRITE even for read-only admin tools.

**Helper signatures**

```ts
// context.ts
buildContext(extra: { authInfo?; requestInfo?: { headers? }; signal? }, opts?: { callApi? }): McpContext
requireTier(ctx: { auth }, tier: McpTier): CallToolResult | null   // structuredContent { code: "UNAUTHENTICATED"|"FORBIDDEN", required: tier }
tierFailure(auth: McpAuthInfo | null, tier): "UNAUTHENTICATED" | "FORBIDDEN" | null
requireToolAccess(ctx, { tier, rest }): CallToolResult | null
localeFromHeaders(headers): string            // NEXT_LOCALE cookie → Accept-Language → "en"; supported locales only

// result.ts
jsonResult(data) · textResult(text, mimeType?) · errorResult(message, structured?)
fileResult({ base64, mimeType, filename, restPath? })  // resource openpairing://files/<name> + text line; > MCP_MAX_FILE_BYTES (4 MB) → error naming GET <restPath>
apiResult(res: CallApiResult, { trim?, filename?, restPath? })
apiErrorResult(err: ApiCallError)

// http.ts
fill("/api/tournaments/{id}/rounds/{roundNumber}", args)  // reads only the placeholders; string|number; percent-encoded
apiPath("/api/tournaments", id, "rounds", n)              // segments encoded; a segment starting with "/" stays literal
qs({ a, b })                                               // drops undefined, null, []

// trim.ts (pure, tolerant)
trimTournament · trimPlayer · trimRound (→ { kind: "individual", pairings[] } | { kind: "team", matches[] with boards[] })
trimStandings (rows / WAM groups / KO entries; tiebreaks → tb: { <abbr>: value }) · trimList(items, fn)

// registry.ts
ALL_TOOLS · selectTools(profile) · PROFILE_CAPS = { lean: 90, core: 140 }
profileFromRequest(req)   // ?profile= → MCP_TOOL_PROFILE → "core" (invalid values fall through)
registryViolations(tools?) · assertRegistryInvariants(tools?) · toolInputJsonSchema(tool) · toolsListPayload(profile)

// server.ts
runTool(tool, args, extra, { callApi? }) · registerTools(server, tools, opts?) · initializeMcpServer(server, profile, opts?)
```

**Test helpers** (`src/lib/mcp/__tests__/helpers.ts`):
`makeCtx({ auth?: TokenName | McpAuthInfo | null, responses?: { "<METHOD> <path>": result | result[] | (req) => result }, locale? })`
returns an `McpContext` with a recording `calls[]` (each call carries `auth` and `locale`).
Unmatched keys answer 404 JSON. Array responses are a queue; the last entry repeats.
Response builders: `json(body, status?)`, `text(...)`, `binary(base64, contentType?, filename?)`,
`empty(status?)`. Token fixtures in `TOKENS`: `none`, `player`, `arbiterRead`, `arbiterWrite`,
`arbiterDestructive`, `admin`, `superAdmin`. Also `run(tool, args, ctx)`,
`toolByName(tools, name)`, `resultJson(r)`, `resultText(r)`. Tool modules that transitively
import `@/lib/db` should `vi.mock("@/lib/db", () => ({ db: {} }))`. `server.test.ts` shows
how to drive a real `McpServer` through `InMemoryTransport` with an injected `authInfo`.

**types.ts contract.** No changes were needed. Nothing was renamed or removed.

**Deviations from the plan**

- Public tools: 24, not 25. The B3 list names 7 + 17 REST tools; the 25th in the original
  count was `register_for_tournament`, which is not exposed (B5).
- `suggest_aliases` has tier `read` and `claim_alias` has tier `write` instead of `player`,
  because their REST routes are manage-tier only (and the catalogue says so). The other
  seven Me tools are `player`.
- `get_public_standings` reads `info.json`, then `snapshot/team-standings` (team types) or
  `snapshot/standings` (individual types, also `category`). It does not use `standings.json`.
- `get_ranking_dataset` takes `{ dataset, query: Record<string, string|number|boolean> }`.
  The query is checked against the dataset's `*-query.ts` schema (unknown keys and bad values
  are rejected before REST). The raw values are forwarded, and `false` booleans are omitted,
  because `rankingQuerySchema.includeInactive` uses `z.coerce.boolean()` and would read
  `"false"` as true.
- Resources call REST plus the trim functions directly. The curated tournament tools did not
  exist yet. When `get_tournament` and the other tools land, `readTournamentResource` can
  delegate to their handlers. `openpairing://api-catalog` serves `listCatalog()`.
- The registration loop lives in `src/lib/mcp/server.ts` instead of the route file, so it can
  be tested through the SDK.

## Final state

**Counts.** 178 tools in 16 groups (`full`); `core` 147 (~120 KB `tools/list`), `lean` 85 (~72 KB). Tiers: public 26, player 9, read 38, write 72, destructive 18, admin 8, super_admin 7. REST catalogue: 219 (method, path) pairs (22 destructive, 28 reachable only through `call_api`); 49 `EXCLUDED_ROUTES` rows. Resources 7, prompts 5. Unit tests: `src/lib/mcp/**` (31 files) and `src/lib/api-token/**`; e2e: `e2e/tests/api/api-tokens/*` and `e2e/tests/api/mcp/{mcp-bearer,mcp-server}.spec.ts` (27 tests).

**Deviations from the design above** (details in the B4/B9/B10 notes):

- Route file is `src/app/api/mcp/route.ts`, not `api/mcp/[transport]/route.ts`. With `basePath: "/api"`, mcp-handler only answers the exact path `/api/mcp`, which the `[transport]` layout never routed (every MCP request returned 404, also before this work). Found by the first live e2e run.
- Profile caps are `lean ≤ 100`, `core ≤ 155` (design: 90 / 140); the catalogue came out at 85 / 147 / 178 tools instead of ~75 / ~130 / 175.
- Public tools: 24, not 25 (`register_for_tournament` is not exposed, B5). `suggest_aliases` is tier `read` and `claim_alias` tier `write`, mirroring their REST guards.
- Read-only admin tools (`annotations.readOnlyHint`) accept a `READ`-scope admin token; the B1 ladder otherwise requires `READ_WRITE` for `admin`/`super_admin`.
- `get_public_standings` reads `info.json` then `snapshot/standings` or `snapshot/team-standings`, not `standings.json`. `get_ranking_dataset` takes `{ dataset, query }` validated against the dataset's `*-query.ts` schema.
- `update_event` lists both `GET` and `PUT /api/events/{id}` in `rest[]` (read-merge-write), like `update_tournament` and `update_player`.
- The registration loop lives in `src/lib/mcp/server.ts` (testable through the SDK); the route only builds one memoised handler per profile. `tools.ts` keeps the seven DB-direct public tool bodies, wrapped by `tools/public.ts`.
- Tournament resources delegate to the curated tool handlers (`get_tournament`, `get_standings`, `get_round`, `list_players`) through the registry, as B7 intended.
- Docs table is generated (`scripts/mcp-tool-table.ts` + `src/lib/mcp/tool-table.ts`); `docs-sync.test.ts` checks the doc names every tool and carries the current table.
- Token create/revoke transactions use a 15 s interactive-transaction timeout (Prisma's 5 s default expired under load in the e2e run).
- Zod v4 keeps a `.default(x)` inside `.optional()` / `.partial()`, and the SDK parses every call through `inputSchema`. `update_tournament` and `create_tournament` used to inject `visibility: "PUBLISHED"` this way (a DRAFT tournament went public on any update); the common-field shape now unwraps `ZodDefault`. `__tests__/tools/input-defaults.test.ts` lists, per tool, every key that parsing fills in and fails on anything undocumented; the test helper `run()` parses args through `inputSchema` like the SDK (`runRaw` skips that).
- Compact shapes (`trim.ts`): `get_round` marks a team round by the presence of `teamPairings` (the route sends it only for team types) and keeps home/away `members[].playerId` plus per-board `broadcastGameId`; `get_standings` trims WAM `groups[].standings` tables and keeps `exitStageName`, `exitRank`, `playoffRank`, `stillCompeting` and the group fields of `view=final` entries. File-too-large errors name the REST URL with its query string.

**Known issues outside this work** (not fixed here):

- `DELETE /api/tournaments/{id}` returns 500 for a team tournament with generated rounds: `TeamPairing.homeTeamId` / `awayTeamId` reference `Team` with `ON DELETE RESTRICT`, so the tournament cascade fails. `delete_tournament` passes the 500 through. The e2e cleanup helper `deleteUserCascade` now deletes rounds first.
- These GET routes use the mutation guard (`requireTournamentAccess`), so read-only foreign arbiters (and READ_ONLY collaborators) get 403 even though the catalogue tier is `read`: `T/registrations`, `T/check-ins`, `T/disputes`, `T/export/backup`, `T/backups`, `T/backups/{backupId}`, `T/broadcast/sources`, `T/broadcast/games`, `T/images`, `T/collaborators`, `T/team-registrations`, `T/audit` (plus `T/images/{imageId}/file`, which MCP excludes as a browser asset). The matching tools (`list_registrations`, `list_check_ins`, `list_disputes`, `export_backup`, `list_backups`, `get_backup`, `list_broadcast_sources`, `list_broadcast_games`, `list_tournament_images`, `list_collaborators`, `list_team_registrations`, `get_audit_log`) pass that 403 through.
- Site header (`header.bg-top`): for ADMIN users the `md:flex` nav links overflow horizontally between roughly 768 px and 1550 px on every page, and the user-name span in the user menu fails the axe colour-contrast rule. Both pre-date this work; the token-page UI spec excludes the header from its axe scan and clips it while measuring page overflow (see `e2e/tests/ui/api-tokens/tokens-page.spec.ts`).
