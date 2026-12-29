# Maintainability refactoring: the five biggest issues

> Everything still open after this work and its follow-up fix rounds: [open-issues-after-refactoring.md](open-issues-after-refactoring.md).

## Context

The repo (1,217 prod files, ~239k lines, 1,048 vitest files, 159 e2e specs) has grown feature by feature. Exploration found the same five structural problems behind most of the maintenance cost: every change must be repeated in several places, and the largest files mix I/O, rules and rendering. Goal: remove that duplication without changing behaviour, and add lint guards so the old patterns cannot return.

Decisions taken with the user:

- Scope: the five issues below, full sweep of every affected file, ESLint guard per issue.
- No functional change, except four approved ones (all in issue 2): malformed JSON body returns 400 everywhere (today 500 in 90 routes); Zod `details` is always the Zod issues array (today 5 shapes); every 5xx goes through the admin-alerting `errorResponse`; the public ical route answers an unknown slug with 404 instead of 500 (approved by the user on 2026-11-28).
- One worktree branch per issue, in dependency order.
- Fable plans and reviews; Opus agents implement; Opus fixes review findings with TDD (red commit, then green commit).

## The five issues

| # | Issue | Evidence | Branch |
|---|---|---|---|
| 1 | TournamentType / stage-system checks scattered | 135 inline `=== "TYPE"` in 44 files; team-type set redeclared 8 times; 3 different `isTeamStageSystem`; stage-or-type ternary open-coded ~10 times | `refactor/tournament-type-predicates` |
| 2 | API route boilerplate | 221 routes; 167 hand-written guard unwraps; ~195 hand-written 500s; ~110 hand-written 400s; `errorResponse` used by 7 routes | `refactor/api-route-helpers` |
| 3 | Report / standings / crosstable loading duplicated | Excel route: one 1,102-line GET with two ~72% identical 15-case switches; reports page 1,497 lines with 38 dispatch branches; standings dispatch written 6 times; crosstable load 5 times | `refactor/report-loading` |
| 4 | Business logic inside routes | rounds route 910 lines (PATCH 497), 12 transactions; result writes in 8 routes with no lib service; stage logic files living under `src/app/api` | `refactor/route-logic` |
| 5 | God components, no client API helper | pairings-view 2,214 lines (one 1,695-line component, 25 useState); player-table 1,595; tournament-form 1,559; 207 raw `fetch` in 99 files | `refactor/client-api-and-components` |

Branches stack: each starts from the previous branch tip. Nothing is pushed or merged to master without the user's word.

## Process per branch

1. Fable creates the worktree (never edit the primary checkout) and, on branch 1, commits this plan as `docs/plans/maintainability-refactoring.md`.
2. Step 0 (one Opus agent): characterization tests and helper foundation. Committed before any code moves.
3. Sweep batches: Opus agents (`model: opus`) on disjoint file sets, parallel where listed. Each agent reports a per-site table (`file:line | before | after`) for anything that is not a pure move.
4. Gate: `npx next typegen && npm run typecheck && npm run lint && npm test`, plus the e2e subset named per issue (per-worktree throwaway DB, as in the Alex-requests recipe).
5. Fable reviews the whole branch diff, test changes separately from prod changes.
6. Opus fixes each finding with TDD: failing test commit, then fix commit.
7. Lint guard flips from pending-list to full `error`; docs and skills updated.

Rules for every agent: move code verbatim; do not "improve" while moving; never rebaseline a snapshot; any intentional difference goes in the report.

## Issue 1: one source of truth for type classification

Keep `src/lib/tournament-types.ts` (type-only imports, safe for client components) and extend it:

- Sets: `TOURNAMENT_TYPES`, `STAGE_SYSTEMS` (adds `PLACEMENT_BRACKET`), `TEAM_TYPES`, `INDIVIDUAL_TYPES`, `KNOCKOUT_TYPES`, `SWISS_TYPES`, `ROUND_ROBIN_TYPES`.
- Predicates over `PairingSystem | string | null | undefined`: `isTeamSystem`, `isIndividualSystem`, `isKnockoutSystem`, `isBracketSystem` (includes placement bracket), `isSwissSystem`, `isRoundRobinSystem`, `isSystem(x, ...literals)`, `entrantKind`.
- `effectiveSystem(tournament, stage?)` and `isTeamContext(tournament, stage?)` for the stage-or-type ternary; move `STAGE_SYSTEM_BY_TOURNAMENT_TYPE` here and re-export from `src/lib/stages/mapping.ts`.
- `assertNever`. `isTeamTournament` / `isKnockoutTournament` stay as aliases; unused `isIndividualTournament` is deleted.

Rewrite rule (must preserve the exact set each site matches today): whole family → family predicate; single identity → `isSystem(x, "WAM")`, never widened (`ROUND_ROBIN` alone is not `isRoundRobinSystem`); repeated compound → one local const (the 8 `ROUND_ROBIN && rrMode !== "manual"` sites in pairings-view); dispatch over 3+ types → `switch` with `assertNever`. `case` labels stay legal.

Steps:

- A0: extend module; truth-table, partition (against the Prisma enum) and legacy-equivalence tests; ESLint `no-restricted-syntax` block (string comparison against the 8 literals, redeclared team sets, `endsWith("_TEAM")`) with a pending-directory list; replace the 4 enum literal lists (`validations/tournament.ts:12`, `validations/backup.ts:119`, two `api/public/tournaments` routes).
- A1 `src/lib` (~20 files, incl. `kiosk/snapshots.ts`, `stages/**`, `tournament-conversion.ts`, `tournament-status.ts`) · A2 `src/app/api` (12) · A3 `src/components` (12) · A4 pages (7). Parallel.
- A5: remove pending list and the equivalence test; update root `CLAUDE.md` and `.claude/skills/add-tournament-type`.

E2E gate: `npm run test:e2e:api`, `npm run test:e2e:ui`.

## Issue 2: API route helpers

> **Status: IMPLEMENTED** on `refactor/api-route-helpers`. All 218 `src/app/api/**/route.ts` handlers use `route()`. Three files are exempt with reasons (`auth/[...nextauth]`, `mcp`, `health`; listed in `src/app/api/__tests__/route-helper-exempt.json`). The ESLint route block and the contract-sweep test are at `error` with no pending list. Conventions now live in `src/app/api/CLAUDE.md`. The original design follows the outcome below.

### Outcome

Approved behaviour changes (the only intended differences):

