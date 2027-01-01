# CLAUDE.md

@AGENTS.md
@CODEMAP.md

OpenPairing2 — chess tournament management (Swiss, Round-Robin, KO; individual + team).

## Workflow

- **Always work in a git worktree.** Multiple Claude Code tabs run in parallel against this repo, so editing the main checkout directly causes mid-edit conflicts, npm/Prisma state clobbering, and branch stomping. Create or enter a worktree before any edit — never touch the primary working tree.

## Scoping & nested guides

Initialize Claude inside the most specific subdirectory you're working in — nested `CLAUDE.md` files load on top of this one and add area-specific rules:

- `src/lib/CLAUDE.md` — business-logic conventions (Zod, tests, error shape)
- `src/lib/pairing/CLAUDE.md` — bbpPairings, JaVaFo, FIDE C.04, DSB board-order
- `src/lib/knockout/CLAUDE.md` — KO brackets, grand-final modes, double-elim ban for teams
- `src/lib/reports/CLAUDE.md` — report types, the HTML and Excel report registries, adding a report type
- `src/lib/tiebreak/CLAUDE.md` — how to add a tiebreak (registry pattern)
- `src/lib/kiosk/CLAUDE.md` — snapshot pattern, anonymous result-submit
- `src/lib/online/CLAUDE.md` — online play: pure engine vs writers, game-row locks, single replica, settle, broadcast mirror
- `src/lib/mcp/CLAUDE.md` — MCP server: tool registry, REST catalogue, how to add a tool
- `src/lib/league/CLAUDE.md` — team leagues: season / division model, clubs and officials (scoped grants, the director's delegation), squads and lineups, match reports and held results, public visibility rules, Portal64 oracle
- `src/lib/offline/CLAUDE.md` — the offline profile and single binary: seams, finding 31 (traced paths), PGlite single session, the disk guard, the LAN route table, the sync payload classification, the launcher's exit codes and backups, how to run the suites
- `src/app/api/CLAUDE.md` — REST conventions, auth helpers, i18n error messages
- `src/components/CLAUDE.md` — UI/UX QA harness (matrix, axe, snapshots, i18n parity)
- `e2e/CLAUDE.md` — Playwright layout, `api` vs `ui` projects
- `prisma/CLAUDE.md` — migration authoring + production-data impact ritual

Skills under `.claude/skills/` cover repeatable flows (`add-tiebreak`, `add-api-route`, `add-tournament-type`, `add-rating-list-parser`).

## Top-level commands

```bash
npm run dev                # localhost:3000
npm run dev:local          # the same on an embedded database with test accounts and the account switcher
npm run build
npm run lint
npm test                   # vitest run
npm run test:watch
npx vitest run src/lib/<area>  # scope to a directory
npm run test:e2e           # full Playwright, against a production build (e2e/run.sh --start-server)
npm run test:e2e:api       # api project only (no browser)
npm run test:e2e:ui        # ui project only
./e2e/run.sh --start-dev -- <spec>   # one spec against the dev server (see e2e/CLAUDE.md)
./e2e/run.sh --profile offline       # the same specs, production offline build on PGlite (--start-dev: next dev)
./e2e/run.sh --driver sync           # offline sync between a hosted and an offline server
./e2e/run.sh --driver binary [--target win-x64]   # the offline single-file binary
npm run seed
npm run install-bbp        # download bbpPairings binary
npx prisma migrate dev --name <name>
npx prisma generate
docker compose up -d       # PostgreSQL
```

## Stack

Next.js 16 (App Router) + TypeScript · Prisma 7 / PostgreSQL 16 (client → `src/generated/prisma`) · NextAuth v5 (JWT + Credentials, bcryptjs) · Zod v4 + React Hook Form · Tailwind v4 + shadcn/ui (Base UI preset) + Lucide · TanStack Table · @dnd-kit · next-intl (31 locales, DE default; cookie `NEXT_LOCALE`, no URL prefix; full list + RTL set in `src/i18n/config.ts`) · Vitest (globals, `@` → `src/`) · Playwright · bbpPairings v6 binary.

## Accounts and rights

One kind of account (`ACCOUNT_ROLE` in `src/lib/roles.ts`, stored as `ARBITER`; `PLAYER` / `VIEWER` are former values treated the same): plays and runs its own tournaments. Rights come from the tournament: its creator, its collaborators, nobody else (no read-only view of others' tournaments). ADMIN (all tournaments/events/rating-lists, manage non-admin users) · SUPER_ADMIN (only role that promotes admins, touches `/api/admin/system`, or runs destructive jobs). See `docs/plans/one-account.md`.

Use `canManageTournaments(role)` from `src/lib/auth-helpers.ts` in pages and API guards — never compare role strings inline. Read vs write: `requireTournamentAccess` guards mutations, `requireTournamentReadAccess` GET routes; both admit the same people.

## Cross-cutting conventions

- **Plans**: finalized plans go in `docs/plans/<kebab-case>.md`. Parked designs the user called "too complex" keep a top-of-file `> **Status: NOT IMPLEMENTED**` banner — don't delete, don't ship.
- **All seven tournament types**: any feature touching tournament setup, pairings, or rounds must cover every `TournamentType` (`SWISS`, `ROUND_ROBIN`, `WAM`, `KNOCKOUT`, `SWISS_TEAM`, `RR_TEAM`, `KNOCKOUT_TEAM`). Justify exclusions concretely. `KNOCKOUT` covers two grand-final variants × single/double = three configurations; `KNOCKOUT_TEAM` covers single-elim only. Classify types only through `src/lib/tournament-types.ts` (family predicates such as `isTeamSystem`, or `isSystem(x, ...)`), never inline `=== "SWISS"` or redeclared sets — ESLint enforces it.
- **Pagination scope**: required for searches against external/large pools (DSB lists, system-wide user search). In-tournament data is bounded at ≤500 by design — paginating it would break the pairing engine, exports, and standings.
- **No silent truncation**: when a search/list UI hits a cap, the fix is pagination, not a higher cap.
- **Sweep adjacent surfaces**: when fixing one UX gap (missing tooltip, help text, empty state, error copy), audit sibling fields/components in the same form/tab/family.
- **Migration impact**: before any Prisma migration (even `migrate dev`), state in the plan/PR what survives, what changes, lock type/duration, rollback path.
- **i18n**: client → `useTranslations()`; server → `await getTranslations()`; API routes → `await getTranslations("common")` for error messages. We ship **31 locales** (`messages/*.json`, DE default); `de` and `en` are the hand-authored source-of-truth bundles and the other 29 are kept at key-parity with `en.json` (enforced by `src/i18n/__tests__/translations.test.ts`). Author new keys in `de` + `en`, then propagate to all locales — they must land in every file or the parity test fails. Locale list, RTL set (`ar`), and labels live in `src/i18n/config.ts`. Static metadata/manifest is hardcoded German (static exports can't use translations).
- **Real-world fixtures**: file-format I/O tests split `__tests__/fixtures/` into `real/<producer>/` (downloaded from each real producer the feature must support — Swiss-Manager, SwissChess, Lichess, JaVaFo, bbpPairings, chess-results.com — each with `expectations.json` and `README.md` noting source URL + download date) and `crafted/` for hand-built anomalies. One parametrized smoke test per producer.

## Patterns

- **API**: every handler is `export const GET = route("GET /api/…", { ns }, async (request, params) => …)` from `src/lib/api/route.ts`: guards unwrapped with `authed(await requireTournamentAccess(id))`, body read with `parseBody`/`readJson`+`validate` (Zod errors → 400 `{ error, details: issues }`), no hand-written catch — `route()` maps errors and sends every 5xx through the admin-alerting `errorResponse`. See `src/app/api/CLAUDE.md`.
- **Forms**: Zod + React Hook Form + `@hookform/resolvers`. Toast via `sonner` (never `alert()`).
- **Tests**: `__tests__/` alongside source. Pure functions in `src/lib/` are primary targets.

## Search & exploration

For broad codebase exploration or "where does X live" questions, spawn the Explore subagent (read-only, doesn't pollute the parent context). For known paths, use `Read` / `grep` directly.
