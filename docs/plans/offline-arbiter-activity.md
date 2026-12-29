# Per-arbiter activity log of the offline app's contacts with openpairing.org

## Context

The offline binary runs without an account. Everything it does *with* the hosted server (connect, checkout, push, check-in, release, upload, payload re-download, DWZ / Elo rating-list download) needs a signed-in account. Today (Phase 3c of `docs/plans/offline-single-binary.md`) the server keeps only anonymous daily totals (`OfflineStatDaily`) and, per installation, the account that synced *last* (`OfflineInstallation.lastSyncUserId`). There is no answer to "what is arbiter X doing with the offline app".

Decided by the user (2026-12-19):

1. **Activity log**: one stored row per operation (who, when, what, which tournament / event / rating list, which installation and version).
2. **Retention 24 months**, nightly prune; privacy page updated.
3. **Rating lists need an arbiter account** (today any signed-in account, also PLAYER).
4. Also recorded: **connect**, **refused attempts** (with the refusal code), **status polls** (as a per-day counter, not a row each).

Out of scope: an arbiter-facing view of their own log; changes to the anonymous hello; any change in the offline profile's behaviour other than the explained 403 for rating lists.

## Working rules

- Git worktree (CLAUDE.md), branch from `master`. Finalized plan committed as `docs/plans/offline-arbiter-activity.md` (this file's content + the migration impact statement below) and a pointer line in `docs/plans/offline-single-binary.md`.
- **Model split (user, fixed):** plan = Fable (main session, this document). Code = Opus subagent (`Agent` with `model: "opus"`), one per phase, briefed with this plan. Review = Fable (main session reads the diff and runs the gate itself, after every phase). Fixes of the review findings = Opus subagent again. The main session writes no product code.
- Local commit after every phase (after its review fixes), before the next phase's agent starts; no push without go.
- Isolation rules of `src/lib/offline/CLAUDE.md`: all new code inside the offline folders (`src/lib/offline/`, `src/components/offline/`, `src/app/**/offline/**`); **no new seam**. Hosted profile only: recording does nothing and the new routes / pages answer 404 in the offline profile.

## Design

### Data (one additive migration `offline_activity`, two new tables)

`OfflineActivity` — one row per recorded operation:

| column | notes |
|---|---|
| `id` cuid, `at` timestamp(3) | |
| `userId` → `User`, **`ON DELETE CASCADE`** | personal data goes with the account (the anonymous daily totals stay) |
| `kind` text | `connect`, `checkout`, `push`, `checkin`, `release`, `payload`, `upload`, `ratingListList`, `ratingListDownload` |
| `outcome` text | `ok` (2xx) / `refused` (4xx) / `error` (5xx) |
| `status` int, `code` text? | HTTP status; the refusal's `code` from the JSON body (`ALREADY_CHECKED_OUT`, `RATE_LIMITED`, `SYNC_NOT_ALLOWED`, …) |
| `source` text | `app` (valid `x-openpairing-*` headers) / `web` (dashboard, token script) |
| `installationId`, `appVersion`, `os` text? | from the headers; plain text, no FK (installations are pruned separately) |
| `device` text? | the device name of checkout / upload bodies |
| `targetType` text?, `targetId` text?, `targetName` text? | `tournament` / `event` / `ratingList`; the name is a snapshot (no FK: the target may be deleted later) |

Indexes: `(userId, at)`, `(at)`.

`OfflineUserStatDaily` — `(userId → User CASCADE, day date, kind text)` PK, `count`. Holds the status polls (`kind = "status"`, app source only: the dashboard banner polls the same route and is not an offline interaction). Atomic upsert like `incrementDaily`.

Both gated by the existing switch `offline.statsEnabled`.

**Migration impact** (prisma/CLAUDE.md ritual): two `CREATE TABLE`s. Survives: every existing row and column. Changes: nothing existing, no backfill. Locks: none on existing data except `SHARE ROW EXCLUSIVE` on `"User"` for the two FK creations (empty tables, milliseconds). Rollback: `DROP TABLE` both + `prisma migrate resolve --rolled-back`; nothing else reads them and the writer swallows its errors. PGlite: tables exist, stay empty. `User` gets two back-relations only. Check `sync-columns.ts` / `backup-fields.ts` pinning tests: both models hang off `User`, not a tournament — expected to need no entry; confirm by running those tests.

### Recording — one wrapper, no per-return edits

New `src/lib/offline/activity.ts`:

- `noteSyncActor(request, { userId, targetType?, targetId?, targetName?, device?, skip? })` — stores the actor in a `WeakMap<Request, …>`. Called by each route right after its auth guard succeeded.
- `tracked(kind, handler)` — wraps the **outside** of `route(...)` (`export const POST = tracked("checkout", route(…))`), so it sees the final `Response` of every path: success, `refusalResponse`, `exit()` (rate limit, `SYNC_NOT_ALLOWED`), Zod 400, mapped 5xx. After the response exists: no actor noted (401 / 404 before auth) → nothing; else write one `OfflineActivity` row. `code` is read from `res.clone().json()` only when status ≥ 400 and the content type is JSON (never touches a 200 stream). On 2xx with app headers it also does what `countSync` does today (`recordSync` → `OfflineInstallation` + `OfflineStatDaily`), so **`countSync` / the direct `recordSyncContact` call are removed from the call sites** and existing totals stay identical.
- `kind: "status"` → `OfflineUserStatDaily` increment instead of a row (app source, 2xx).
- Never throws, never fails or delays the operation beyond two short statements (same contract as `recordSyncContact`); returns at once in the offline profile and with statistics off.
- Target names: tournament / event name read by the route where it already loads the row, else one `findUnique({ select: { name } })` inside the recorder (not in the route's transaction).

Routes changed (all inside offline folders):

- `src/app/api/tournaments/[id]/offline/{checkout,push,checkin,payload,status}/route.ts`
- `src/app/api/events/[id]/offline/{checkout,push,checkin,payload,status}/route.ts`
- `src/app/api/offline/tournaments/route.ts` (upload; target = the created tournament)
- `src/app/api/offline/server/route.ts` (**new**: `connect`). `sync-client.ts:389` is the only caller; the implementer checks how often `binary-sync.ts` calls it — if it is polled (not just connect / page open), collapse to at most one `connect` row per installation and hour.
- `src/app/api/offline/rating-lists/route.ts` (`ratingListList`), `.../[id]/download/route.ts` (`ratingListDownload`; a `?after=` resume passes `skip: true`, as today)

`STAT_KINDS` in `stats.ts` unchanged for the anonymous totals (connect / list are per-arbiter only).

### Rating lists: arbiter only

Both rating-list routes switch `requireAuth()` → `requireArbiterOrAdmin()` (`src/lib/auth-helpers.ts:249`). A non-arbiter gets 403; the refusal is recorded. In the binary: `binary-rating-lists.ts` / `rating-lists-card.tsx` show an explained message ("the connected account is not an arbiter account", new key in `offlineSync`) — the connect answer already carries `canManageTournaments`, so the card can say it before any request. User guide `/help/offline` (DE / EN) and the doc comments of both routes updated.

### Reading — Admin → System, SUPER_ADMIN

New `src/lib/offline/activity-read.ts` (pure shaping + Prisma reads, like `stats-read.ts`):

- `loadArbiterSummary(client, { page, pageSize, q })` — per account: name, email, role, installations used (distinct `installationId`), first / last activity, counts per kind (last 90 days and total), refused count, status polls. **Paginated** (system-wide user list → CLAUDE.md pagination rule; `src/lib/pagination/pagination-state.ts`).
- `loadArbiterActivity(client, userId, { page, kind?, outcome? })` — the timeline, newest first, paginated; plus the installations seen for this account and the status polls per day.
- `activityCsvRows(client, { userId?, from?, to? })`.

UI:

- `src/components/offline/offline-stats-card.tsx`: new section "Arbiters" — the 10 most recently active accounts (name, last activity, operations 90 d, refused 90 d) + link "All arbiters". The existing `lastSyncUserId` data is not duplicated.
- New pages (in an `offline/` folder → no seam): `src/app/(dashboard)/admin/offline/arbiters/page.tsx` (paginated table, search) and `.../arbiters/[userId]/page.tsx` (summary tiles, installations, timeline with kind / outcome filter, status polls per day, CSV link). Server components; guard as the system page (SUPER_ADMIN, `notFound()` in the offline profile). Timeline rows link to the tournament / event when it still exists.
- New route `GET /api/offline/stats/activity.csv` (SUPER_ADMIN, 404 in the offline profile; modelled on `stats/daily.csv/route.ts`).

### Housekeeping that the repo's ratchets demand

- `src/lib/jobs/offline-stats-prune.ts`: delete `OfflineActivity` rows with `at` older than 24 months and `OfflineUserStatDaily` days older than 24 months (job stays self-contained, no offline import).
- `src/lib/mcp/api-catalog.ts`: `activity.csv` → `EXCLUDED_ROUTES` reason `offline-stats`. `src/lib/offline/lan-routes.ts`: `/api/offline/**` already OWNER; add the rule for `/admin/offline/**` if the table has no covering pattern (its test tells).
- `src/app/datenschutz/page.tsx` + `messages/*.json` `legal.datenschutz.s17Content`: replace "we store which account synced last" by the real list (per operation: account, time, kind, tournament / event / rating list, installation number, version, outcome; 24 months; deleted with the account; no IP address). Author in `de` + `en`, propagate to all 31 locales; new keys in `offlineStats` (arbiter tables, kinds, outcomes) and `offlineSync` (the 403 text) likewise — parity test `src/i18n/__tests__/translations.test.ts`.
- `src/lib/offline/stats.ts` header comment and `CODEMAP.md` (`offline/` line: `activity.ts`, `activity-read.ts`).

## Phases

Each phase: Opus codes → Fable reviews (diff + gate) → Opus fixes the findings → Fable re-checks → commit.

1. **Schema + recorder**: migration, `activity.ts`, unit tests (wrapper outcomes: ok / refused with code / error / no actor / skip / offline profile / stats off / never throws), integration tests (concurrent status increments, cascade on user delete, prune).
2. **Routes**: wrap the 13 route files, `connect`, arbiter gate on rating lists + the binary's explained 403. Existing tests that assert `countSync` totals must stay green unchanged; tests using a PLAYER for rating lists are edited (behaviour change, stated in the commit).
3. **Admin UI + CSV + prune + privacy text + i18n + docs.**
4. **Final gate** (Fable, main session): the whole verification list below on the finished tree, a full review of the branch diff; findings fixed by Opus; commit.

## Verification

- `npx vitest run src/lib/offline src/app/api/offline src/components/offline src/i18n` ; `npm run lint` (seams rule: no new importer) ; `npx tsc --noEmit` ; `npm test`.
- `npm run test:integration` on a throwaway PostgreSQL (new integration files + the migration).
- `./e2e/run.sh --start-server -- e2e/tests/api/offline-stats e2e/tests/api/offline-sync` — new api spec: an arbiter's checkout → push → check-in yields three `ok` rows with target and installation; a second arbiter's checkout of the same tournament yields a `refused` row with `ALREADY_CHECKED_OUT`; status polls raise the day counter and create no row; a PLAYER gets 403 on both rating-list routes; statistics off → nothing stored; `activity.csv` is SUPER_ADMIN-only; deleting the account removes its rows.
- `./e2e/run.sh --profile offline` (new routes / pages 404, nothing recorded) and `./e2e/run.sh --driver sync` (real binary client against a hosted server: connect, upload, rating-list download appear under the arbiter; the 7 existing specs stay green).
- By hand: `npm run dev`, Admin → System → "Offline version" → Arbiters → one arbiter's timeline, filter, CSV; UI QA harness of `src/components/CLAUDE.md` for the new components (axe, i18n parity).

## Result

**Phase 1 — schema + recorder.** Migration `offline_activity` (`OfflineActivity`, `OfflineUserStatDaily`, both `ON DELETE CASCADE` from `User`), `src/lib/offline/activity.ts` (`tracked`, `noteSyncActor`, `recordActivity`, `incrementUserDaily`), prune of both tables after 24 months in `jobs/offline-stats-prune.ts`; unit and integration tests (concurrent poll counts, cascade, prune).

**Phase 2 — routes.** The 13 sync route files, `GET /api/offline/server` (`connect`) and both rating-list routes wrapped in `tracked`; `countSync` removed, the anonymous totals unchanged. Rating lists answer 403 `ARBITER_ACCOUNT_REQUIRED` below ARBITER; the binary's card explains it.

**Phase 3 — reading.** `src/lib/offline/activity-read.ts` (`loadArbiterSummary`, `loadRecentArbiters`, `loadArbiterActivity`, `activityCsvRows`, `csvWindow`, `csvSafeCell`); the "Arbiters" section of the card "Offline version" (`offline-arbiters-section.tsx`, 10 most recent accounts, its own empty state outside the card's "nothing counted yet"); pages `/admin/offline/arbiters` (search + pagination in the URL) and `/admin/offline/arbiters/[userId]` (tiles, installations, polls per day, timeline with kind / outcome filter, CSV link), SUPER_ADMIN (`isSuperAdmin` in `src/lib/roles.ts`), 404 in the offline profile; `GET /api/offline/stats/activity.csv`; privacy text s17 in 31 locales; QA checklist `docs/qa/offline-arbiter-activity.md`.

Decisions taken during implementation:

- **Who is recorded.** A route's guard result goes through `attributed()` (`api/tournaments/[id]/offline/_shared.ts`): a success notes the guard's own account; only a 403 resolves the session a second time (`noteRefusedSession`) so that a refused attempt is stored for its account. A 401 / 404 before the guard notes nothing.
- **Collapse.** A successful `connect` and `ratingListList` is stored at most once per account, installation (or the web) and hour (`COLLAPSED_KINDS`, in memory: one replica): the binary asks for both far more often than the arbiter acts. Refusals and errors are always stored.
- **Summary queries.** `loadArbiterSummary` runs five queries: a count and a page query (both aggregate `OfflineActivity` and `OfflineUserStatDaily` per account in one CTE, join `User` for the search — `ILIKE` with `%` / `_` / `\` escaped — and sort by last activity), then three grouped reads limited to the page's accounts. A day with status polls counts as activity at 00:00 UTC. The aggregation reads the whole log (24 months at most); at today's volume no index beyond `(userId, at)` / `(at)` is needed — at a much larger log a per-account summary table would be the fix, not an index.
- **CSV window.** `from` / `to` are whole UTC days, inclusive, default the last 90 days; a window longer than 366 days (`CSV_MAX_WINDOW_DAYS`) or reversed answers 400 `CSV_WINDOW_TOO_LONG` / `CSV_WINDOW_ORDER` — never a silently cut file. Every cell is neutralised against spreadsheet formulas (a leading `=`, `+`, `-`, `@`, tab or CR gets a `'`): device labels and target names are typed by arbiters.
- **404 in the offline profile.** A `notFound()` inside a dashboard page answers 200 once the layout has streamed (finding 72 of `docs/plans/offline-single-binary.md`). The pages keep their `notFound()`, and the proxy rule of `src/lib/offline/request-guard.ts` gained the mirror of the offline-only pages: `HOSTED_ONLY_PAGES = ["/admin/offline"]` is rewritten to the not-found path in the offline profile (after the request refusals), a real 404.
- **SUPER_ADMIN check.** `isSuperAdmin(role)` added to `src/lib/roles.ts` (no inline role comparison in the new pages).
- **Found on the way.** The open-checkouts table's sr-only header label is absolutely positioned and escaped its non-positioned scroll box: with an open checkout, Admin → System was 110 px wider than a 375 px phone (the Phase 3c card spec failed whenever another spec held a checkout). Fixed with `relative` on that scroll box and on every new one.

