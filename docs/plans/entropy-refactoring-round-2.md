# Entropy refactoring, round 2: the five biggest issues

## Context

The first maintainability refactoring (`docs/plans/maintainability-refactoring.md`, baseline `3c1b4869`, 2026-11-29) removed five structural problems. Since then 530 commits added ~108k lines, and the code has drifted again. Four read-only audits (2026-12-13, HEAD `7293dcbc`) measured where one change must be repeated in many places, where copies have already diverged, and where files regrew. Size alone was not the criterion: `excel.ts` (1,947 lines) and `overwrite-plan.ts` (1,577) are large but cohesive, with clean seams and low churn, so they are not in the list.

Goal: remove the duplication that causes multi-file changes and drift, without changing behaviour, and add a guard per issue so it cannot return.

## The five issues

| # | Issue | Evidence | Branch |
|---|---|---|---|
| 1 | Source-text tests and mock boilerplate make every code move expensive | 215 test files read production source as text (~1,630 assertions, 290 negated, 86 anchored on order/indentation); the manifest `src/test/read-component-sources.ts` changed 21 times in 2 weeks; 293 files re-mock `next-intl/server` although `src/test/setup-intl.ts` mocks it globally; 13 dead or test-only modules | `refactor/test-entropy` |
| 2 | The round-creating transaction is hand-written 15 times | 11 generator files in `src/lib/pairing/round-generation/`; five one-line fixes each touched 9–11 files (`059674ee`, `436ab2de`, `d8f513a1`, `787241a1`, `29e2262a`); team loading copied 3×, team bye match 5×; `advanceTeams` = `advancePlayers` line for line; five places where the twins already differ | `refactor/round-persist-skeleton` |
| 3 | Business rules regrew inside API routes | `tournaments/[id]/route.ts` 647 → 1,113 (one 611-line PUT; FIDE, KO-bracket, Chess960, rounds, test-copy rules inline; same row read 3×, rounds counted 4×); `rounds/[roundNumber]/route.ts` 767 → 1,091; 7 routes over 350 lines; FIDE enable rules duplicated in the create POST and three client form sections; no lint rule limits route size | `refactor/route-rules-to-lib` |
| 4 | Team and knockout pairing views duplicate the shared hooks | `team-pairings-view.tsx` 982 → 1,401 (one 1,190-line component, 14 `useState`, 12 `useCallback`), `knockout-view.tsx` 810 → 1,208; top two churn files (41 and 20 commits); round loading, generation flow, delete / reopen / force-complete, workaround dispatch, dialogs and Chess960 banner each exist 2–3 times | `refactor/pairing-views-shared-hooks` |
| 5 | Stage scoping of standings is copied with different edge cases | active-stage pick in 4 places; slot → entrant id in 9; stage-scope rule in 4 variants that treat an empty roster differently (throw / stage only / no filter at all); kiosk `snapshots.ts` (1,349 lines) carries its own copy of the public stage-pipeline loader; the standings API route has no tests | `refactor/stage-scope-single-source` |

Considered and left out: the 31-locale fan-out (inherent to the product; tooling question), `blocks/definitions.ts` double listing, MCP catalogue prose, 2,040 inline styles, `common` / `apiError` namespaces, inline role strings, tiebreak twins (30–48% similar, low churn). They stay in `open-issues-after-refactoring.md`.

## Process (same as round 1)

- Fable plans and reviews; Opus agents (`model: opus`) implement; Opus fixes each review finding with TDD: one failing-test commit (red), then one fix commit (green).
- One worktree per issue (never the primary checkout), branches stacked in the order of the table, starting from `master`. Nothing is pushed or merged without the user's word.
- On branch 1, commit this plan as `docs/plans/entropy-refactoring-round-2.md`.
- Per branch:
  1. **Step 0** (one Opus agent): characterization tests and helper foundation, committed before any code moves. Source-text tests that pin the files about to move are converted to behavioural tests here.
  2. **Sweep batches**: Opus agents on disjoint file sets, in parallel where listed. Each reports a table `file:line | before | after` for anything that is not a pure move.
  3. **Gate**: `npx next typegen && npm run typecheck && npm run lint && npm test`, plus the e2e subset named per issue (per-worktree throwaway DB, raw Playwright on a free port).
  4. **Fable review** of the whole branch diff, tests separately from production code.
  5. **TDD fixes** for the findings (red commit, green commit).
  6. Guard switched on; `CODEMAP.md`, the nearest `CLAUDE.md` and `open-issues-after-refactoring.md` updated.
- Rules for every agent: move code verbatim; no improvements while moving; never rebaseline a snapshot or DOM pin; code, commits and comments in English.
- **Behaviour is preserved.** Where copies already differ, the shared code takes an explicit option that reproduces each caller's present behaviour, so the difference becomes visible in one place. The differences listed under "Differences to verify" are checked by Fable (commit history, docs) after the move; one confirmed as unintended is fixed with a red and a green commit of its own, the others get a comment saying why they differ.

## Issue 1: test entropy (first, because it makes the other four cheaper)