1. A malformed JSON body answers 400 (`readJson` / `parseBody`) instead of 500.
2. Zod `details` is always the issues array. Routes that never sent details keep none (`details: false`).
3. Every 5xx goes through `errorResponse` (JSON body, admin alert). 4xx answers never alert. Lib code that builds its own 5xx calls `notifyErrorResponse` (the round-generation prelude's `{ code, error }` stage failures).
4. `GET /api/public/tournaments/[slugOrId]/ical` answers an unknown slug with 404 instead of 500 (approved by the user on 2026-11-28).

Deviations from the original design:

- No `domain-errors.ts` registry. Only three domain errors mapped identically in more than one route. Routes map them locally with the `onError` option or an inner catch.
- New options: `validation` (message for a stray `ZodError`) and `details: false` (keep a 400 without details). `onError` runs before the ZodError/ApiError defaults.
- Three routes are exempt (see above).
- The plain-text 5xx bodies of the feed routes (`tournaments.ics`, `tournaments.rss`, the arbiter ics/rss feeds, `ical`) and of the TRF, DWZ, Excel and rating-report exports are now JSON `{ error }` from `errorResponse`.
- Routes that had no try/catch (they fell through to Next's empty 500) now return the JSON 500 and alert.
- Added `isRecordNotFound` (P2025) next to `isUniqueViolation`. Both are banned as inline literals in route files.
- `checkOwnership` was **not** deleted, although the plan said it was unused: no route imports it, but the event edit page and `dashboard-event-strip` do.
- `public/stats`, `public/activity` and `public/leaderboards` exported `revalidate`, but their old up-front `getTranslations()` read `headers()`, so they always ran per request. `route()` translates lazily, so they now carry an explicit `dynamic = "force-dynamic"` in place of the never-effective `revalidate`. Rule and test: `src/app/api/CLAUDE.md`, `src/app/api/__tests__/segment-config.test.ts`.

### Original design

New `src/lib/api/route.ts` (imports only next/server, next-intl/server, zod, `api-error`, `db-errors`):

- `route(label, { ns, onError? }, handler)` used as `export const GET = route(...)`. Catches: route exit → its response; `ZodError` → 400 with `details: issues`; `ApiError` → its status; else `errorResponse(500, t(ns)("internalServerError"))`.
- `authed(guardResult)`, `pass(response | null)`, `readJson`, `validate`, `parseBody`, `parseRoundNumber`, `exit`, `isRouteExit`.
- `src/lib/api/domain-errors.ts`: registry mapping the bespoke lib error classes to status + message key, each entry copied from the route that maps it today.

Constraints found in the code, which the design respects:

- Routes keep importing and calling the guards themselves (110 tests mock `auth-helpers`; 32 tests grep route source for guard names).
- Body parsing stays lazy and in place (tests assert auth runs before parse; some routes return 404/409 first).
- The wrapper only calls `request.json()` and `NextResponse.json()` (124 tests mock `next/server` minimally).
- Each route keeps its own translation namespace and keys (`common` and `apiError` differ in `ro.json`). Namespace merge is a follow-up.
- Only 5xx go through `errorResponse`; 4xx do not start alerting. Stage routes keep `{ code, error }`.
- Replace 14 inline `P2002` checks with `isUniqueViolation()`; delete unused `checkOwnership`.

Steps:

- B0 (serial): helpers; red tests for the three approved changes (`src/lib/api/__tests__/route.test.ts`, source-scan `src/app/api/__tests__/contract-sweep.test.ts`, one e2e posting `"{"`); set `ADMIN_NOTIFICATION_ENABLED=false` in the vitest env; ESLint block for `src/app/api/**/route.ts` (no literal `status: 500`, no `"error" in`, no `.flatten()`, no `export async function GET|POST|…`, no `'P2002'`) with a pending list; convert 5 exemplar routes; update the tests that regex `export async function` and `"error" in authResult`.
- B1 rounds · B2 players/registrations/teams · B3 stages/standings/export/backups · B4 remaining `tournaments/[id]` · B5 `tournaments/*`, events, rating-lists · B6 public · B7 admin/users · B8 account/me/internal/rest. Parallel, ≤30 files each. Agents grep each file for nested `catch` so a route exit is never swallowed.
- Final: remove pending list; rewrite `src/app/api/CLAUDE.md`, `src/lib/CLAUDE.md` error bullet, `.claude/skills/add-api-route` (its current example is already wrong).

E2E gate: `npm run test:e2e:api`. MCP catalogue and api-token tests must stay green (`npx vitest run src/lib/mcp src/lib/api-token`).

## Issue 3: report, standings and crosstable loading

> **Status: IMPLEMENTED** on `refactor/report-loading`, behaviour-preserving with no approved behaviour changes. The characterization suites committed first (C0) pass at the end with their test files, fixtures and snapshots unchanged. Divergences and bugs they uncovered are pinned, not fixed; see "Follow-ups recorded, not done here". How to add a report type now: `src/lib/reports/CLAUDE.md`. The original design follows the outcome below.

### Outcome

Per step:

- **C0 characterization** (test-only commits, 1,011 tests): Excel route cell dump (values, numFmt, merges, widths) over report type × tournament type × single/bulk plus multi-stage (`excel-characterization.test.ts`); the classic standings route dispatch for all seven types (`standings-classic-route.test.ts`); full kiosk snapshot objects (`snapshots-characterization.test.ts`); the score-mapping and score-format equivalence table (`src/lib/__tests__/score-equivalence.test.ts`); the dashboard reports page per report type × tournament type × single/bulk, rendered for real with react-dom `prerender` against an in-memory db and stand-in calculators (`src/test/report-page-harness.tsx`, `reports-page-characterization.test.tsx`); and the dashboard standings, public standings and public crosstable pages.
- **C1 Excel**: `src/lib/export/excel-reports.ts` holds the one tournament include, the per-request `ExcelReportContext`, the shared pure data builders (norm eligibility and achievers, arbiter/IT1 info, player cards, rating report, individual and team crosstable rows) and the `EXCEL_REPORTS` registry. Both of the route's switches became lookups. The route went from 1,163 to ~280 lines and keeps auth, the queries, the mode guards and the response.
- **C2 standings**: `src/lib/standings/` with `loadClassicStandings` (type-specific calculators) in `classic-standings.ts`, `loadScoreStandings` (score calculators, exact caller arity) in `score-standings.ts`, and `load-standings.ts` re-exporting both. Classic: the standings API route tail and the dashboard standings page (fetch hoisted from the nested views into the page). Score: the public standings page, the kiosk standings and crosstable snapshots, the public crosstable page, the reports crosstable view and the stage path (`src/lib/stages/standings.ts`).
- **C3 category filter**: `src/lib/category/load-filter.ts`. `loadCategoryPlayerMap` is used by the dashboard standings page, the public standings page and the kiosk. `filterRowsByCategoryId` replaces the identical blocks of the public page and the kiosk. The dashboard keeps its own category resolution from the preloaded configs.
- **C4 crosstable rounds**: `src/lib/reports/crosstable-rounds.ts` (`loadCrosstableRounds`, `loadTeamCrosstableRounds`), adopted by the kiosk crosstable snapshot, the public crosstable page and the reports crosstable view. Callers keep their own row mapping.
- **C5 reports page**: the 11 data-loading sub-views moved verbatim to `reports/_views/`. `REPORT_VIEWS` (`_views/registry.tsx`) is a total `Record<ReportType, ReportViewDef>`, and the single path and bulk print are lookups (`renderBulkEntry` in `_views/bulk-entry.ts` for bulk entries). The page went from 1,470 to ~240 lines.
- **C6 helper merges**: `formatPoints` became a re-export of `formatScore` (the name is kept for its importers). The two kiosk-local `formatScore` copies and the IT1-local one now use `reports/format`. The TRF-local result-to-points table now uses `converter.gameResultToScore` / `gameResultToBlackScore`. Not merged, each with a comment naming the difference: the two result-display tables (print reports vs pairing UI, renamed `REPORT_RESULT_DISPLAY`), `tiebreak/score` (scoring scale; HALF_POINT_BYE for black), profile `scoreFromResult`, DWZ `resolveScores`, legacy-import `formatPoints`, `formatProgressPoints`, and the portal, submissions-table and result-route label copies.

Deviations from the original design:

- C0 replaced the e2e golden of report HTML with the vitest `prerender` page harness: it is deterministic, covers every report × tournament type × mode, and records the db and calculator call log. Characterization of the dashboard/public standings and public crosstable pages was added.
- The Excel registry is total and self-describing: `Record<ReportType, ExcelReportDef | null>`. An explicit `null` marks the four print-only types. The route's bulk/KO/pipeline guards read the `wholeTournamentTable` and `bulkRequiresRoundData` flags on each entry instead of two string lists in the route. Guard order and conditions are unchanged. (Later, on `fix/final-followups`: `bulkRequiresRoundData` was removed, bulk entries are gated by `REPORT_TYPES[].roundSpecific` like bulk print, and the registry's type is derived from `PRINT_ONLY_REPORT_TYPES` in `src/lib/reports/excel-support.ts`, so its `null` entries are fixed; see items 1, 2, 8, 12 and 21 below.)
- The bulk-print round gate reads `REPORT_TYPES[].roundSpecific`. The view registry's copy of it (`bulkRequiresRound`, same six types) was removed.
- Each standings loader got its own module, so score-only callers no longer load the WAM and knockout calculators. The crosstable round loader is a sibling of `crosstable.ts`, not inside it, because tests mock `@/lib/reports/crosstable` with a factory.
- The review pass also put the report header type (`ReportTournamentInfo`) and `PlayerCardData` in `src/lib/reports/types.ts`, removed context fields nothing read (`mode`, `multiStage`; `isKo` and `completedRounds` are route locals), dropped redundant `GameResult` casts, and restored the strict `GameResult` parameter of the score converters (the TRF call site casts locally).
- Plan said 12 sub-views; there were 11 (standings, standings-2col, crosstable, progress, norm-list, FIDE rating report, IT1, IT3, arbiter report, player cards, prize list). The rest render inline from the registry.

### Original design

Finding that limits the scope: HTML and Excel loaders are not equivalent today (different player sets, different WAM calculator, different guards between bulk and single). They are not reconciled; the divergences are recorded as follow-ups.

- C0 characterization (test-only commit): Excel workbook cell dump (values, numFmt, merges, widths) for 15 report types × 7 tournament types × single/bulk plus multi-stage; standings route calculator-call matrix; full kiosk snapshot objects; score-mapping equivalence table over all `GameResult` values; e2e golden of report HTML text per type.
- C1 `src/lib/export/excel-reports.ts`: `EXCEL_REPORTS` registry plus shared builders (norm eligibility, crosstable, player cards, IT1, rating report). The route keeps auth, queries, mode guards and the response; both switches become lookups.
- C2 `src/lib/standings/load-standings.ts`: `loadClassicStandings` (API route, kiosk) and `loadScoreStandings` (Excel, reports, public, kiosk crosstable), built on the existing calculators and `getStandingsCategory`. No new layer over `src/lib/stages/standings.ts`.
- C3 `src/lib/category/load-filter.ts`: shared category player map and filter (kiosk and public are identical; dashboard uses only the map).
- C4 `loadCrosstableRounds` next to `src/lib/reports/crosstable.ts`; callers keep their own row mapping.
- C5 reports page: move the 12 sub-views verbatim to `reports/_views/` and add a view registry; page and bulk print become lookups.
- C6 merge only proven-identical score/format helpers (`formatPoints` → `formatScore`, two kiosk-local copies, `converter.gameResultToScore`, TRF-local mapping). The two `RESULT_DISPLAY` tables disagree on forfeits and stay separate, renamed for clarity.

Batches: C0 → (C1 ‖ C2+C3+C4 ‖ C6) → C5. Not touched: `excel.ts` builders, report/table components, TRF/DWZ/rating-report loads.

E2E gate: reports, export and lifecycle specs.

## Issue 4: business logic out of routes

> **Status: IMPLEMENTED** on `refactor/route-logic`, behaviour-preserving with no approved behaviour changes. The characterization suites committed first (D0) pass at the end with their test files and helpers unchanged. Oddities they pinned are recorded, not fixed; see "Follow-ups recorded, not done here". Where route logic goes now: `src/lib/CLAUDE.md` ("Route logic split"). The original design follows the outcome below.

### Outcome

Per step:

- **D0 characterization** (test-only commits, 219 tests): a call-recording db/transaction proxy (`src/app/api/tournaments/[id]/__tests__/helpers/tx-recorder.ts`, with `team-round-store.ts`) records every db and `tx` call in order. Suites: team result entry and lineup edit, individual result entry, the delete-round guard chain and branches (including the FIDE break-glass), result-submission and dispute round-status behaviour, and the stage close early exits and ranking step.
- **D1 + D2 rounds PATCH**: `src/lib/results/validate.ts` (pure validators returning `{ code, params }`, `classifyChanges`), `round-status.ts` (the four round-status rules, one per writer), `apply.ts` (`tx` writers: individual and board results, lineup, affected match scores, the shared round readers, `writeRoundStatus`). Route 855 -> ~587 lines.
- **D3 disputes and result submissions** adopt the writers: `applyDisputeFinalResult` for disputes (196 -> ~105 lines), `applyIndividualResults` + `submissionRoundStatus` for submissions (116 -> ~98 lines).
- **D4 delete round**: `src/lib/rounds/delete-round.ts` (`roundDeletionPolicy`, `checkRoundDeletable`, `deleteRoundTx`). The five per-type branches became one policy plus one transaction; the guard reads `latestOnly` from the policy.
- **D5 stage helpers**: `stages/_lib.ts` -> `src/lib/stages/pipeline-admin.ts`, `stages/_transition-lib.ts` -> `src/lib/stages/transition-target.ts` (`git mv`). The dead `loadStageRanking` was replaced by `rankStageFromContext(ctx)` (`transition.ts`), used by close and qualifiers.
- **D6 stage close**: `src/lib/stages/close-plan.ts` (`planStageClose`) holds the pre-transaction decision. Close route 520 -> ~327 lines. The three per-branch quota gates became one gate that every branch adopting arbiter-confirmed ids passes. The review pass split the pure override validators out of `transition-target.ts` into `qualifier-overrides.ts` and the `stagesApi` keys into `stage-error-keys.ts`, so the planner has no import chain to `@/lib/db` (pinned by an import-graph test).
- **Review pass**: the i18n keys lib returns for a route to translate are literal unions derived from exported lists; `src/i18n/__tests__/lib-message-keys.test.ts` checks each against `en.json` and `de.json`. Rule inputs use the Prisma enum types instead of `| string`.

Deviations from the original design:

- The PATCH is split into four local functions inside the route file, not into lib handlers: `auto-backup-coverage.test.ts` pins the `createAutoBackup` calls in the route source.
- Two source-text tests were retargeted at the code they pin: `tiebreak-stage-completion.test.ts` (now `src/lib/results/__tests__/`, reads `round-status.ts`), and the close-gate scan, later replaced by behavioural tests in `close-plan.test.ts`.
- The qualifiers preview does not use the planner: it answers the cut as computed, with no overrides to decide.
- The dispute team path shares only part of the writer (result, score recomputation, round readers, `writeRoundStatus`): its read sequence differs from the rounds PATCH (it re-loads the team pairing and reads the round status after the boards), and that sequence is pinned.
- Left alone as planned: `tournaments/[id]/route.ts` PUT, `players/[playerId]`, `regenerate`, and the FIDE break-glass call sites.

### Original design

Source-text tests pin `createAutoBackup`, the `db.$transaction(async (tx)` opener and `logAudit` literals inside route files, so those stay in the route. Lib gets pure validators and `tx`-taking writers; no `NextResponse` in lib.

- D0 characterization: team result entry and lineup edit; delete-round guard order and FIDE break-glass; result-submission round-status behaviour; dispute status behaviour; statement order inside each transaction.
- D1 `src/lib/results/round-status.ts` and `validate.ts` (pure) → rounds PATCH.
- D2 `src/lib/results/apply.ts` (`applyIndividualResults`, `applyTeamBoardResults`, `recomputeTeamMatchScore`, `applyLineupUpdates`); PATCH split into four local handlers.
- D3 disputes and result-submissions reuse D1/D2. The four different round-status rules are kept as explicit options, not unified.
- D4 `src/lib/rounds/delete-round.ts` (`roundDeletionPolicy`, `checkRoundDeletable`, `deleteRoundTx`); DELETE's five branches collapse to policy plus one transaction.
- D5 `git mv` `stages/_lib.ts` → `src/lib/stages/pipeline-admin.ts`, `_transition-lib.ts` → `src/lib/stages/transition-target.ts`; replace dead `loadStageRanking` with `rankStageFromContext(ctx)` used by close and qualifiers.
- D6 `src/lib/stages/close-plan.ts`: `planStageClose` holds the pre-transaction decision of the 440-line close POST.

Left alone, with reason: `tournaments/[id]/route.ts` PUT, `players/[playerId]`, `regenerate` (already delegating, heavily text-pinned), FIDE break-glass call sites (a wrapper would hide the revoke-in-same-transaction property).

Batches: D0 → D1+D2 → D3; D4 after D2 (same file); D5 → D6 independent.

E2E gate: `npm run test:e2e:api` and lifecycle specs.

## Issue 5: client API helper and component split

> **Status: IMPLEMENTED** on `refactor/client-api-and-components`, behaviour-preserving with no approved behaviour changes. The DOM pins and their snapshots are unchanged since the safety-net commit; browser parity specs pass identically against the pre-split code and the split code. Pre-existing bugs found on the way are recorded, not fixed; see "Follow-ups recorded, not done here". How client code calls the API and how components are structured now: `src/components/CLAUDE.md` ("Client data access and component structure"). The original design follows the outcome below.

### Outcome

Per step:

- **E0 safety net** (test-only commits): the scan helper `src/test/read-component-sources.ts` with the `COMPONENT_SOURCES` manifest (every path-pinned scan of the six files reads through it; a guard test later checks that each entry lists every sibling it imports); DOM pins (`src/test/dom-pin.ts` helpers) for `PairingsView` 504 cells (33 distinct digests), `PairingsTable` 100 (45), `TeamPairingsView` 168 (51), `KnockoutView` 168 (31), `PlayerTable` 112 (23) + 280 (35), `TournamentForm` 126 (43) + 378 (87) + 189 (45) + 364 (78), plus full snapshots; the source-text inventory [client-refactor-source-text-tests.md](client-refactor-source-text-tests.md); the Playwright UI baseline on this machine before the split: 44 passed, 12 failed, 1 flaky (57 tests); after the split 45 passed, 12 failed (the same 12).
- **E1** `src/lib/client/api-fetch.ts` (`apiFetch` with `parse` / `errorBody` / `rawBody` / `fetchImpl`) and the ESLint rule `client-api/no-raw-fetch`, at error everywhere once the sweep ended; its raw-call definition is shared with its test through `src/lib/client/raw-fetch-seam.mjs` (only a `fetch` parameter is an injected seam), and the only exemptions are two listed `eslint-disable` comments (defaults of injected seams).
- **E2 sweep**: about 194 call sites in 89 files, one call site per edit; no site left on raw `fetch`.
- **E3 split**: `pairings-view.tsx` 2,232 -> 363 lines (`pairing-types`, `pairings-table`, `round-api`, `round-logic`, `use-round-data`, `use-pairing-editor`, `use-generation-gate`, `use-round-actions`, `generation-dialogs`, `pairings-empty-state`, `round-selector`, `round-toolbar`, `manual-pairing-editor`, `pairings-dialogs`); `player-table.tsx` 1,635 -> 345 (`use-player-actions`, `player-table-{toolbar,column-defs,detail-columns,dialogs,api,types,logic,sort-header}`); `tournament-form.tsx` 1,567 -> 328 and `tournament-wizard.tsx` 897 -> 460 (`src/components/tournament/form/`). `TeamPairingsView` and `KnockoutView` use `round-api`; the team view also mounts the shared `generation-dialogs` and uses `round-logic`.
- **Browser parity specs** `e2e/tests/ui/refactor-parity/` (38 tests: manual editor swap / bye picker / discard / pair the rest / rematch confirm / FIDE break-glass / drag-and-drop; sort warning, unrated lottery, manual round, team generation; result entry with forced JSON and non-JSON failures, reopen, colour swap; delete / reset for SWISS, ROUND_ROBIN, WAM; player table sort / filter / selection / withdraw / delete / bulk / resort / rating update; form save, validation, registration slug; wizard individual and team; knockout result entry and next round). Each asserts the visible outcome and the request it sends; the form PUT and wizard POST bodies were dumped and diffed byte for byte between the two servers. Result against the pre-split code (`refactor/route-logic`) and the split code: 35 passed + 3 expected failures on both, identical bodies. The 3 `test.fail()` tests pin pre-existing bugs (follow-up 13).

Deviations from the original design:

- `parse: "lenient"` was added to `apiFetch` (11 sites read a 2xx body leniently).
- A dedicated ESLint rule instead of a `no-restricted-syntax` selector (flat config would have replaced the tournament-type selectors' options in the same files), with its raw-call definition shared with the test.
- `team-pairings-view.tsx` (944 lines) and `knockout-view.tsx` (788) were not split; they adopt the shared request, decision and dialog modules only.
- No field groups shared between the form and the wizard: their KO / RR / Swiss markup differs (wrappers, help lines, attribute order), and the DOM pins forbid changing either.
- No generate-failure classifier: the source-text tests pin the inline 409 / 400 blocks of each view.
- The player-table split landed in two commits (request module, helpers and types first, then the components).

Hazard: no jsdom; ~25 tests regex the god files by path, and render tests use static markup digests. Handlers become testable only once extracted with an injectable fetch, like the existing `stage-builder-model.ts`.

- E0 safety net: `src/test/read-component-sources.ts` (scan tests read an entry file plus its extracted siblings); DOM-pin tests for `PairingsView`, `TeamPairingsView`, `KnockoutView`, `PlayerTable`, `TournamentForm` across all seven types and the read-only / empty / populated variants; record the Playwright baseline for dialogs and drag-and-drop.
- E1 `src/lib/client/api-fetch.ts`: `apiFetch<T>(url, opts)` → `{ ok: true, data } | { ok: false, status, error, details, body }`. No toasts inside; call sites keep their own toast keys and durations. Options reproduce today's variants (`errorBody: "lenient" | "strict" | "skip"`, `rawBody`, `parse: "json" | "lenient" | "none"`; the survey found 11 sites that read a 2xx body leniently). No data-fetching library, no generic action hook. ESLint guard against raw `fetch` in `src/components` and client files of `src/app`, as `warn` for the pending files (error elsewhere) until the sweep ends.
- E0/E1 records: [client-refactor-source-text-tests.md](client-refactor-source-text-tests.md) (source-text tests per file, DOM pins, Playwright baseline) and [client-api-fetch-sweep-guide.md](client-api-fetch-sweep-guide.md) (call-site survey, option mapping, patterns, pending list).
- E2 sweep (5 parallel batches by directory, ~200 call sites): one call site per edit, branch structure unchanged, every strict/skip site listed in the report.
- E3A pairing: `pairing-types.ts`, `pairings-table.tsx`, `round-api.ts`, `use-round-data.ts`, `use-generation-gate.ts`, `use-round-actions.ts`, `use-pairing-editor.ts`, toolbar / manual-editor / dialogs components. `PairingsView` ends near 300 lines. `TeamPairingsView` and `KnockoutView` adopt the shared pieces but are not merged.
- E3B player-table: types, `player-table-api.ts`, `use-player-actions.ts`, `buildPlayerColumns(ctx)`, toolbar and dialogs. The `useMemo` dependency array stays byte-identical.
- E3C tournament-form: `src/components/tournament/form/` with tab and section components and `use-tournament-submit.ts`; reuse the existing `stage-config-fields.tsx` exports only where markup is byte-identical.

Target: no file over ~400 lines. Non-goals (follow-ups): inline styles, a table primitive, merging individual/team/knockout views, unifying dashboard and public renderers, fixing the exhaustive-deps suppression.

E2E gate: `npm run test:e2e:ui` (pairings, players, arbiter-round, roles, tournaments, screenshot-tour), zero snapshot rebaselines; `git diff --stat -- '*.snap' messages/` must be empty.

## Verification (end to end)

Per branch, before review:

```bash
npx next typegen && npm run typecheck && npm run lint
npm test
npm run test:e2e:api      # issues 1, 2, 4
npm run test:e2e:ui       # issues 1, 5
npm run test:e2e          # issue 3 subset: reports, export, lifecycle
npm run build
```

Proof of "no functional change": characterization tests are committed before code moves and pass unchanged afterwards; the only tests whose expectations change are the ones for the approved behaviours (four in issue 2), and those are listed in the branch report. Lint guards at `error` with no pending list prove the sweep is complete.

## Follow-ups recorded, not done here

~~Reconcile HTML vs Excel report loaders~~ (done on `fix/final-followups`, see Issue 3 items 2–8 and 12 below); unify the four round-status rules; individual/team near-copies in round generation and tiebreak loaders; shared vitest factories and db mocks; merging pairing views; table primitive and inline styles.

Issue 3 (report loading). These are existing bugs and divergences that the characterization tests found and deliberately pinned. They were not fixed because this effort is behaviour-preserving:

1. ~~An Excel bulk export with both `standings` and `standings-2col` creates a duplicate sheet name and answers 500 (every tournament type except the two knockout types, which skip both).~~ **Fixed on `fix/refactor-followup-bugs`.** The route hands every builder, single and bulk, a `SafeSheetWorkbook` (`src/lib/export/sheet-names.ts`) whose `addWorksheet` passes each name through `legalSheetName`: the characters Excel forbids become blanks, the name is cut to 31 UTF-16 code units on a code-point boundary, control characters and lone surrogates are normalised the way the written file holds them, a leading or trailing apostrophe is dropped, "History" counts as taken, and a duplicate (case-insensitive) gets " (2)", " (3)", …. The bulk dialog's request now yields `Standings RN` and `Standings RN (2)`; a legal, free name comes back unchanged, so single-report exports stay byte-identical. Because a duplicate no longer throws, identical bulk entries (same type, same parsed round, the round dropped for types that are not `roundSpecific`) are built once by `parseExcelBulkEntries` (`src/lib/export/excel-bulk-entries.ts`), and more distinct built entries than `maxExcelBulkEntries(R)` = 11 + 4 × R for R rounds (it was 11 + 4 × (R + 1) while a round-less round-specific entry still built the latest completed round; such an entry is a 400 since item 21) answer 400 `apiError.bulkReportsLimit`. Pinned by `src/lib/export/__tests__/sheet-names.test.ts` (including a write and `xlsx.load` round trip), `src/lib/export/__tests__/excel-bulk-entries.test.ts`, `src/app/api/tournaments/[id]/export/__tests__/excel-sheet-names.test.ts` (every report type × tournament type, single and bulk, pipelines, hostile player, stage and translated names, repeated and flooding entries) and `e2e/tests/api/export/excel-bulk-sheet-names.spec.ts`.
2. name-cards, game-protocols, match-protocols and prize-list have no Excel builder: ~~single mode answers 500 (`failedToGenerateWorkbook`)~~ **single mode answers 400 `invalidReportType` since `fix/final-followups` (no admin alert)**, and bulk skips them silently, ~~so it can return a workbook with zero sheets~~ **(a bulk request with nothing left to build answers 400 since item 21)**. ~~The reports toolbar still offers the Excel button for these four types.~~ **The toolbar hides its Excel button for them since item 21 (`hasExcelExport`).** ~~The bulk dialog still offers them in its Excel mode, where they are skipped next to other sheets.~~ **Since `fix/final-followups` (S1) the dialog's Excel mode lists only what Excel builds (`isExcelReportBuildable`, `src/lib/reports/excel-support.ts`), and a bulk entry without a builder is refused by name (400), also next to other entries.**
3. ~~The Excel KO gate reads `?type=` even in bulk mode.~~ **Fixed on `fix/final-followups`: bulk ignores `?type=`, like bulk print.** ~~Bulk silently skips KO standings/crosstable next to other sheets, where single mode answers 400~~ **Since S1 bulk refuses them by name (400 `standingsCrosstableNotForKnockout: <types>`) like single mode (the page's Swiss-style table for a knockout is wrong, item 18), and the bulk dialog's Excel mode no longer lists them for a knockout;** a KO progress entry is refused (the page does not offer it) since item 21.
4. ~~`?bulk=true` without `reports` falls through to single mode and answers 500.~~ **Fixed on `fix/final-followups`: it is a single request, as on the page, so a missing type answers 400 `invalidReportType` (the page falls back to the starting-rank list; the API keeps asking for a type).**
5. `?round=abc` is not rejected: the round becomes NaN and the sheet is named "Standings RNaN". The reports page does the same ("Round NaN"), so Excel was left as is.
6. ~~Excel WAM standings use `calculateStandings`. Excel standings call `(id, round)`, but the crosstable calls `(id)`.~~ **Not an HTML/Excel divergence: the reports page does exactly the same. Since `fix/final-followups` both load through `loadScoreStandings` (standings `(id, round)`, crosstable `(id)`) and the shared crosstable shaping (`crosstableRoundsOf` / `crosstableReportRows` in `src/lib/reports/crosstable-rounds.ts`).** The type-specific WAM table is on the API and the dashboard standings page only (item 9).
7. The `standings-2col` Excel output is identical to `standings`. Same rows and values as the page's two-column report, which drops the average rating and the tiebreak columns and splits the rows into two tables; a layout difference, listed in the parity test's `ONE_SIDED`.
8. Team tournaments: player-cards, norm-list and IT1/IT3 read `round.pairings`, which is empty for team events. ~~so every round shows as a bye~~ **Since `fix/final-followups` Excel matches the page: cards without rows, no norm list, no achievers.** Both still ignore board games (the toolbar hides player cards, norm list and IT1 for team types; IT3 is offered). **Since item 21 the Excel export (and MCP) refuse the hidden ones with 400 instead of building empty sheets.**
9. WAM, KNOCKOUT and KNOCKOUT_TEAM use different calculators on each surface (API, dashboard, public page, kiosk, reports page, Excel). The public page and the kiosk show a knockout with a Swiss-style table.
10. The reports page and the dashboard standings are not stage-aware on pipelines.
11. The shared category filter renumbers ranks 1..n, so ties are lost. It uses a map of active players only, so withdrawn players disappear. It matches AGE with local-time `getFullYear()`. The dashboard and the public page order the category chips differently.
12. ~~The reports page and Excel use different player sets for player-cards, norm-list/IT3 and the arbiter report.~~ **Fixed on `fix/final-followups`: Excel uses the page's builders (`src/lib/reports/report-data.ts`): the norm list and IT3 list active players plus withdrawn players who played and score played games only (forfeits and byes no longer count), show no list without a norm achiever and print every achieved norm; player cards cover active plus withdrawn-who-played players, every round (pending games, pre-set byes) and no row for an unpaired round; the arbiter report counts every registered player. Bulk round entries: a missing round builds the empty sheet, as in bulk print (it was skipped); a round-specific entry without a round was first skipped like bulk print (standings used to default to the last completed round) and is a 400 since item 21. Pinned by `src/app/api/tournaments/[id]/export/__tests__/excel-html-parity.test.tsx`.** prize-list always uses `calculateStandings`.
13. `starting-rank-report` and `alphabetical-report` call `toLocaleDateString()` without a locale.
14. Kiosk pairings: an unknown `selectedRound` falls back silently, and `teamPairing.findMany` has no `orderBy`.
15. `slugify` turns "ß" into a hyphen.
16. Kept separate by design: the two result-display tables (print reports vs pairing UI) and three partial copies of them. The HTML print reports, the public pairings page and the Excel export all use the print table (`formatResult`); only the pairing UI differs on forfeits and byes. Remaining duplicates: `src/lib/pairing/board-order.ts` `whitePointsFor` duplicates `converter.gameResultToScore`, and Excel `gameScoreLabel` equals IT1 `formatGameScore`.
17. Adding a report type still touches several files (`src/lib/reports/CLAUDE.md`, "Adding a report type"). The toolbar and the bulk dialog hold duplicate label maps; the availability filter is `src/lib/reports/availability.ts` for the toolbar, the Excel export and (since S1) the bulk dialog (`bulk-output-logic.ts`), pinned to the same matrix by `src/components/reports/__tests__/report-availability-ui.test.tsx` and `bulk-output-logic.test.ts`. The MCP `EXCEL_REPORT_TYPES` list duplicates the non-null entries of `EXCEL_REPORTS` (a test checks it).
18. Found by the HTML/Excel parity work (`fix/final-followups`), where the reports page itself looks wrong and Excel deliberately differs (pinned in the parity test's `HTML_WRONG` block): the page prints a Swiss-style score table (rank by points and Buchholz) for a single-stage KNOCKOUT / KNOCKOUT_TEAM in standings, standings-2col and crosstable, where the winner of a tied match can rank below the player they eliminated (Excel answers 400 / skips); on a pipeline it prints one unscoped table over all stages, folding the knockout games into the qualifier's Buchholz (Excel writes the stage workbook); bulk print drops the Chess960 starting position from the pairings (Excel keeps it).
19. Also found there, on both surfaces alike, not changed: the player-card performance rating divides a score that includes forfeit and bye points by the number of rated games and averages unrated opponents in at 0, and the card's norm check uses that score too; the norm list, IT1 and IT3 query the players without `orderBy`, so the order of ties (and of the IT3 achievers) is the database's (Excel keeps starting-rank order); fields shown on one surface only (norm list Title/Fed/Games/Norm/Status, card Nat. ID/club/birth date/games count/norms, IT3 unrated/average/highest/lowest, arbiter-report deputy and other arbiters, statistics national-rating block, Excel's progress Σ columns and school grade column) are layout, listed in the parity test's `ONE_SIDED` where they are table columns.
20. Other surfaces against the reports page (recorded, not changed): the standings API and the dashboard standings page use `loadClassicStandings` (type-specific WAM groups and knockout ranking where the reports page prints the score table), the API and the public page are stage-scoped on pipelines, the dashboard, public page and kiosk filter by category (active-player map, ranks renumbered, item 11); the public crosstable and the kiosk read `upToRound` and the stage scope where the reports crosstable reads every completed round of the whole tournament; the public page and the kiosk print a knockout as a Swiss-style table like the reports page.
21. Review follow-ups on `fix/final-followups` (fixed): **a bulk Excel request never silently builds less than it asked for.** A round-specific bulk entry without a round answers 400 `tournamentApi.invalidRoundParameter: <type>` (bulk print prints nothing for it, but a page cannot answer an error; single mode keeps its default round; the bulk dialog always sends `type:round`, pinned by `e2e/tests/ui/reports/bulk-excel-entries.spec.ts`). A bulk request that leaves nothing to build answers 400 (`standingsCrosstableNotForKnockout` for a knockout's skipped tables, `invalidReportType: <types>` for print-only or unknown ones) instead of an empty workbook; a pipeline is never empty (its stage sheets). **Availability follows the toolbar:** `isReportAvailable` (`src/lib/reports/availability.ts`) is the toolbar's rule; the Excel export answers 400 `reportUnavailable: <type>` for a type the page does not offer for the tournament (single and bulk), and MCP `export_excel` passes it through (its schema also rejects a round-less round-specific bulk entry). The rule is written out in `src/lib/reports/__tests__/availability-matrix.ts` (19 report types × 7 tournament types, FIDE-rated or not) and read by the rule's test, the toolbar/dialog test and the parity test. Consequences of following the UI rule, recorded, not changed: individual KNOCKOUT is not "individual" there, so its player cards, norm list and IT1 are refused while match protocols are offered; IT3 is offered for FIDE-rated team types; a KO-first pipeline's progress is refused (its standings still give the stage workbook). The parity test's projections were tightened (same-label columns compared by position, a board table on one side only is a divergence, the `ONE_SIDED` check self-contained, the knockout refusal asserted for `round=1`); no divergence surfaced.

Issue 4 (business logic out of routes). Existing behaviour that the characterization tests pinned and that was deliberately not changed:

1. The four round-status rules differ. The rounds PATCH individual path is KO-aware, the team path is not (a tied 2:2 knockout-team match completes the round). Result-submission approval never reads the round status or the tournament type, can downgrade a COMPLETED round to IN_PROGRESS, never calls `syncTournamentStatus`, and takes no auto-backup even on OVERRIDE. A dispute on an individual game never touches the round status. A dispute on a team board rewrites COMPLETED over COMPLETED and reopens COMPLETED rounds.
2. Bye rows count as "a result" in all three writers, so a PAIRED round with a bye moves to IN_PROGRESS even when only NOT_PLAYED is sent. Clearing every result leaves the round IN_PROGRESS.
3. The same board or pairing sent twice in one body is written twice and counted as two overrides.
4. Lineup edits are not audited, take no backup, do not sync the tournament status and cannot flip colours.
5. Delete round: a PENDING placeholder round above the latest played round cannot be deleted in latest-only types. Manual ROUND_ROBIN/RR_TEAM can delete a middle round. WAM with rrMode "manual" still deletes the whole schedule. Only the SWISS/KNOCKOUT/KNOCKOUT_TEAM policy revokes FIDE mode. The FIDE results count reads individual pairings only, so team types never hit the lock.
6. A result-submission OVERRIDE without a `result` writes the claimed result but audits RESULT_OVERRIDDEN. There is no REJECT action. PENDING, CONFIRMED and DISPUTED submissions can all be approved.
7. A dispute's highlight revoke is keyed by player only, across all tournaments. The dispute team path loads `boardPairings` through an include and then reads them again.
8. Stage close: in the arbiter-must-decide trio an invalid `confirmedQualifierIds` answers the 409, not the 400. `loadTransitionTarget` reads `db.stage.findMany` twice and calls `getStageEngine` twice.
9. `teamRoundStatusAfterEntry` and `disputeTeamRoundStatus` share their first branches but stay separate until the rules are unified.
10. `src/lib/results/open-pairings.ts` still has no production importer.

Issue 5 (client API helper and component split). Recorded, not done here:

1. `team-pairings-view.tsx` and `knockout-view.tsx` are still large and duplicate the round-data loading (`useRoundData`) and generation-gate logic of `PairingsView`.
2. Large hook return objects (`use-pairing-editor` 29 members, `use-player-actions` 54) and setters passed across hooks (`useGenerationGate` drives the editor's state).
3. `PlayerTable`'s `columns` useMemo keeps its exhaustive-deps suppression: cells call the handlers of the render that last rebuilt the memo.
4. Inline styles in the form; the form's and the wizard's KO / RR / Swiss field groups differ (extra wrappers, help lines, attribute order).
5. Silent failures and missing catch blocks found by the sweep: portal byes / withdraw / rules / dispute, layout-config-sheet, split-dialog, team-form, subgroup-manager, collaborators-config, broadcast-tab patch / delete, saved-row, schedule-tab, prize-config, among others; fetches with no ok check: saved-row, kiosk result-submit-dialog, job-run-row.
6. Inconsistent `||` vs `??` fallbacks and hardcoded English fallback strings: player-search-modal, aliases-manager, profile-form, clubs-admin, the check-in-dashboard success toast, player-table delete / update ("Failed to delete player", "Failed to update player").
7. JSON-`null` / primitive error bodies: `apiFetch` returns them as `body` with `error` undefined, so call sites reading `res.body.x` would throw (split-player-modal would look up `error.undefined`; stage-stepper, the import dialogs, player-table). No route answers such a body.
8. exclusion-dialog and event-search-field / live-ticker read in a different order than before only with malformed responses.
9. The expert form still offers double elimination for KNOCKOUT_TEAM although the server rejects it; the form in edit mode without an id posts to `/api/tournaments/undefined`; the `fideRatingType` Select has no `items` prop.
10. The 12 UI specs that fail on this machine before and after the split need their own investigation: `add-player-search` (2, strict-mode violation: two "add player" buttons), `pairings-sort-warning` "Round Robin (manual)" (1), `roles/arbiter-read-only` (1, "Aktivität" tab shown), `screenshot-tour` admin tours (6, login timeout), `tournament-description` public page (1), ~~`tournaments/multi-stage` wizard preset (1, likely item 13b)~~. **`tournaments/multi-stage`: fixed on `fix/refactor-followup-bugs`, no app change beyond 13b.** Behind the wizard bug sat three spec bugs: `waitForURL(/\/tournaments\/[^/]+$/)` also matched `/tournaments/new`, so the spec read the id "new"; `getByLabel("Runden").first()` hit the suggestion panel's "Verfügbare Runden" input, so the qualifier kept the preset's 4 rounds (both a910534a); and the all-white-wins qualifier left four players level on points, Buchholz and Sonneborn-Berger at the cut, so the transition dialog rightly asked for a manual pick, and the bracket stage offers "Erste Runde erzeugen" rather than "+ Nächste Runde" (e4ca162a: round 1 decisive, round 2 drawn). e4ca162a records `multi-stage.spec.ts`: 2 passed.
11. Native `confirm()` / `prompt()` (reopen round, regenerate) and `window.location` navigations instead of dialogs and the router.
12. Source-text tests remain brittle; convert them to behavioural tests (the parity specs and the `*-api.ts` / `*-logic.ts` unit tests are the model).
13. Pre-existing bugs pinned by `test.fail()` parity specs (identical on the pre-split code): (a) ~~"Sort now and continue" in the pre-R1 sort dialog throws "Illegal invocation" in the browser for the individual and the team views, so nothing is sorted or generated: `sort-and-continue.ts` calls `args.fetch(…)`, i.e. the global fetch as a method of `args` (the views pass bare `fetch`); its unit tests inject a mock and miss it.~~ **Fixed on `fix/refactor-followup-bugs`** (76eb2a8d): `sort-and-continue.ts`, `src/components/tournament/team-sort-request.ts` (the teams page sort menu, which had the same unrecorded bug) and `src/components/tournament/resort-actions.ts` (same shape, but its caller wraps fetch) take the injected fetch into a local and call it bare. Pinned by `src/components/pairing/__tests__/fetch-receiver.test.ts`, whose fetch throws "Illegal invocation" for any receiver other than `undefined` or `globalThis`; the two `generation-gates` parity specs dropped their `test.fail()`. (b) ~~The wizard's "Next" on the scoring step submits the form: "Next" and "Create tournament" are one DOM `<button>` whose `type` flips to submit when the async `goNext` commits inside the click's microtask checkpoint, before the activation behaviour runs.~~ **Fixed on `fix/refactor-followup-bugs`**, for all seven types and the multi-stage path (one shared row and one form). The Back/Next/Create row moved to `src/components/tournament/form/wizard-navigation.tsx`, where Next and Create are separately keyed elements and Next calls `preventDefault()` (e3a8d084). A double-click on Next could still land its second click on the freshly mounted Create (the multi-stage preset at 1280 px), so Create cancelled any click with `detail > 1` (81dbdff2). That also swallowed, without feedback, a deliberate fast Next → Create (the press on Create inside the OS double-click interval of the one on Next) and each rapid retry, so since fe8412ce (b6eca6d0 red) Create cancels a click with `detail > 1` only within `REPEAT_CLICK_MS` (500 ms, the Windows/macOS default double-click interval) of its mount — recorded per node by a callback ref, clock injectable — or of the last click it let through (a double-click on Create posts once); a single click (1) and Enter/Space or assistive-technology activation (0) always submit. Enter before Review never submitted, only because no step has exactly one field that blocks implicit submission (Base UI's hidden select inputs count); the form's submit handler in `tournament-wizard.tsx` now creates only on the Review step and cancels any earlier submission (b37b8fd1). Pinned by `src/components/tournament/form/__tests__/wizard-navigation.test.tsx` and `e2e/tests/ui/refactor-parity/tournament-wizard.spec.ts` (no `test.fail()` left): Next at the scoring step (SWISS, SWISS_TEAM, multi-stage preset); a double-click on Next at machine and human pace (an individual type, a team type, the multi-stage preset); a click counted as click 2 on Create once Review has been visible past the interval (SWISS, SWISS_TEAM: one POST); Enter in every focusable text, number and date field of every step before Review, and `requestSubmit()` before Review (all seven types and the multi-stage preset).
14. ~~`useRoundData`'s round loads are never cancelled or ordered: a late GET overwrites `roundData`. When "Pair manually" finishes before the mount load resolves, the previous round comes back under the new round's editor and Save diffs and PATCHes the previous round; a round chip clicked while the initial load is in flight can be overtaken the same way, and delete / reset then act on the initial round. Seen on the pre-split code under load; the parity specs wait for each load to avoid it.~~ **Fixed on `fix/refactor-followup-bugs`** for `PairingsView` (`useRoundData`) and `TeamPairingsView`; `KnockoutView` takes its pairings from props and has no round load. The round load moved into `createRoundLoader` (`src/components/pairing/round-loader.ts`, 6010db78), which owns the round on show: each `load(n)`, a cache hit included, aborts the load in flight (`getRound` takes a signal) and drops its data, error and loading-state end, and `cancel()` drops it when the selection is cleared (0d07fecb); since ad578117 a load of the round already loading joins it instead of restarting the GET. The responses that bypassed the loader were then guarded too (86fab5f6 red, ad578117 green): result / reopen / colour-swap / pairing-save / regenerate responses and the team board-result / board-order responses show only if `claim(n)` says round n is still on show, a mutation drops an in-flight load of its round, `refresh(n)` drops round n's cache entry and reloads it only when it is on show, and both views create the loader once and abort it on unmount. A second review fixed three gaps: `refresh(n)` used to drop the entry only when n was not on show, so a reload of the round on show that a chip click superseded or that answered non-2xx left the pre-change round for the next `load(n)` to show without a GET (the old Chess960 position; the "pair the rest" save response without the engine-paired boards) — the entry now goes first, unconditionally (ab4bafe2 red, 64bd874c green); a failed GET of a newly selected round left the previous round rendered under the new chip while the loader held the new one as on show, so the individual handlers (acting on the rendered round) skipped the rollback of a failed result and the display of a reopen / colour swap, and the team handlers (acting on `selectedRound`) addressed the round that failed to load — the loader now tracks the round it rendered and, when the latest load fails while another round is rendered, puts that round back on show and moves the selection back through the `restore` port (no new i18n key: clearing the view instead would have left it empty without an explanation) (c48900bd red, 5044a89f green); and `TeamPairingsView`'s re-sync from `initialRounds` now drops the cached rounds and team scores of round numbers the new list no longer has (`unlistedRoundNumbers` / `keepListedRounds` in `round-logic.ts`; the scores in the render-phase re-sync, the cache in an effect on `initialRounds` declared before the load effect), so a returning round number is loaded fresh, not re-shown with old board-pairing ids (bd3cf2fe red, 9b08535b green). Pinned by `src/components/pairing/__tests__/round-loader.test.ts` (responses resolving in any order) and the `generation-gates` / `result-entry` parity specs, which hold or fail a round GET or a result PATCH with `page.route` and check the selected round stays on screen (plus, since the second review, an RR_TEAM Chess960 override whose reload a chip click cuts short, and a failed result on the round still visible after a failed round GET).

Issue 2 (API route helpers):

- (a) Merge the i18n error namespaces (`common` vs `apiError`, which differ in `ro.json`). Unchanged.
- (b) Some public write routes report genuine server failures as 400 and never alert: withdraw, email-preferences, accept-rules, byes, disputes, profile/claim, and the `tournaments/[id]/disputes/[disputeId]` PATCH.
- (c) A malformed multipart body (broadcast/upload, images) is a 500 that now alerts.
- (d) On schema-less routes, an odd but valid JSON body (e.g. a string or `null`) throws and now alerts: auth/forgot-password and auth/reset-password. reset, split, event, players/resort and mcp are also schema-less.
- (e) players/resort and teams/sort build flatten-shaped `details` by hand for non-Zod errors.
- (f) internal/backup-status keeps `details: err.message`.
- (g) Anonymous inputs can trigger a (de-duplicated) admin alert, e.g. `GET /api/public/dwz-archive/players/%25` (URIError), ics builder errors, report.pdf `reportUnavailable`.
- (h) Malformed-body rejections on public disputes and profile/claim are no longer logged.
- (i) The upstream 502 of import-url does not alert, by design: the upstream is not ours.
- (j) The three `revalidate` routes (stats, activity, leaderboards) never actually cached. Decide whether caching is wanted; if so, drop `force-dynamic` and verify with a production build. `public/tournaments.ics` and `public/tournaments.rss` still export `revalidate = 300` unchanged, and they read `request.url` only when `NEXT_PUBLIC_BASE_URL` is unset. A production build with that variable set may therefore prerender them, as it could before this branch. Verify this too.