- **Ratchet.** New `src/test/__tests__/source-text-ratchet.test.ts` with `src/test/source-text-allowlist.json` holding today's 215 files. A test file that reads `.ts` / `.tsx` production source (via `readComponentSources`, `readScanSource`, `route-source.ts` or `readFileSync`) and is not listed fails; a listed file that no longer does so must be removed. The list can only shrink.
  - *Outcome:* the allowlist started at 204 files (the detector's count when the ratchet landed), held 139 at the tip of the Issue 1 branch (`b537500b`) and holds 110 at the end of the round (Issues 2–5 converted the pins of the code they moved). The detector (`src/test/source-text-detector.ts`) also catches aliased readers, `?raw` / `import.meta.glob` raw loads, `require.resolve` paths, `grep` / `rg` / `cat` over `src` through `child_process`, unfiltered scans of source directories and `Component.toString()` matched as text; it scans every file vitest runs (also `prisma/` and `scripts/`) and counts a test that imports a local helper module which reads source.
- **Conversions in this branch** (target: 215 → about 150):
  - the 20 files with the most source assertions (e.g. `navbar-integration`, `readonly-gating`, `wizard-multi-stage`, `convert-type-button`, `print-confirm-dialog`, `national-import-behavior`);
  - every test that slices a non-exported function out of its file: export the function (or move it to the sibling `*-logic.ts`) and unit-test it.
  - Replacement forms: render tests with `renderToString` / the existing DOM-pin helper (`src/test/dom-pin.ts`), `*-logic.ts` / `*-api.ts` unit tests with an injected `fetchImpl`, route tests through the handler with `tx-recorder.ts`.
  - Tests pinning files of issues 2–5 are converted in those branches' step 0.
- **Mocks.** Remove the 34 `next-intl/server` mocks identical to the global one. Add `src/test/mocks/` with the factories repeated most (`intlKeyOnly` for the 159 key-only translators, `authHelpers`, `audit`, `backup`, `notifyAdmin`) and use them in every file this round touches. The 515 `@/lib/db` mocks stay: they are short and specific to each test.
- **Dead code.** Delete, after confirming no plan references them: `src/lib/badges/catalog.ts`, `src/components/reports/paged-table.tsx`, `src/lib/dwz/official/index.ts`, and the modules only tests import (`results/open-pairings.ts`, `wam/knockout.ts`, `wam/phase-machine.ts`, `standings/load-standings.ts`, `badges/detect.ts`, `components/dwz/dwz-cell.tsx`, `app-settings.ts`, `validations/public-slug.ts`, `notify/tournament-completed.ts`). `export/swt-from-import.ts` (added 2026-12-06) is kept unless confirmed abandoned.
  - *Outcome:* deleted `src/components/reports/paged-table.tsx`, `src/components/dwz/dwz-cell.tsx`, `src/lib/validations/public-slug.ts`, `src/lib/results/open-pairings.ts`, `src/lib/standings/load-standings.ts`. **Kept, owner decision needed**, because open plans describe them as unfinished features: `wam/knockout.ts` + `wam/phase-machine.ts` (`docs/plans/wam-knockout-phase.md`), `badges/catalog.ts` + `badges/detect.ts` (`docs/plans/player-journey-bundle.md` D2: nothing writes `AchievementBadge`), `notify/tournament-completed.ts` (`player-journey-bundle.md` C1: the mail is never sent), `dwz/official/index.ts` (`docs/plans/portal64-legacy-dwz-migration.md`), `app-settings.ts`, `export/swt-from-import.ts` (a test-only adapter). Listed in `open-issues-after-refactoring.md` A9; the `/events/new` → `/` vs `/tournaments/new` → `/tournaments` redirect inconsistency found on the way is A10.
- **Duplicate helpers.** The four identical `formatDate` in `src/components/reports/` → `src/lib/date-format.ts`; three `escapeHtml` → one in `src/lib/`; `slugify` in `export/excel.ts` → `src/lib/slug.ts` only if the outputs are equal for the existing tests.
  - *Outcome:* `formatDate` merged into `src/lib/date-format.ts` (`formatDateShortMonth`). `escapeHtml` not merged: the copy in `src/lib/public/embed-snippets.ts` does not escape `'`, so one shared function would change its output. No `authHelpers` mock factory in `src/test/mocks/`: the 61 `@/lib/auth-helpers` mock bodies are all different, none dominant.
- E2E gate: none (tests and dead code only); full `npm test`.

### Issue 1 outcome

- **Ratchet:** allowlist 204 → 139 on the branch (`b537500b`), 110 at the end of the round. The detector was hardened in eight red → green pairs (titles not counted as paths; aliased readers and helper modules; `?raw` / resolved modules; `grep` / `rg` / `cat` through `child_process`; unfiltered directory scans; `Component.toString()`; every vitest file, `prisma/` and `scripts/` included). 64 `test:` commits converted source-text tests to behavioural ones (render, drive the handler, record the statements).
- **Mock factories:** `src/test/mocks/` — `intlKeyOnly` (`intl.ts`), `auditMock`, `backupMock`, `notifyAdminMock`, with their own test (`mocks/__tests__/mocks.test.ts`); 34 `next-intl/server` mocks identical to the global one removed. Used where this round touched a file, not swept across the suite. No `authHelpers` factory (the mock bodies all differ); the `@/lib/db` mocks stay (open issues E6).
- **Harness:** `src/test/component-harness.ts` (`mountComponent`: a client component mounted without a DOM, render-phase updates, effects, refs and memos simulated — its own red → green `2b98e270` → `683472a5`), `src/test/element-tree.ts` (one element-tree walker for the harness and the server pages), `src/test/server-page.ts` (`runPage`, `createDbStub`, `dashboardAccess`: a server page or layout called with a stubbed `db`). After the round: `src/test/dom/` (happy-dom + Testing Library, real clicks; `open-issues-after-refactoring.md` C9) for what the harness cannot reach.
- **Dead code:** five modules deleted, eight kept for an owner decision (see "Dead code" above; open issues A9). Duplicate helpers: `formatDateShortMonth` and `slugify` (`src/lib/slug.ts`) merged, `escapeHtml` not (see above).
- **Production fixes found while converting tests (red → green):**
  - the kiosk pairings view shows a full-point team bye board as 1, not ½ (`1340027f` → `5612acde`);
  - the kiosk latest results and knockout bracket show byes as text (their points, the opponent as "bye"), not raw enum names (`23797998` → `ebcb5aa3`);
  - the tournament hero is read-only when no access is resolved (fails closed; unreachable today, the layout redirects first) (`3a7fc65e` → `7fa84e30`).

## Issue 2: one round-creating transaction

Reuse what exists: `plan.ts` (`writePlannedRows`, `createPlannedRound`), `overrides.ts` (`writeAcceptedOverrides`), `notify.ts` (`fireRoundPublished`, `auditRoundGenerated`), `entrants-check.ts`, `swiss-engine-run.ts`, `stage-status.ts` (`markStageActive`), `tx-policy.ts` (`ROUND_WRITE_TX`).

- **Step 0.** With `src/app/api/tournaments/[id]/__tests__/helpers/tx-recorder.ts`, record the ordered write log of all 15 transactions (every generator, every variant: first round, advance, manual, grouped). Convert the five source-text tests (`tournament-step-coverage`, `accepted-overrides-in-round-tx`, `pairing-system-stamp`, `entrants-check` line pin, `rating-snapshot-routes`) to assertions on that log.
- **New `round-generation/persist-round.ts`**: `persistGeneratedRound(ctx, plan, options)` running the nine steps in the one order: rating snapshot → round (reuse or discard the PENDING placeholder) → rows → accepted overrides → tournament step → `markStageActive` → withdrawn re-check → Chess960 stamp → after commit: publish, audit. `options` carries what differs today (as built: `placeholder: { kind: "discardLeftover" } | { kind: "lockOrDiscard", id, clear }`, `beforeRounds`, `tournamentStep`, `stageRounds`, `recheckWithdrawn`, `load` + `announceOnlyIfLoaded`, `publish`, `audit: { meta, startingOrder }`; the placeholder step runs first, before the rating snapshot — see "Issue 2 outcome"). `manual.ts` (`lockOrDiscardPlaceholder`, `openRound`, `closeRound`) moves onto the same helper.
- **Team helpers**: `team-entrants.ts` (load, lineup, eligibility; from `swiss-team.ts:59-95`, `rr-team.ts:109-143`, `knockout-team.ts:58-84`), `teamByeMatch()` (5 sites), `swiss-team-engine-run.ts` (from `swiss-team.ts:117-228`, the twin of `swiss-engine-run.ts`).
- **Knockout**: one generic `advanceEntrants` in `src/lib/knockout/advancement.ts`; `advancePlayers` / `advanceTeams` become thin adapters.
- Not in scope: merging the KO advancement sequences or the round-robin seed ordering (same steps, different rules; revisit after this lands).
- Batches after the foundation (parallel): swiss + swiss-team · round-robin + rr-team + wam · knockout-individual + double-elim + knockout-team · manual + placement + playoff.
- **Guard**: ESLint `no-restricted-syntax` forbidding `$transaction(` in `src/lib/pairing/round-generation/*.ts` outside `persist-round.ts` (other-purpose transactions listed by name with why; as built the only exempt file is `unrated-lottery.ts`, in `transaction-guard.json`).
- All seven tournament types are covered: every generator file is in a batch.
- E2E gate: `npm run test:e2e:api` (lifecycle specs of all seven types), `RUN_INTEGRATION=1` for `generation-characterization.integration` and the race tests.

### Issue 2 outcome

- **`persistGeneratedRound(ctx, plannedRounds, options)`** (`round-generation/persist-round.ts`) is the one round-creating transaction: steps P S G R O T M W C in one order, then the response read, the publish and the audit after the commit. Its header holds the step table of all 15 former transactions and how to add a generator. Every generator's `persist<X>()` calls it; none opens a transaction of its own.
- **Placeholder kinds** (step P, the transaction's first statement): `{ kind: "discardLeftover" }` deletes the PENDING rounds of every planned round number (a leftover placeholder; no generator creates a PENDING round); `{ kind: "lockOrDiscard", id, clear }` locks the placeholder the plan read and reuses it (Swiss, the round made by hand; gone → `placeholderGoneAnswer`), else discards as above.
- **Team helpers:** `team-entrants.ts` (`loadTeamEntrants`, `teamLineup`, `eligibleTeamEntrants`, `teamByeMatch`, `bracketTeamByeMatch`), `swiss-team-engine-run.ts` (`runSwissTeamEngine`, the twin of `swiss-engine-run.ts`).
- **Knockout:** one generic `advanceEntrants` in `src/lib/knockout/advancement.ts`; `advancePlayers` and `advanceTeams` (`team-knockout.ts`) are adapters.
- **The write log is the contract:** `__tests__/persist-characterization/` records every statement of every generator variant (`variants.ts`, one snapshot per family, `invariants.test.ts` for the cross-cutting intents); it replaced the five source-text tests named in step 0.
- **Guard:** ESLint forbids any `$transaction` access in `round-generation/*.ts` outside `persist-round.ts`; the only exempt file is `unrated-lottery.ts` (its own transactions on starting ranks, no round), listed with its reason in `transaction-guard.json` and checked by `transaction-guard.test.ts`.
- **Fixes (red → green):** the first knockout round publishes its pairings (pairing mail for knockout round 1, as for later rounds; `3037eb26` → `c098f06a`); knockout first round / advance, team knockout and the manual team round robin write ROUND_GENERATED, a forced start riding on the round-1 entry (`cb16bbfe` → `e10c6a17`); a leftover PENDING placeholder no longer blocks every generator but Swiss, Swiss team and the round made by hand with a permanent 409 ROUND_ALREADY_CREATED (`e7495cfa` → `fed47924`).
- **Stale integration snapshot:** three entries of `generation-characterization.integration.test.ts.snap` (individual / team round robin schedule, WAM group phase) were updated in `40502858`: stale since `6ab73797` made the schedules follow the FIDE Berger tables; confirmed failing identically on the pre-move code.

## Issue 3: route rules into `src/lib`

Each route keeps guard → parse → lib call → response, like `rounds/route.ts` (86 lines) today.

- **`tournaments/[id]` PUT** → new `src/lib/tournament-settings/`:
  - `fide-mode-rules.ts`: enable / disable / permanent rules and the mapping to `CLUB_PROTECTION` / `ACCELERATION_STANDARD` / `PAIRING_*`; used by the PUT and by the create POST (`src/app/api/tournaments/route.ts:115-134`).
  - `settings-locks.ts`: pure `checkSettingsUpdate(current, next, roundFacts)` for type change, rounds below existing, KO bracket lock, Chess960 lock, test-copy visibility; `roundFacts` loaded once. Type-only imports, so `tournament-form.tsx:204`, `other-school-chess960-section.tsx` and `other-pairing-controls-section.tsx` use the same predicates.
  - `scheveningen-groups.ts`, `set-status.ts`, `convert-after-rounds.ts` (with `applyRecommendedTiebreakConfig`); `closeAppendedStage` and the close route share one `closeStageTx` in `src/lib/stages/`.
- **`rounds/[roundNumber]`**: `reopenRound`, `forceCompleteRound`, `editLineup`, `enterTeamResults`, `enterIndividualResults` → services in `src/lib/results/` and `src/lib/rounds/` returning result unions; the DELETE's `guardType` and schedule block → `src/lib/rounds/delete-round.ts`.
- **`pairings` and `team-pairings`**: one `isEditableStatus`; `pairingEditStructuralError` → pure, returning codes, in `src/lib/pairing/manual-edit.ts`; the hand-written delete / update / create → `applyPairingEdit(tx, …)`.
- **`players/move`**: `openGames`, the move-link parsing, `clearSourceBaggage` and the transaction body → `src/lib/player-move.ts` (`applyPlayerMove(tx, plan)`).
- **`players/[playerId]`**: rating / title delta detection → `src/lib/player-update.ts`. **`regenerate`**: the system gate and the two blocks → `src/lib/pairing/regenerate-*.ts`.
- **Step 0**: characterization with `tx-recorder` where missing (`tournaments/[id]` PUT per branch of the action switch, `pairings`, `players/[playerId]`, `regenerate`, `players/move`); convert the source-text pins on these routes (`config-permission-guards`, `danger-zone-routes`, `audit-instrumentation`, `player-put-audit`, `starting-rank-sites`, `ack-query-everywhere`, …).
- **Guard**: ESLint `max-lines` 350 (blank lines and comments skipped) for `src/app/api/**/route.ts`, with a shrinking exemption list next to `route-helper-exempt.json`; at the end only routes with a written reason remain.
- Batches (parallel after step 0): tournaments/[id] · rounds/[roundNumber] · pairings + team-pairings · players/move + players/[playerId] + regenerate.
- E2E gate: `npm run test:e2e:api`; ui: `arbiter-round/settings-ux`, `arbiter-flexibility/*`.

### Issue 3 outcome

- **Routes, code lines (blank lines and comments not counted, as the guard counts) / raw lines, before (`4869683c`) → after:**

  | Route | Before | After |
  |---|---|---|
  | `tournaments/[id]/route.ts` | 856 / 1,113 | 126 / 195 |
  | `tournaments/[id]/rounds/[roundNumber]/route.ts` | 790 / 1,091 | 92 / 118 |
  | `rounds/[roundNumber]/pairings/route.ts` | 462 / 594 | 294 / 381 |
  | `tournaments/[id]/players/move/route.ts` | 432 / 576 | 199 / 270 |
  | `tournaments/[id]/players/[playerId]/route.ts` | 424 / 547 | 312 / 404 |
  | `rounds/[roundNumber]/team-pairings/route.ts` | 363 / 452 | 257 / 325 |
  | `rounds/[roundNumber]/regenerate/route.ts` | 267 / 350 | 220 / 271 |
  | `tournaments/route.ts` (create POST) | 133 / 182 | 144 / 196 |

  The action bodies of the two action-switch routes live in `_actions/` beside them: `tournaments/[id]/_actions/` (`update-settings` 170, `convert-after-rounds` 201, `convert-type` 160, `auto-assign-groups` 68, `set-status` 37, `shared` 32, `context` 13) and `rounds/[roundNumber]/_actions/` (`delete-round` 133, `enter-results` 122, `force-complete` 111, `reopen` 49, `edit-lineup` 26, `shared` 50). The rules went to `src/lib`: `tournament-settings/` (`fide-mode-rules`, `settings-locks`, `scheveningen-groups`, `set-status`, `convert-before-rounds`, `convert-after-rounds`), `results/entry.ts`, `results/force-complete-tx.ts`, `rounds/reopen.ts`, `rounds/lineup.ts`, `rounds/load-round.ts`, `rounds/delete-round.ts` (`planRoundDeletion`, `runRoundDeletionTx`), `pairing/manual-edit-apply.ts`, `pairing/manual-edit-reads.ts`, `pairing/regenerate-gate.ts`, `team/manual-pairings-apply.ts`, `player-move/apply.ts` + `load.ts`, `player-update.ts`.
- **The `_actions` convention** (`src/app/api/CLAUDE.md`, "Where logic goes"): a route whose handler branches on an action keeps guard, body read and dispatch in `route.ts`; each action body is a route-level module in a private `_actions/` folder (Next.js leaves `_folder` out of routing), awaited inside the `route()` handler so `onError` and the exits still apply, under the same ESLint route block and contract sweep as `route.ts`. Validators, policy rules and `tx` writers still go to `src/lib`.
- **The guard:** ESLint `max-lines` 350 (blank lines and comments skipped) on `src/app/api/**/route.ts` and `src/app/api/**/_actions/**/*.ts` (route size block of `eslint.config.mjs`); exemptions only in `src/app/api/__tests__/route-size-exempt.json` with a reason, checked by `route-size-guard.test.ts` (no entry without a reason, for a missing file or for a file under the limit). The list is empty.
- **Pinned by behaviour:** `tournaments/[id]/__tests__/route-characterization/` (in-memory Prisma world and harness) replaced the source-text pins of these routes; the refactoring left its snapshots unchanged, only the review fixes below changed entries, each in its own commit.
- **Review fixes (red → green):** the FIDE break-glass answers the revoked `fideMode` / `fideModeRevokedAt` (settings PUT, both conversions; `398a8238` → `dead811e`); the individual pairing editor refuses a team tournament with 400 `pairingsIndividualTournamentOnly` (`6edb734f` → `fd1ff0cf`); a taken `publicSlug` answers 409 (`ff11ac3d` → `25bdf2f9`); `autoAssignGroups` only for a Scheveningen round robin (400 `AUTO_ASSIGN_GROUPS_NOT_SCHEVENINGEN` otherwise; WAM groups go through the WAM group routes), under `lockTournamentPlayers`, audited as TOURNAMENT_SETTINGS_UPDATED with `meta.action` (`0a0cfe35` → `573dbee4`); a player PATCH that withdraws and changes the group audits both (`1bf74f84` → `982be5dc`); the pairing editor's answer keeps each game's `broadcastGame` (the client replaces its round with it; `a80d280b` → `b532af75`); the settings locks (KO bracket, Chess960, FIDE, structure) are re-checked under the Tournament row inside the settings transaction when the round count changed since the pre-check (`1541a51e` → `de19dec7`).
- **Not built, and why:**
  - **One `closeStageTx`** for `closeAppendedStage` (`tournaments/[id]/_actions/convert-after-rounds.ts`) and the stage close route (`stages/[stageId]/close`): the two sequences differ in behaviour (the route re-checks inside its transaction, checks a preview hash, inserts playoffs and takes the arbiter's qualifier override; the conversion's close does none of that), so merging them is a behaviour change, not a move. Listed in `open-issues-after-refactoring.md` E14.
  - **The settings transaction** stays in `_actions/update-settings.ts`: it interleaves the route's FIDE break-glass revoke, the audit entries and the in-transaction lock re-check with the exits (`blocked`, `exit`) that roll it back; the pure rules it calls (`checkSettingsLocks`, `checkFideModeTransition`, the structure rule) are in `src/lib/tournament-settings/`.

## Issue 4: team and knockout views on the shared hooks

- **Step 0.** Convert the source-text tests that pin the two views (`generation-error-toast`, `team-pairings-view-home-away-result`, `knockout-view-concurrent-results`, `ko-result-later-round-ui`, `sort-and-continue-callers`, `sort-warning-no-toast`, `unrated-lottery-no-toast`, `read-only-gating`, `state-sync`, `color-swap-gating`) to render / logic tests. Add the missing browser coverage in `e2e/tests/ui/refactor-parity/`: reopen, delete and delete-later for a team round and a knockout round. `pairing-views-dom-pin.test.tsx` stays untouched as the proof.
- **Hooks.**
  - Split `use-round-actions.ts` into `use-round-lifecycle.ts` (delete, delete-later, reopen, force-complete) and `use-color-swap.ts`; the team and knockout views take only the first.
  - `useRoundData` becomes generic over the round shape with an adapter (`resultCell`, `scoresOf`), plus the team view's prop re-sync and cache drop as options; the team view adopts it.
  - The sequence sort warning → unrated lottery → blocked action → "pair manually" moves from `use-generation-gate.ts` into a core that takes callbacks for success and error; toasts stay at the call site with literal keys, as `src/components/CLAUDE.md` requires. The knockout view keeps its tied-match branch and `router.refresh()`.
  - Team and knockout use `workaroundDispatcher` (`src/components/blocks/blocks-logic.ts:92`).
- **Shared pieces**: `round-dialogs.tsx` (BlockedActionDialog + RoundPreviewDialog + ReadinessPanel), `chess960-banner.tsx`, `readinessKey()` in `round-logic.ts`.
- **Presentational splits**: `team-match-card.tsx` (+ `team-result-logic.ts` for the home/away mapping), `team-round-tabs.tsx`, `ko-list-table.tsx`, `ko-round-toolbar.tsx`. Target: both views under about 600 lines.
- Known deviation from "hooks moved verbatim": the team view's own `useCallback`s disappear where it adopts a shared hook. The DOM pins and the parity specs are the check.
- Batches: foundation (hook splits, shared pieces) → team view and knockout view in parallel.
- E2E gate: `e2e/tests/ui/refactor-parity/`, `ui/arbiter-flexibility/`, `ui/tournaments/multi-stage.spec.ts`.

### Issue 4 outcome

**Sizes** (lines): `team-pairings-view.tsx` 1401 → 606, `knockout-view.tsx` 1208 → 638, `pairings-view.tsx` 517 → 495 (608 / 642 / 496 after the fix round's three fixes and the `useResultChange` move).

**Shared by the three views** (`src/components/pairing/`):

- `use-round-data.ts` — round list, round on show, cache, points-before, loading; generic over the round shape with an adapter (`PAIRING_ROUND_ADAPTER`, the team view's `TEAM_ROUND_ADAPTER`) and `followInitialRounds` (the team view's re-sync from the page's rounds and the cache drop of unlisted rounds). PairingsView and TeamPairingsView; KnockoutView reads its rounds from the page.
- `use-generation-flow.ts` — sort warning → unrated lottery → explained block → error with "pair manually"; the view passes `onSuccess` / `onError` / `onThrow` / `onSortError` (toasts with literal keys at the call site) and, for the knockout view, `onRefusal` (its tied matches → `TiedMatchResolver`). PairingsView reaches it through `use-generation-gate.ts`.
- `use-round-lifecycle.ts` — reopen, delete the round on show, delete a later round (the `deleteRound` way out of KO_RESULT_LATER_ROUND), force-complete; generic over the round shape for `onReopened`; the per-view differences are the `deletion` options (`confirm`, `throughBlocks`, `fideBreakGlass`, `busy`). The fix round dropped `toastThrown`: a thrown deletion is toasted `failedDeleteRound` in all three views.
- `round-dialogs.tsx` (BlockedActionDialog + RoundPreviewDialog + ReadinessPanel), `chess960-banner.tsx`, `readinessKey()` / `deletedWholeSchedule()` in `round-logic.ts`, `workaroundDispatcher` (`blocks-logic.ts`) for the ways out.
- Each view's own pieces: team `team-round-toolbar.tsx`, `team-round-tabs.tsx`, `team-match-card.tsx`, `team-result-logic.ts`; knockout `ko-bracket-logic.ts`, `ko-round-toolbar.tsx`, `ko-bracket-panel.tsx`, `ko-list-table.tsx`; PairingsView's `useResultChange` in `use-result-change.ts`.

**What stays view-specific, and why:**

- **Result entry — three mechanisms.** PairingsView: `useRoundData.enterResult` on games (`useResultChange`). TeamPairingsView: the same `enterResult` on boards, plus the board-order swap with its own optimistic update. KnockoutView: its own optimistic update of the page's pairings with a per-game ledger (`beginKoResultEntry` / `settleKoResultEntry`), then `router.refresh()` — its rounds are props, there is no round cache to settle into. One hook over the three would be a switch on the view.
- **The round made by hand.** PairingsView opens its pairing editor on the new round; the team view creates the round and opens the team match editor; the knockout view asks the bracket side first (double elimination), opens the player match editor or leaves the teams to the embedded team view, and refreshes the page.
- **Toolbars.** Each view's controls differ (round chips vs tabs vs bracket / list tabs, reset of a schedule, colour swap, edit matches, side picker); they share the hooks' state, not markup.
- **Accepted deviation:** a retry from the BlockedActionDialog runs the handler of the render in which the user clicked (the handler is captured in the offer), not the latest render's. It follows from moving the views' handlers into shared hooks as plain functions (no per-view `useCallback`).
- **E2E:** the parity specs for the team and knockout round lifecycles (`e2e/tests/ui/refactor-parity/team-round-lifecycle.spec.ts`, `knockout-round-lifecycle.spec.ts`) were written but not executed in this round.
- **Interactions inside open popups** (added after the round, 2026-12-13, `open-issues-after-refactoring.md` C9): the view-behaviour tests call the handler props of Selects and dialogs without opening them. Real clicks in happy-dom now cover them in `src/components/pairing/__tests__/dom/`: PairingsView (result Select by mouse and keyboard, colour-swap confirmation, delete-round AlertDialog with cancel / Escape / focus return, BlockedActionDialog accept / workaround / Escape, sort warning "sort and continue", unrated lottery confirm / Escape), TeamPairingsView (home-perspective result Select for SWISS_TEAM / RR_TEAM / KNOCKOUT_TEAM, player swap Select, delete / reset AlertDialog, reopen busy state), KnockoutView (bracket / list tabs, result Select with rollback, `confirm()` delete, the tied-match resolver's picks across renders, the `enterResults` way out landing on the list) and the child state of ExclusionDialog and SeedingEditor (ticks, reorder by rating / randomize / keyboard). Pointer dragging stays e2e-only.

**Fix round after the review** (TDD, each a red then a green commit): a thrown team round delete is toasted (was an unhandled rejection); the knockout view's `enterResults` way out also switches to the list view; the team result entry and board swap PATCH the round on show (`roundData.roundNumber`), not the selection a re-sync may have moved. New tests pin the knockout busy flag over a delete / delete-later, the team reopen button's busy state, the cache drop of a team round force-completed off screen, the Chess960 banner while a team round loads, and the markup of a loaded team round (`view-behaviour/team-round-loaded-dom-pin.test.tsx`, a digest like `pairing-views-dom-pin.test.tsx`, which never renders a loaded team round). Product decisions found on the way: `open-issues-after-refactoring.md` A15.

## Issue 5: one source for stage scoping

- **Step 0.** Tests for `api/tournaments/[id]/standings/route.ts` (none today); characterization of the four stage-scope variants including the empty roster and StageGroup scopes; kiosk snapshot tests already exist (13 files).
- **Helpers in `src/lib/stages/`**: `pickActiveStage` (extend `active-stage.ts`; 4 sites), `slotEntrantId(slot)` (9 sites), `resolveStageScope(stage, { onEmptyRoster })` replacing the variants in `score-stage.ts:53-69`, `stages/standings.ts:110-117`, `kiosk/snapshots.ts:419-435`, `public/tournaments/[slugOrId]/page.tsx:221-224`.
- `kiosk/snapshots.ts` uses `loadPublicStagePipeline` (`src/lib/public/public-surface.ts:90`) instead of its copy (378–416), and one shared "completed rounds of the stage" query with the public page; then it is split into one module per snapshot behind `src/lib/kiosk/index.ts`.
- Not in scope: converging classic and score standings across surfaces (open issue A4, a product decision; the header of `src/lib/standings/classic-standings.ts` documents the split).
- E2E gate: `e2e/tests/api/altbach-day/`, the public and kiosk ui specs.

### Issue 5 outcome

Step 0 found more copies than the audit: six of the stage-scope rule (the public crosstable page and `reports/stage-scopes.ts` too), six active-stage picks, 26 slot → entrant id reads. All now go through one definition each in `src/lib/stages/`; each caller passes the options that reproduce what it did before. **The tables below are the list of differences to verify**: wherever two rows differ, the copies disagreed. A suspected defect carries `// Difference to verify (entropy round 2): …` at its call site.

**`pickActiveStage(stages, { single, onAmbiguous, onAllCompleted, sort? })`** (`active-stage.ts`): the ACTIVE stage, else the lowest-index PENDING one; `null` for no stage.

| Caller | one stage | several ACTIVE | all COMPLETED | sort |
|---|---|---|---|---|
| `resolveActiveStage` (round generation; NO_STAGES thrown before the pick) | `it` | `throw` | `throw` | no (query `orderBy`) |
| `loadStagePipelineSummary` (`manage-surface.ts`) | via `resolveActiveStage`, every StageError swallowed → no active stage | | | |
| `loadPublicStagePipeline` (≤ 1 stage short-circuits before; a grouped single stage is read by `resolveSingleStageGroups`) | `none` | `first` | `last` | no |
| kiosk `loadKioskStages` (≤ 1 stage short-circuits before; a single round-robin stage still reads its groups) | `none` | `first` | `last` | no |
| `GET /api/tournaments/[id]/standings` (only with > 1 stage) | `none` | `first` | `last` | no |
| late entry `stageInEffect` | `it` | `first` | `last` | yes (its query has no `orderBy`) |

**`resolveStageScope(stage, slots, groups, { kind, onEmptyRoster, groups, onAllGroupsEmpty?, tournamentId? })`** (`stage-scope.ts`): ungrouped stage 0 → no scope; a later stage → `{ stageId, entrantIds }`; `perGroup` → one scope per non-empty group at any index. The planned `groupedAtIndex0` option was dropped: every `perGroup` caller groups at index 0 as well, and an `ignore` caller never groups.

| Caller | empty roster (later stage) | groups | all groups empty | what the caller does around it |
|---|---|---|---|---|
| score-stage engine (`rankStage`) | `throw` EMPTY_ROSTER | `perGroup` | `throw` EMPTY_ROSTER | sorts the groups by `index` itself |
| `loadStageStandings` | `stageOnly` (`{ stageId }`: every entrant) | `perGroup` | `none` (grouped, no table) | groups in query order |
| public standings page (`resolvePublicStageScope`, `stages/public-surface.ts`) | `emptyList` (`entrantIds: []` = no filter: every entrant) | `perGroup` | `ungrouped` (one table) | not for a bracket stage; a single-stage round robin through `resolveSingleStageGroups` (groups only when it has some) |
| kiosk (standings + crosstable snapshots) | `emptyList` | `perGroup` (A12) | `ungrouped` (one table) | groups read for a round-robin stage on show (opt-in `loadKioskStages(id, { groups: true })`, the standings and crosstable snapshots only); slots read past index 0 or when grouped; a grouped stage → snapshot `variant: "grouped"` |
| public crosstable page (`resolvePublicStageScope`, shared with the standings page) | `emptyList` | `perGroup` (A12) | `ungrouped` (one table) | not for a bracket stage; one crosstable / progress table per group |
| reports (`loadReportScoreStages` / `…ProgressStages` / `loadReportFirstStage`) and the prize list | `emptyList` | `perGroup` (A12) | `ungrouped` (one table) | score stages; groups read for a round-robin stage; a round-robin pipeline whose rounds all lie in one stage (group phase) is probed by the tournament's type (`mayBeGroupedStage`); one table per group; the prize list awards nothing from a grouped current stage |
| TRF stage export (`export/trf/route.ts`) | `stageOnly` (no `entrantIds`: the whole field) | `ignore` | — | kind `individual` (team stages gated before); slots read only past index 0 |
| SWT stage export (`export/swt/route.ts`) | `stageOnly` | `ignore` | — | kind by the stage's system; a team stage keeps its teams and their members; slots read only past index 0 |

The two exports were found in the fix round (eighth and ninth copy); `emptyList` would behave the same there, `stageOnly` says it without the empty-list convention. Pinned in `export/__tests__/trf-stage-route.test.ts` / `swt-route.test.ts`. They keep `ignore` after A12: a stage export is one TRF / SWT file of the stage's games, not a ranking.

Suspected: `emptyList` and `stageOnly` rank the whole field on the stage's rounds (row "stage scope with an empty roster" below); ~~`ignore` ranks a grouped stage in one table across groups, and at index 0 unscoped (row "kiosk stage scope", which also covers the public crosstable page and the reports);~~ fixed (open issues A12: every score-table caller passes `perGroup`); `none` vs `ungrouped` vs `throw` for a grouped stage without group members. Not a scope option but pinned in step 0: a stage without a completed round is ranked by the engine and `loadStageStandings` (everybody on 0) while the kiosk and public pages show their empty state and the reports skip it.

**`slotEntrantId(slot, kind?)`** (`slot-entrant.ts`): with `kind` kind-directed, without it `playerId ?? teamId`; `null` when missing. They differ on a slot with both ids or neither.

| Reading | Sites | the caller's own handling of a missing id |
|---|---|---|
| kind-directed | `resolveStageScope` (all six scope callers), score-stage `groupByEntrant`, `final-ranking.ts` (`entrantIdOf`, roster), kiosk Endstand roster, `transition.ts` `entrantIdOf` | dropped / skipped / `null` |
| kind-directed | `standings.ts` bracket rows, `close-plan.ts` ranked ids, `stage-transition-model.ts` `entrantIdOf` | kept as `""` |
| coalescing | `transition.ts` (preview hash ×2, append check ×2), `qualifier-overrides.ts`, `stage-transition-model.ts` `bracketPairsFromSeeding`, `stage-transition-dialog.tsx` | `""` |
| coalescing | audit `seeding[].entrantId` of `tournaments/[id]/_actions/convert-after-rounds.ts` (convert) and `stages/[stageId]/close/route.ts` | `?? undefined` (as `slot.playerId ?? slot.teamId` gave for `SeedAssignment`'s optional ids) |
| reversed (`teamId ?? playerId`, `undefined` key) | `standings/bracket-ranks.ts` placement ranks — kept separate, `eslint-disable` with the reason | — |
| team first, by truthiness — the writers (`slotEntrantRef(slot)`: `{ teamId }` when the team id is truthy, else `{ playerId }`) | `executeTransition` (fresh and append), `insertPlayoffStage` (definite seeds) | `{ playerId: undefined }` written |

`slotEntrantRef` is the fourth reading, found in the fix round: on a seed with both ids it writes the team, where the coalescing append check of the same `executeTransition` compares by the player. Pinned with strict equality in `transition.test.ts` / `playoff.test.ts` ("the entrant of each written slot"). Not a slot reading and left as is: `insertPlayoffStage`'s tied entrants (`kind === "team" ? { teamId: id } : { playerId: id }`, built from bare ids).

**Kiosk.** `loadKioskStages` stays a thin adapter rather than `loadPublicStagePipeline`: same rows, same pick, but its `stage.findMany` selects no `rounds` column and that query is pinned by the kiosk characterization snapshot. Two kiosk copies remain (open issues E17): `kiosk/stage-pipeline.ts` maps the stage rows itself where `loadPublicStagePipeline` does the same (follow-up: a `select` parameter on the public loader, then the kiosk calls it), and `kiosk/final-ranking.ts` loops over the stages and ranks each one itself where `loadFinalRanking` does the same (it adds only the names and the FINAL gate). `loadCompletedRounds` (`completed-rounds.ts`) is the one completed-rounds query of the kiosk standings / crosstable and the public standings / crosstable pages (the reports derive theirs from the round list they are given). `snapshots.ts` is split into one module per builder behind `kiosk/index.ts`; `snapshots.ts` re-exports it and stays the import path of production code, which the route / page tests mock.

**Guard.** ESLint `stage-scope/no-hand-written-slot-entrant` (`stages/slot-entrant-lint.mjs`, all of `src/` but tests and `slot-entrant.ts`) reports `c ? x.teamId : x.playerId` and `x.playerId ?? x.teamId` (either order, same object); since the fix round also `x.playerId || x.teamId`, `x[c ? "teamId" : "playerId"]`, the writers' `c ? { teamId: x.teamId } : { playerId: x.playerId }` (→ `slotEntrantRef`), static computed members (`x["playerId"]`) and ids destructured from one object pattern (`const { playerId, teamId } = x; playerId ?? teamId`, renamed, defaulted or as a parameter). Behaviour tested on snippets in `stages/__tests__/slot-entrant-lint.test.ts`; the wider rule finds nothing else in `src/`.

**Further copies (fix-round sweep).** MCP tools (`src/lib/mcp/`) go through the REST routes; `export/stage-workbook.ts` uses `loadStageStandings` / `loadFinalRanking`; `reports/prize-list.ts` uses `loadReportScoreStages` / `loadFinalRanking`; `src/lib/prizes`, the dashboard pages and `src/components` hold no scope copy (the pairings page only counts slots). Left as they are, because they read a pairing roster, not a score table's scope, and take one id kind only: `round-generation/manual.ts` (roster of a cut-seeded stage, `entryRank` not null, empty → whole field, gated by `isMultiStage`, not by index), `round-generation/knockout.ts` (seeded bracket slots), `round-generation/playoff-round-robin.ts`, `knockout-individual.ts`, `knockout-team.ts`, `stages/placement.ts` (one-kind reads of their own engine's slots: `slot.playerId` / `slot.teamId`, dropped with `!== null` / truthiness).

**Verdicts** (fix round, after the review; behaviour unchanged):

| Difference | Verdict |
|---|---|
| Empty roster of a later stage (`throw` / `stageOnly` / `emptyList`) | Not reachable in normal flows: the transition writes the slots before a later stage gets rounds. Recorded; no change. `emptyList` could collapse into `stageOnly` later: the calculators read an empty list as "no filter", so the two are only told apart by the scope argument (each surface's option is pinned there, individually mutation-proven). |
| StageGroups ignored (`ignore`) by the kiosk standings / crosstable, the public crosstable, the reports and the prize list | Real, user-visible gap: a grouped stage shows one table across groups that never played each other. Needs a grouped snapshot shape and grouped views, not an option flip; extension of open issue A4 (open issues A12). **Fixed** (A12, `feat/grouped-stage-views`): grouped kiosk snapshot shapes (`variant: "grouped"`) and views, one crosstable per group on the public page, per-group report tables, the prize list awards nothing from a grouped current stage; every one of these callers passes `perGroup` / `ungrouped`; the step-0 pins of the grouped fixtures changed in the red commits. |
| Grouped stage without group members (`throw` / `none` / `ungrouped`) | Intended per layer: the engine must not cut from it, the arbiter table shows nothing, the public page one table. At index 0 the public page's `ungrouped` cannot be told from `none` (both render one unscoped table). |
| Active-stage pick (`throw` vs `first` / `last` / `none`) | Intended: the write path throws, the read surfaces degrade. |
| Slot readings (kind-directed, coalescing, reversed, team-first) | No observable difference: the engines never write a slot or emit an entry with both ids or with neither. |
| Stage without a completed round (ranked by the engine and `loadStageStandings`, empty state elsewhere) | Intended. |
| `GET /standings?stageId=<implicit stage>` on a single-stage WAM | Answers one score table instead of the WAM groups (the `stageId` path is `loadStageStandings`, not `loadClassicStandings`). Small defect, recorded (open issues A13). |
| `team-calculator.ts` without withdrawal credit cut-offs | Product decision: in RR_TEAM a team withdrawn after round 2 still scores its scheduled round-4 bye (open issues A14). **Decided and fixed** 2026-12-13: team standings follow the individual cut-offs (see "Differences to verify"). |

## Differences to verify (after the move, each on its own)

| Where | Today | Suspected | Verdict (Issue 2 rows: reviewed 2026-12-13) |
|---|---|---|---|
| `swiss-team.ts:315-317` | deletes the PENDING placeholder; `swiss.ts` reuses it so its ExcludedRound rows survive | team exclusions lost | **Intended.** Exclusions exist only for individual Swiss (`3cb79ac7`): the byes route answers other systems with a 409 and the exclusions PUT refuses them (`EXCLUSIONS_NOT_SWISS`), so a team placeholder carries no request to keep. Marked at the call site. |
| `rr-team.ts:325-332` (manual), `knockout-team.ts:365`, `knockout-individual.ts:515` | no publish and / or no audit entry; the individual twins do both | missing audit / notification | **Fixed.** Knockout round 1 publishes (`3037eb26` red, `c098f06a` green); knockout first round / advance, team knockout and the rr-team manual round write ROUND_GENERATED, a forced start rides on the round-1 entry (one row, no route fallback), team knockout / rr-team manual publish like their twins — a no-op, team rounds have no Pairing rows (`cb16bbfe` red, `e10c6a17` green). |
| individual round-robin, knockout, WAM | no withdrawn re-check inside the transaction; every team generator and Swiss have one | race left open | **Accepted.** Round 1 is covered by `markStageActive` (`roundOneSeatsAny` refuses a player withdrawn meanwhile and seated by the round); a later round has only the millisecond window between plan read and transaction and ends like a withdrawal right after pairing. Same for the team knockout advance (whose plan does read `Team.active`). Marked at each call site. |
| every generator but Swiss, Swiss team and the round made by hand (found in the review) | a leftover PENDING round of a planned number (a bye request in a pipeline whose Swiss stage closed early, a restored backup) fails the round insert: 409 ROUND_ALREADY_CREATED for good | generation blocked | **Fixed.** Step P discards the PENDING rounds of every planned number as the first statement (`discardLeftover`; no generator creates a PENDING round itself); a started round still answers ROUND_ALREADY_CREATED (`e7495cfa` red, `fed47924` green). |
| `swiss.ts` vs `manual.ts` (reused placeholder) | Swiss deletes only its Pairing rows, the round made by hand also TeamPairing rows | – | **Harmless.** A Swiss round has no team matches. |
| `swiss.ts`, `swiss-team.ts` vs `manual.ts` | publish / audit only when the response read found the round | – | **Harmless.** The round is missing only if deleted right after the commit; the notification then finds nothing. |
| knockout tiebreak / advance, double elimination, placement, playoff | the audit entry without the forced-start record | – | **Harmless.** The override exists only for round 1. The knockout ones never create it; placement and playoff create round 1 only when every round of the qualifying stage was deleted after its transition, and then the rounds POST's fallback row (`auditStartingOrderOverride`) records it — the only path that still needs that fallback (final cleanup: `24158923`, pinned in `persist-characterization/invariants.test.ts`). |
| `rr-team.ts` random seed order | own inline Fisher-Yates (step 0) | – | **Resolved by the move** (`153d371a`: `shuffleInPlace`, same order from the same draws). |
| stage scope with an empty roster | kiosk and public page pass `entrantIds: []`, read as "no filter" | everyone shown | **Not reachable** (Issue 5): in normal flows the transition writes the slots before a later stage gets rounds; recorded, `emptyList` may later collapse into `stageOnly`. |
| kiosk stage scope | StageGroup scopes skipped | wrong table for grouped stages | **Real gap** (Issue 5): also on the public crosstable, the reports and the prize list; needs a grouped snapshot shape and views (open issues A12, extends A4). **Fixed** (A12): one table per group on every surface. |
| settings PUT, duplicate `publicSlug` | Prisma P2002 → alerting 500 (`me/profile` answers 409 `slugTaken`) | should be 409 | **Fixed** (Issue 3 review): the settings PUT and the create POST answer 409 `{ error: apiError.slugAlreadyInUse, code: PUBLIC_SLUG_TAKEN }` on the unique violation (rolled back, no alert); the event POST / PUT answer their existing 409 `slugAlreadyInUse` also when another event took the slug after their probe (`ff11ac3d` red, `25bdf2f9` green). |
| `team-calculator.ts` | no withdrawal credit cut-offs | may be intended | **Product decision** (Issue 5; open issues A14) — **decided and fixed** (owner, 2026-12-13): team standings follow the individual cut-offs. `withdrawal.ts` runs the rule once over entrant rows (player and team adapters); a withdrawn team keeps every row in rounds of a system paired one at a time (SWISS_TEAM, KNOCKOUT_TEAM), and every round-robin round (RR_TEAM, a team round-robin stage) is read as a schedule: a bye or a match it did not come to after its last appearance credits neither match nor board points; applied by `buildTeamContext` and the team progress table (`e67a2fa3` / `f2348aed` red, `02316e5d` / `2b1cefb4` green; review fixes `4ad59b53`, `8d80901b`, `66ec4e16`). Round-robin rounds paired one at a time (rrMode manual, the pre-filled round after a conversion, a round made by hand) credit every row (open issues A18, `15d63011` / `29e4f7b5`; one ambiguous case left open there). |

## Verification

- Per branch: the gate above; the write logs and DOM pins recorded in step 0 are unchanged at the branch tip (`git diff <step0>..HEAD -- '**/__snapshots__/**'` is empty), except the lines a reviewed fix changed on purpose in its red commit (Issue 2: the publish / ROUND_GENERATED lines after the commit and the leftover-placeholder discard, see the verdicts above).
- Shrink check at the end: source-text allowlist ≤ 150 files; `grep -c '\$transaction' src/lib/pairing/round-generation/*.ts` only in `persist-round.ts` and the exempt file (`unrated-lottery.ts`); no `route.ts` over 350 lines without a listed reason; `team-pairings-view.tsx` and `knockout-view.tsx` under about 600 lines; one definition each of `pickActiveStage`, `slotEntrantId`, `resolveStageScope`.
- Manual run on the last branch (`npm run dev`, test copy with "Fill with random results"): one tournament per type — generate, enter results, reopen, delete a round; team and knockout views; public standings and kiosk for a two-stage pipeline.
- Final Fable review across all five branches before anything is merged.

## Round outcome

**Integration branch** `refactor/entropy-round-2` (not pushed, not merged into `master`). Merges: `ee8a5188` (`refactor/test-entropy` into `refactor/round-persist-skeleton`), `4197a1a9` (`refactor/round-persist-skeleton` into `refactor/route-rules-to-lib`; the integration branch starts at that branch's tip `824a478c`), `0bfe33ae` (`refactor/stage-scope-single-source`), `5ac98e1a` (`refactor/pairing-views-shared-hooks`). Then a final cleanup on the integration branch (forced-start fallback test and comments, this section, open issues, stale test comments, MCP catalogue prose).

**Shrink check** (measured at the end of the round):

| Check | Target | Before | Measured |
|---|---|---|---|
| Source-text allowlist entries | ≤ 150 | 204 (ratchet landed; 215 by the audit) | 110 |
| Files with `$transaction` in `src/lib/pairing/round-generation/` | `persist-round.ts` + the exempt file | 11 generator files, 15 transactions | 2: `persist-round.ts`, `unrated-lottery.ts` (exempt) |
| Largest `src/app/api/**/route.ts` / `_actions` module (code lines) | ≤ 350, no exemption without a reason | 856 (`tournaments/[id]/route.ts`) | 312 (`players/[playerId]/route.ts`); largest `_actions` module 201 (`tournaments/[id]/_actions/convert-after-rounds.ts`); exemption list empty |
| `team-pairings-view.tsx` / `knockout-view.tsx` / `pairings-view.tsx` (lines) | about 600 | 1,401 / 1,208 / 517 | 608 / 642 / 496 |
| Definitions of `pickActiveStage`, `slotEntrantId`, `resolveStageScope` | one each | 6 / 26 / 6 copies | one each (`stages/active-stage.ts`, `stages/slot-entrant.ts`, `stages/stage-scope.ts`) |

**Deliberate behaviour changes** (16; each a red then a green commit; the other nine red → green pairs of the round fixed test tooling: the source-text detector, the component harness, a clock-dependent landing test):

| # | Issue | Red → green | What users / API clients see |
|---|---|---|---|
| 1 | 1 | `1340027f` → `5612acde` | Kiosk pairings: a board of a full-point team bye shows 1, not ½. |
| 2 | 1 | `23797998` → `ebcb5aa3` | Kiosk latest results and knockout bracket: a bye shows its points ("1", "½", "0") and the opponent "bye", not a raw enum name or "?". |
| 3 | 1 | `3a7fc65e` → `7fa84e30` | Tournament hero: read-only when no access is resolved (fails closed; not reachable today, the layout redirects first). |
| 4 | 2 | `3037eb26` → `c098f06a` | Players get the pairing mail for knockout round 1, as for later rounds. |
| 5 | 2 | `cb16bbfe` → `e10c6a17` | Activity log and public audit feed list ROUND_GENERATED for knockout, team knockout and manual team round robin rounds; a forced unsorted start rides on the round-1 entry (one row). |
| 6 | 2 | `e7495cfa` → `fed47924` | A leftover PENDING round (bye request, restored backup) no longer blocks generation with a permanent 409 ROUND_ALREADY_CREATED; it is discarded. |
| 7 | 3 | `398a8238` → `dead811e` | Settings PUT and both type conversions with FIDE break-glass answer the revoked `fideMode` / `fideModeRevokedAt` (as stored), not the old values. |
| 8 | 3 | `6edb734f` → `fd1ff0cf` | `PATCH …/rounds/[n]/pairings` on a team tournament answers 400 `pairingsIndividualTournamentOnly`. |
| 9 | 3 | `ff11ac3d` → `25bdf2f9` | A taken `publicSlug` answers 409 `PUBLIC_SLUG_TAKEN` (tournament PUT / POST) and 409 `slugAlreadyInUse` (event POST / PUT, also when taken after the probe) instead of an alerting 500. |
| 10 | 3 | `0a0cfe35` → `573dbee4` | `autoAssignGroups` only for a Scheveningen round robin (400 `AUTO_ASSIGN_GROUPS_NOT_SCHEVENINGEN` otherwise), under the player lock, audited as TOURNAMENT_SETTINGS_UPDATED. |
| 11 | 3 | `1bf74f84` → `982be5dc` | A player PATCH that withdraws / reinstates and changes the group writes both audit entries. |
| 12 | 3 | `a80d280b` → `b532af75` | After a manual pairing edit the round keeps each game's broadcast game: the live badge stays. |
| 13 | 3 | `1541a51e` → `de19dec7` | A settings change raced by a round generated after its pre-check is refused by the round-dependent locks (rolled back) instead of committed. |
| 14 | 4 | `d3bdb6f5` → `ec4a2eb0` | Team view: a round delete that throws is toasted ("failed to delete round") instead of an unhandled rejection. |
| 15 | 4 | `d546b90a` → `3715d197` | Knockout view: the "enter results" way out of a blocked action also switches to the list view. |
| 16 | 4 | `dab8ce20` → `ca86facf` | Team view: result entry and board swap PATCH the round on show, not a selection a re-sync moved. |

**Not verified:**

- Playwright e2e not executed: no `bin/bbpPairings` in the worktrees. The two new parity specs (`e2e/tests/ui/refactor-parity/team-round-lifecycle.spec.ts`, `knockout-round-lifecycle.spec.ts`) were written but never run.
- No Swiss scenario against the real engine (the characterizations stub it).
- The manual dev-server run (see "Verification") was not done.
- Integration tests (`RUN_INTEGRATION=1`, throwaway DB): only the three files that also fail on `master` fail — `late-entry-and-move-race` (1 test), `result-entry-race` (1), `backup-restore-knockout` (3).

## Follow-up builds (2026-12-13)

Three modules of open issue A9 (`docs/plans/open-issues-after-refactoring.md`), built on the owner's decision of 2026-12-13 (branch `feat/completion-mail-and-badges`), then reworked after the review of 2026-12-14:

- **`swt-from-import.ts`** moved to `src/lib/export/__tests__/helpers/` (a test helper).
- **Tournament-completed mail** (`docs/plans/player-journey-bundle.md`, C1): sent by the daily reminder cron for published tournaments completed (`Tournament.completedAt`) between 7 days and 2 hours ago, and by "Send reports now" (`POST /api/tournaments/[id]/notify-completed`); once per normalized email, claim then send; no login in the mail, a link to the tournament's portal, where the personal report of a finished tournament is.
- **Achievement badges** (D2): writer, completion and claim triggers, six shipped types, badge wall, report and share-image labels, backfill script; claimed profiles keyed by a real identity (FIDE, DSB, national id) only.

The details, and what stayed deferred, are in the status notes of C1 and D2 of `docs/plans/player-journey-bundle.md`.

### Migration `20261213120000_reminder_kind_tournament_completed`

```sql
ALTER TYPE "ReminderKind" ADD VALUE IF NOT EXISTS 'TOURNAMENT_COMPLETED';
```

- **Survives:** every row and column.
- **Changes:** the enum catalogue only, no backfill.
- **Lock:** brief lock on the type, no table rewrite, milliseconds.
- **Rollback:** forward-only (PostgreSQL cannot drop an enum value; an unused value is harmless), roll back by reverting the code.

The migration holds the `ALTER` alone: PostgreSQL does not let a transaction use an enum value added in that same transaction. Applied with `prisma migrate deploy` to a throwaway database. No enum list needed an update: the backup format does not carry `ReminderSent`, the GDPR export writes `kind` as it is, and no admin UI or MCP shape lists `ReminderKind`.

### Migration `20261213140000_tournament_completed_at`

```sql
ALTER TYPE "AuditEventType" ADD VALUE IF NOT EXISTS 'TOURNAMENT_COMPLETED_MAIL_SENT';
ALTER TABLE "Tournament" ADD COLUMN "completedAt" TIMESTAMP(3);
```

- **Survives:** every row and column.
- **Changes:** one nullable column; existing rows hold NULL, so no tournament finished before this ships is mailed by the cron (the button can). The audit catalogue gains `TOURNAMENT_COMPLETED_MAIL_SENT` (INFO, not public). No backfill.
- **Lock:** ACCESS EXCLUSIVE on `Tournament` for a metadata-only change (no table rewrite), milliseconds; a brief lock on the enum type.
- **Rollback:** `ALTER TABLE "Tournament" DROP COLUMN "completedAt";` together with reverting the code; the enum value stays (PostgreSQL cannot drop one; unused it is harmless).

Standalone statements, the new enum value unused in the file. Applied with `prisma migrate deploy` to a throwaway database. Pinned column tables updated: `src/lib/backup-fields.ts` (`completedAt` never set by an import or a restore), `src/lib/tournament-cloneable-fields.ts` (not copied), the audit registry (`src/lib/audit/registry.ts`). `src/lib/test-copy/copy-fields.ts` has no Tournament-row table; the MCP trim is an allow-list, unchanged.

### Behaviour changes worth knowing

- `sendEmail` answers `{ ok }`; the reminders and the completion mail record a send only when the transport accepted it, claiming the `ReminderSent` row first and releasing it on failure. One mail per normalized email (trim, lower case) with a deterministic locale, for the reminders too.
- Email portal tokens stay redeemable for a COMPLETED tournament (the portal is where the reports are). The portal of a COMPLETED tournament refuses withdrawal, byes, check-in, accepting the rules and registration (409 `apiError.tournamentFinished*`); every portal route and the report compare the cookie's email with `Player.email` case-insensitively (the RISK-031 expected-fail tests now pass). The report answers only for a COMPLETED tournament, `private, no-store`.
- The personal report (`src/lib/reports/player-report.tsx`) used to read every profile's badge of the tournament and printed names unescaped. It now reads the player's own badges (real-identity profiles only) and escapes every name.
- Imports fire no completion hook: a TRF / SWT import or SWT update that ends in COMPLETED, like the backup import, passes `{ imported: true }` to `syncTournamentStatus` — no badges (only the backfill or a later claim writes them), no mail from the cron. Corrected in the final review (finding 3, 2026-12-14): `completedAt` follows every status write in the same data — cleared by every write that results in another status than COMPLETED (the accepted TOURNAMENT_COMPLETED override included), and never stamped by an import or a restore, which also clear a stale one (in-place backup restore, TRF re-sync, SWT update, the imported status sync: `completedAtFor(status, { imported: true })`, `src/lib/completion-clock.ts`). Before, a restore left the clock of an earlier finish on an IN_PROGRESS tournament, and a later import landing on COMPLETED was mailed with it. The ESLint rule `tournament-status/completed-at-with-status` (`src/lib/tournament-status-lint.mjs`) fails on a `tournament.update` / `updateMany` data literal that writes `status` without `completedAt`.
- The badge writer re-reads the profile `FOR SHARE` inside its transaction and writes nothing when it was unclaimed or erased meanwhile.

### Not done (open issues)

`docs/plans/open-issues-after-refactoring.md`: A23 (per-person identity behind a shared email address), A24 (portal result submissions complete rounds without the status sync), A25 (OPERATIONS collaborators can send the mail), A26 (a submission of a finished tournament can still be disputed), D18 (the erasure cron deletes badges before it locks the profile).

## Follow-up decisions (2026-12-13)

The owner delegated the product decisions of `open-issues-after-refactoring.md` A10, A11, A13 and A15; they were decided as below and implemented on `feat/product-decisions` (from `refactor/entropy-round-2`), each as a red commit (failing behavioural test) and a green commit.

| # | Decision | Red → green | What users / API clients see |
|---|---|---|---|
| 1 | A11: the full regenerate notifies and audits its mode | `d739caae` → `43f3a6e1` | Players subscribed to pairing e-mails hear about a fully regenerated round (`fireRoundPublished`). ROUND_REGENERATED meta carries `mode: "swiss-full"` / `"round-robin-manual-full"`. |
| 2 | A11: PENDING placeholder rounds do not lock settings (D17 re-check) | `3ec637a5` → `01eda54e` | A bye request's PENDING round 1 no longer locks the KO bracket, the Chess960 mode, FIDE mode or "rounds below existing"; the edit form agrees with the server. The in-transaction re-check keys on count + latest non-PENDING round number. |
| 3 | A11: one answer for a round that is not editable | `77fab0e6` → `ec9b35aa` | `PATCH …/rounds/N/pairings` on a round that is not PAIRED / IN_PROGRESS: explained 409 `ROUND_NOT_PAIRED` (was 400 `editPairingsOnlyWhenPaired`), as the team editor; the view shows the blocked dialog. |
| 4 | A11: reopening a decided bracket un-finishes the tournament | `329ec189` → `37760e1f` | Reopening a round of a finished KNOCKOUT / KNOCKOUT_TEAM (or a bracket stage ending a pipeline) sets the stage ACTIVE and the tournament IN_PROGRESS. Completion again comes from the generation finding the bracket decided. |
| 5 | A11: COMPLETED needs a played round | `1a4ad44c` → `0acd04d5` | `PUT { action: "setStatus", status: "COMPLETED" }` without a non-PENDING round: 400 `tournamentApi.completeNeedsPlayedRound`; the overview's "mark finished" is disabled with the reason. |
| 6 | A11: a reactivated row joins the moved-to WAM group | `3730f861` → `27866db2` | Moving back into a WAM with a group gives the reactivated row that group (both modes), except a row the schedule already paired — it keeps its group (WAM_GROUP_SCHEDULE_BOUND; the decision as written would have broken that rule). |
| 7 | A11: the FIDE-mode checkbox follows the server rule | `4724d2ff` → `b1bcb348` | The checkbox is disabled with the reason when `checkFideModeTransition` would refuse; while FIDE mode is being enabled, club protection, STANDARD acceleration and Burstein are disabled with a reason. Saved ACTIVE: they stay offered (the save's break-glass). |
| 8 | A11: no auto-assign of Scheveningen groups after pairing | `a3748aca` → `4f0cc09b` | `PUT { action: "autoAssignGroups" }` once a non-PENDING round exists: explained 409 `SCHEVENINGEN_GROUPS_SCHEDULE_BOUND` (new catalogue entry, class ii); the players page disables the button with the reason and presents the block / toasts a refusal (was silent). |
| 9 | A11: event POST refuses a taken slug | `d3328453` → `0d874a0b` | `POST /api/events` with a `publicSlug` another event holds: 409 `slugAlreadyInUse`, `details.field: "publicSlug"` (was: created under a generated slug); the event form shows the message at the slug field (create and edit). |
| 10 | A13: `?stageId=` of the implicit stage | `5cc2e526` → `c00b1bf0` | `GET …/standings?stageId=<the one stage>` of a single-stage tournament whose stage pairs the system of its type (no groups) answers the classic answer (WAM groups, knockout tables) plus `stages`; unknown `stageId` still 404. Narrowed in the review (F3, below): a lone stage of another system or with groups keeps the stage path. |
| 11 | A15: FIDE break-glass in the knockout view | `ad7ca543` → `ea219667` | Reachable (a FIDE-mode Swiss with a KNOCKOUT stage). Deleting such a bracket round with recorded results opens the break-glass dialog instead of an error toast; confirming deletes and revokes FIDE mode. |
| 12 | A15: Chess960 "redraw all" in the knockout view | `8e8f2e19` → `09a1a890` | KNOCKOUT in Chess960 GAME mode: the round on show (not completed, editable) has the "redraw all" button. DOM pin: only the `KNOCKOUT/rw/*/chess960Game` digests changed. |
| 13 | A15: round-1 lottery for SWISS_TEAM only | `f7425bbd` → `c7d5c9aa` | RR_TEAM (manual) no longer offers the lottery dialog / `drawUnratedLottery` way out (the server never offers it there). |
| 14 | A15: the embedded KNOCKOUT_TEAM team view | `99e864f5` → `46f43e34` | Verified real. The team result entry inside a team knockout shows no "Generate round" (the bracket view generates), and it shows the round selected in the bracket view (`steerRoundNumber`): "enter results of round N" lands on round N. |
| 15 | A10: one redirect for the "new" pages | `3c8e7d9a` → `9ccd232e` | A non-manager on `/events/new` goes to `/tournaments` (was `/`), as on `/tournaments/new`; a signed-out visitor returns to the form after login. |

MCP descriptions / `src/lib/mcp/api-catalog.ts` follow each changed answer (regenerate_round, edit_pairings, reopen_round, set_tournament_status, auto_assign_groups, create_event, the standings and tournament PUT catalogue entries).

### Review fixes (2026-12-14)

The review of `feat/product-decisions` found gaps in several decisions; each was fixed as a red / green pair on the same branch.

| Finding (decision) | Red → green | What users / API clients see |
|---|---|---|
| F1, F4 (14, 13): the team view keyed on the type | `709c5a3e` → `ccf8e452` | The team view decides generation, `pairManually` / `previewAgain` / `deleteRound` / `tryOtherEngine` and the lottery on the system in effect (the stage's system, else the type; the pairings page passes it): a KNOCKOUT_TEAM stage of a converted pipeline gets no second "Generate round"; a team Swiss stage of such a pipeline keeps its lottery. |
| F2 (3): the "enter results" way out | `121fd3d2` → `8ff0ca18` | After `ROUND_NOT_PAIRED`, "enter results" leaves edit mode and reloads the round (individual, team; the knockout list closes the editor and refreshes); a PENDING round gets the block with no way out. |
| F3 (10): which lone stage is the tournament | `ef076c6f` → `1702c175` | `?stageId=` answers the classic path only when the single stage pairs the system of the type and has no groups (`isClassicSingleStage`); the answer then also carries `stages`. A lone stage of another system or with groups answers the stage path as before. |
| F5 (8): the lock of auto-assign | `2fc7b655` → `509922b4` | Auto-assign takes every player, then the Tournament row (where round generation meets it), then reads the started rounds. A generation planned from the old groups whose transaction commits after the auto-assign is recorded in open issues D19. |
| F6 (2): lowering `rounds` past a PENDING round | `8e70561b` → `27367ba1` | Lowering below a PENDING round that holds bye requests / exclusions (or a restored placeholder's games): explained 409 `ROUNDS_BELOW_PENDING_ROUND` naming the round and what it holds (pre-check and re-check under the round locks); empty placeholders above the new count are deleted in the settings transaction. |
| F7 (11): FIDE mode and brackets | `971e4f24` → `554fe447`, `b7ad86cb` → `fc51f9f2` | The KO_RESULT_LATER_ROUND way out opens the FIDE break-glass dialog on a FIDE lock (no dead-end toast); the knockout view's dialog says that deleting the bracket round revokes FIDE mode (`fideMode.blockedBracketRoundDeletion`). `POST /stages` and `POST /stages/from-preset` with a non-Swiss stage under active FIDE mode: explained 409 `STAGE_FIDE_MODE`, accepted with the FIDE break-glass (revokes FIDE mode with the stage). |
| F8 (6): the kept WAM group | `a626ccde` → `800acfb5` | A move back whose returning row keeps its group answers `moves[].groupKept` (name, group, requested, rounds, `byesOnly`), also in the PLAYER_MOVED audit; the move dialog shows a notice. |
| F9 (4): one transaction for the reopen | `f081826e` → `9a5d15cd` | The decided bracket's reopen writes the stage, the status and the audit entry in one transaction (Tournament row first); run-level tests for double elimination in both grand-final modes. |
| F10 (5): what "played" means | `8c4eb8c5` → `de327210` | COMPLETED needs a round with an entered result or a COMPLETED round; the 400 carries `code: "completeNeedsPlayedRound"`. |
| F11 (9): the taken slug once | `b4d6ac32` → `dec4682a` | The event form shows a taken slug at the field only (no second toast). |
| F12 (7): the reason names the control | `8a02c2d4` → `f5b02c28` | With engine JaVaFo and a stored Burstein algorithm, the FIDE-mode reason says to switch the engine to bbpPairings and pick Dutch. |
| (i): Scheveningen button | `51758a48` → `8bd4617a` | The players page offers "auto-assign groups" only for a Scheveningen round robin (`canAutoAssignGroups({ type, rrMode })`). |
| Real-click findings | `2fbd2cb3` → `570084e5`, `3f27208d` → `dd6f53bd` | The seeding drag handle's name is translated (`knockout.seeding.dragToReorder`); the round buttons of all three pairing views carry `aria-pressed`. |
| F13: docs | `571ce5ec` | Pairing notifications are e-mail only; the notifier is not idempotent. |

### Final review fixes (2026-12-14)

The final review of `refactor/entropy-round-2` found ten gaps; eight were fixed as red / green pairs on the same branch, two recorded (`docs/plans/open-issues-after-refactoring.md`: A33, E20; also E19 re-checked, E21, F10).

| Finding | Red → green | What users / API clients see |
|---|---|---|
| 1: standings GET without `stageId` | `1d7a8021` → `9a806c43` | `GET …/standings` of a single-stage tournament whose stage is grouped or pairs another system than the type answers that stage (`variant: "grouped"` for a grouped round robin) with or without `?stageId=`, as the dashboard, public page, kiosk, reports and MCP `get_standings` already did. |
| 2: a WAM stage per WAM group | `112845d3` → `063825bb` | The standings / two-column standings / crosstable / progress reports and their Excel twins, and the kiosk crosstable print one table per `Player.group` label (two or more labels) for a plain WAM and stage 0 of a WAM → knockout pipeline (`loadWamGroupScopes`, `loadGroupStandings`); the prize list awards no overall place from a grouped WAM (preliminary per group before the bracket is decided; a plain WAM: per group). |
| 3: the completion clock | `53b92690` → `801006a6` | Every `Tournament.status` write writes `completedAt` (cleared off COMPLETED; never stamped by an import or a restore, which clear a stale one): no completion mail for an imported or restored completion. ESLint `tournament-status/completed-at-with-status` guards new writers. |
| 4: FIDE mode and non-Swiss stages | `7ea24ec1` → `c34a42fc` | Switching FIDE mode on over a stage of another system is refused 400 `tournamentApi.fideModeNonSwissStage` naming the stage (settings form: the checkbox is disabled with that sentence). A stage close that would insert a knockout / round-robin playoff under FIDE mode answers 409 `STAGE_FIDE_MODE`; the FIDE break-glass revokes FIDE mode in the close's transaction. |
| 5: one completion mail per lifetime | — | Recorded: A33 (owner decision; a later completion is not mailed). |
| 6: badges and a withdrawn team | `bfdfbfc9` → `bf6629f7` | A member of a withdrawn team counts as withdrawn: no PERFECT_SCORE / NO_FORFEITS there, the tournament does not count toward IRON_PLAYER; the profile export says the same. |
| 7: mail jobs alert an admin | `9d143f34` → `0e19c940` | A reminder / completion-mail run that throws, or in which every attempted send failed, sends one CRON_FAILED admin alert (respecting `notify.adminEnabled`). |
| 8: a lone bracket stage reopened | `af936c43` → `3ebbbe98` | A single KNOCKOUT / KNOCKOUT_TEAM / PLACEMENT_BRACKET stage under a non-knockout type is reopened with its tournament when its decided bracket gets an open round again; the next generation decides it again. |
| 9: the team view's system in effect | `0d7c7c38` → `4ce0ff08` | A single team stage pairing another team system than the type drives the team view by its own system (`loneStageSystem`). The individual view (E19) and the view choice of a single stage (E21) are recorded. |
| 10: two views past ~600 lines | — | Recorded: E20. |
