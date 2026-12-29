# Open issues after the maintainability refactoring

Everything known and **not fixed** after the maintainability refactoring ([maintainability-refactoring.md](maintainability-refactoring.md)) and its follow-up fix rounds (`fix/refactor-followup-bugs`, `fix/final-followups`). Each item was checked against the code at commit `3c1b4869` on 2026-11-29; items found fixed were dropped. Per item: what, where, impact, why it was left, suggested next step.

Severity per group: **high** (users see wrong content or data can be corrupted), **medium** (wrong or inconsistent behaviour in edge cases, missing safety net), **low** (maintainability, narrow races, cosmetic).

| Group | Severity | Items |
|---|---|---|
| [A. Decisions needed from the owner](#a-decisions-needed-from-the-owner) | medium | 29 open (33 listed; A10, A11, A13, A15 decided and done 2026-12-13) |
| [B. Translations (needs native speakers)](#b-translations-needs-native-speakers) | high | 7 |
| [C. Test suite and infrastructure](#c-test-suite-and-infrastructure) | medium | 9 |
| [D. Concurrency leftovers](#d-concurrency-leftovers) | low | 20 |
| [E. Code-structure follow-ups](#e-code-structure-follow-ups) | low | 21 |
| [F. UI/UX and accessibility](#f-uiux-and-accessibility) | low | 10 |
| [G. Pre-existing bugs pinned by expected-fail tests](#g-pre-existing-bugs-pinned-by-expected-fail-tests) | medium | 14 areas, 33 files (63 expected failures) |

---

## A. Decisions needed from the owner

Severity: **medium**. Behaviour that the refactoring pinned instead of changing, because the right behaviour is a product decision.

### A1. Four round-status rules

- **What:** four writers decide a round's status after results change, each with its own rule (`src/lib/results/round-status.ts`):

  | Rule | Writer | KO-aware | Reads current status | Byes count as results | Reopens a COMPLETED round |
  |---|---|---|---|---|---|
  | `individualRoundStatusAfterEntry` | rounds PATCH, individual | yes | yes (IN_PROGRESS only from PAIRED) | yes | no |
  | `teamRoundStatusAfterEntry` | rounds PATCH, team | no (a tied 2:2 KO-team match completes the round) | yes | bye boards ignored | no |
  | `submissionRoundStatus` | result-submission approval | no | no (can downgrade COMPLETED to IN_PROGRESS) | yes | yes, implicitly |
  | `disputeTeamRoundStatus` | dispute resolution, team | no | yes | bye boards ignored | yes |
  | *(none)* | dispute resolution, individual | – | – | – | **never writes a status** |

  Also: submission approval never calls `syncTournamentStatus` and takes no auto-backup even on OVERRIDE; clearing every result leaves IN_PROGRESS; a PAIRED round with a bye moves to IN_PROGRESS even when only NOT_PLAYED is sent (plan Issue 4 items 1, 2, 9).
- **Where:** `src/lib/results/round-status.ts`; individual dispute: `src/app/api/tournaments/[id]/disputes/[disputeId]/route.ts`; expected-fail pin RISK-029: `src/app/api/tournaments/[id]/disputes/[disputeId]/__tests__/state-machine.test.ts:221` ("resolving an individual dispute to NOT_PLAYED on a COMPLETED round must reopen the round").
- **Impact:** the same result change leaves a round in different states depending on the path (arbiter entry, player submission, dispute); an individual dispute that clears a result leaves a COMPLETED round completed.
- **Why left:** the refactoring was behaviour-preserving; which rule is right is a product decision.
- **Next step:** decide one rule per question (KO-aware? reopen? byes?), then unify into one function with options and delete the RISK-029 marked pin.

### A2. Report availability rule and its Excel consequences

- **What:** `isReportAvailable` (`src/lib/reports/availability.ts`) is the toolbar's rule, now shared by the Excel export and the bulk dialog. Quirks it carries:
  - individual KNOCKOUT is not "individual": player cards, norm list and IT1 are refused, match protocols (a team report) are offered;
  - IT3 is offered for FIDE-rated team types;
  - ~~a KO-first pipeline's progress table is refused (its standings still give the stage workbook);~~ **Fixed (F-C3):** the progress table is offered for every type; a pipeline's Excel progress is the stage workbook, as for the other whole-tournament tables;
  - ~~the toolbar shows the Excel button for a single-stage KNOCKOUT / KNOCKOUT_TEAM's standings, standings-2col and crosstable, which the export answers with a plain-text 400; the bulk dialog's Excel mode hides those three tables for every knockout~~ **Fixed (F-B6):** the export builds them, ranked by the bracket like the page (A3), and the bulk dialog's Excel mode offers them.
- **Impact:** missing reports for individual knockouts.
- **Why left:** following the UI rule was the decision of the parity work; passing the stage count to the toolbar needs a new query on the reports page, which changes the page characterization's call log (`reports-page-characterization.test.tsx`).
- **Next step:** decide whether KNOCKOUT counts as individual for player cards / norm list / IT1 and whether match protocols belong to it; pass `multiStage` to the toolbar and dialog and hide the Excel button where the export refuses.

### A3. Reports page shows wrong content where Excel deliberately differs (`HTML_WRONG`)

- **What:** pinned in `src/app/api/tournaments/[id]/export/__tests__/excel-html-parity.test.tsx` (`HTML_WRONG`):
  - ~~single-stage KNOCKOUT / KNOCKOUT_TEAM standings, standings-2col and crosstable are printed as a Swiss-style score table (points, Buchholz): the winner of a tied match can rank below the player they eliminated. Excel refuses (400, single and bulk);~~ **Fixed (F-B6):** the page and Excel rank the score table's rows by the bracket (`rankStandingsByBracket`, `src/lib/standings/bracket-ranks.ts`; all three KNOCKOUT configurations and KNOCKOUT_TEAM; a pipeline whose first stage is a bracket: that stage's ranking), and the two surfaces are compared cell by cell again (parity test, "knockout (F-B6)"); ~~the progress table stays not offered for a knockout;~~ **Fixed (F-C3):** a knockout's progress table is its own, bracket round by bracket round (`src/lib/reports/knockout-progress.ts` + `knockout-progress-data.ts`): rows in bracket-rank order (`loadBracketRanks`), one column per bracket round (its tiebreak sub-rounds folded in; double elimination: "Winners R n" / "Losers R n" / grand final / reset), a cell = opponent's row, colour and result of a single game, the score of a best-of-n or team match, the tiebreak score, a bye (+), and won / lost; empty once the entrant is out. All three KNOCKOUT configurations, KNOCKOUT_TEAM and a pipeline's KNOCKOUT / KNOCKOUT_TEAM / PLACEMENT_BRACKET stage, on the reports page (single, bulk, print), in Excel (single-stage; a pipeline gets the stage workbook) and on the public crosstable page's progress view; compared cell by cell in the parity test and pinned by `e2e/tests/api/altbach-day/07-derived-knockout.spec.ts` ("F-C3");
  - on a pipeline the page prints one unscoped table across all stages, folding knockout games into the qualifier's Buchholz (Excel writes the stage workbook);
  - bulk print drops the Chess960 starting position from pairings (`reports/_views/registry.tsx:69`; Excel keeps it).
- **Impact:** wrong printed standings for pipelines.
- **Why left:** HTML is the reference surface; changing it was out of scope of the parity work.
- **Next step:** print the stage tables for pipelines and the Chess960 position in bulk print; then remove the `HTML_WRONG` block.

### A4. Standings surfaces differ from the reports page

- **What:** each surface loads standings its own way (plan Issue 3 items 6, 9, 10, 11, 20):

  | Surface | Loader / calculator | Players | Stage scope on pipelines | Category filter | Knockout shown as |
  |---|---|---|---|---|---|
  | Reports page (`reports/_views/standings-view.tsx`, `crosstable-view.tsx`) | `loadScoreStandings` (+ `rankStandingsByBracket`) | all | first stage (standings), score stages (crosstable) | no | KO ranking: score rows, bracket ranks (F-B6) |
  | Excel export | `loadScoreStandings` (+ `rankStandingsByBracket`, page's builders) | as page | stage workbook | no | as page (F-B6) |
  | Standings API (`api/tournaments/[id]/standings/route.ts:179`) | `loadClassicStandings` (WAM groups, KO ranking) | all | stage-scoped | no | KO ranking |
  | Dashboard standings (`(dashboard)/tournaments/[id]/standings/page.tsx:411`) | `loadClassicStandings` | all | none | yes | KO ranking |
  | Public standings (`public/tournaments/[slugOrId]/page.tsx`) | `loadScoreStandings` / `calculateWamStandings` (+ `loadBracketRanks`) | all | stage-scoped | yes | KO ranking: score rows, bracket ranks (F-A8); a pipeline's bracket stage: stage ranking |
  | Public crosstable (`public/tournaments/[slugOrId]/crosstable/page.tsx`) | `loadScoreStandings` (+ `rankStandingsByBracket`) + `loadCrosstableRounds` | all | `upToRound` + stage scope | no | KO ranking: score rows, bracket ranks (F-B6); a bracket stage: no crosstable |
  | Kiosk and public `standings.json` (`src/lib/kiosk/snapshots.ts`) | `loadScoreStandings` / `calculateWamStandings` (+ `loadBracketRanks`) | all | `upToRound` + stage scope | yes | KO ranking: score rows, bracket ranks (F-A8) |
  | Prize list (`reports/_views/prize-list-view.tsx`, `src/lib/reports/prize-list.ts`) | `calculateStandings` (+ `loadBracketRanks`) | all | final ranking / current score stage | no | KO ranking (F-B6); KNOCKOUT_TEAM awards its teams |

  The shared category filter (`src/lib/category/filter.ts`) renumbers ranks 1..n in order, a shared rank staying shared (since F-B6; it used to lose ties, e.g. a knockout's two third places), uses an active-player map (withdrawn players disappear) and matches AGE with local-time `getFullYear()` (`src/lib/category/predicate.ts:30,35`); dashboard and public page order the category chips differently.
- **Impact:** the same tournament shows different ranks on different screens.
- **Why left:** behaviour-preserving refactoring; which surface is right is a decision.
- **Knockout ranks (fixed, F-A8):** the public standings page of a single-stage KNOCKOUT / KNOCKOUT_TEAM, the public `standings.json` and the kiosk standings snapshot (single stage, and a KNOCKOUT / KNOCKOUT_TEAM / PLACEMENT_BRACKET stage of a pipeline) keep the score table's rows and take the bracket's ranks, the arbiter standings' (`src/lib/standings/bracket-ranks.ts`); pinned by `e2e/tests/api/altbach-day/07-derived-knockout.spec.ts` ("A3/A4 (fixed, F-A8)") and the F-A8 tests of 06 / 07. **Fixed (F-B6):** the reports page's standings, two-column standings and crosstable and their Excel twins (A3), the public crosstable, the prize list (the bracket awards; a team knockout its teams) and the category filter (a shared bracket rank stays shared); pinned by `excel-html-parity.test.tsx` ("knockout (F-B6)"), `prize-list.test.ts`, `filter-edges.test.ts` and `e2e/tests/api/altbach-day/07-derived-knockout.spec.ts` ("F-B6"). Every standings surface of a knockout now ranks by its bracket.
- **Grouped stages (done, A12):** every row above that scopes a pipeline's stage now prints a grouped round-robin stage as one table per group (reports, public crosstable, kiosk and `standings.json`; the prize list awards nothing from a grouped current stage). A selected category filters each group table (re-ranked within the group; a group without a member of the category is left out) on the public standings page, the kiosk snapshot / `standings.json` and the arbiter's standings page (review finding 5).
- **Next step:** pick one loader per question (WAM groups, stage scope, category ranks) and converge the surfaces.

### A5. A settled dispute can be resolved again

- **What:** the dispute PATCH has no terminal-state guard; a RESOLVED dispute can be re-resolved and rewrite the game result.
- **Where:** `src/app/api/tournaments/[id]/disputes/[disputeId]/route.ts:74` (comment), pinned by `__tests__/state-machine.test.ts:147` ("MARKED PIN").
- **Impact:** a late second resolution silently overrides the first.
- **Why left:** intended or not is undecided.
- **Next step:** decide; if not intended, answer 409 for a RESOLVED dispute and flip the pin.

### A6. Armenian header falls back to the hamburger at 1280 px

- **What:** `INLINE_NAV_LOCALE_MIN_WIDTH.hy` = manager 1210, admin 1280 (`src/components/nav/inline-nav.ts:73`). At a 1280 px viewport the admin row is a hamburger on every platform; the manager row is inline only with overlay scrollbars and a hamburger with a classic 16 px scrollbar.
- **Impact:** Armenian managers/admins on laptops get the hamburger.
- **Why left:** the Armenian labels for "Events" / "Rating lists" make the row wider than 1200 px; shortening them is a translation decision.
- **Next step:** shorter hy labels (native speaker), or move one link to "More" for hy.

### A7. Result-entry and round-deletion behaviours pinned in Issue 4

| Behaviour | Where | Decide |
|---|---|---|
| The same board/pairing sent twice in one body is written twice and counted as two overrides | `src/lib/results/validate.ts:221` | dedupe or 400 |
| Lineup edits: no audit, no backup, no status sync, cannot flip colours | `rounds/[roundNumber]/route.ts:252` (`editLineup` ~397) | audit and back up like results? |
| Delete round: a PENDING placeholder above the latest played round cannot be deleted in latest-only types; manual RR/RR_TEAM can delete a middle round; WAM ignores `rrMode` (deletes the whole schedule); only SWISS/KNOCKOUT/KNOCKOUT_TEAM revoke FIDE mode; the FIDE results count reads individual pairings only, so team types never hit the lock | `src/lib/rounds/delete-round.ts:46-75`, `countRecordedResults` | per-type policy |
| Result-submission OVERRIDE without `result` writes the claimed result but audits RESULT_OVERRIDDEN; no REJECT action; PENDING, CONFIRMED and DISPUTED can all be approved | `result-submissions/[submissionId]/route.ts:109`, `src/lib/validations/result-submission.ts:20` | state machine |
| A dispute's highlight revoke is keyed by player only, across all tournaments | `src/lib/results/apply.ts:186-190` (`revokeOpenHighlights`) | scope to the tournament |
| Stage close: in the arbiter-must-decide trio an invalid `confirmedQualifierIds` answers the 409, not a 400 | `src/lib/stages/close-plan.ts:121-123` | 400 first? |

- **Why left:** behaviour-preserving refactoring (plan Issue 4 items 3–8).
- **Next step:** one decision per row; each has a characterization test to flip.

### A8. Small report behaviours

| Behaviour | Where | Note |
|---|---|---|
| `?round=abc` builds "Standings RNaN" (Excel and page alike) | `export/excel/route.ts:135`, `reports/page.tsx` | 400 or default round |
| Excel `standings-2col` equals `standings` | `src/lib/export/excel-reports.ts:541` | layout only; by design? |
| Team tournaments: player cards, norm list, IT1/IT3 read `round.pairings` only, so board games are ignored | `src/lib/reports/report-data.ts:51,133,144` | IT3 is offered for team types (A2) |
| Player-card performance divides a score including forfeit/bye points by rated games and averages unrated opponents at 0; norm check uses that score | `src/lib/reports/report-data.ts:181-201` | FIDE rules |
| Norm list, IT1, IT3 query players without `orderBy` (tie order is the DB's) | `reports/_views/norm-list-view.tsx:21`, `it1-view.tsx:30`, `it3-view.tsx:33` | add `orderBy: startingRank` |
| `starting-rank-report` / `alphabetical-report` call `toLocaleDateString()` without a locale | `src/components/reports/starting-rank-report.tsx:64`, `alphabetical-report.tsx:64` | pass the UI locale |
| Kiosk pairings: unknown `selectedRound` falls back silently; `teamPairing.findMany` has no `orderBy` | `src/lib/kiosk/snapshots.ts:866-878` | |
| `slugify` turns "ß" into a hyphen | `src/lib/slug.ts:8`, `src/lib/export/excel.ts:106` | map ß → ss |

### A9. Modules kept although nothing in the app uses them

- **What:** the round-2 entropy work (`docs/plans/entropy-refactoring-round-2.md`, Issue 1, "Dead code") deleted five unused modules but kept these, because open plans describe them as unfinished features:

  | Module | Used by | Plan |
  |---|---|---|
  | ~~`src/lib/wam/knockout.ts`, `src/lib/wam/phase-machine.ts`~~ **Done** (owner's decision 2026-12-13, branch `feat/wam-knockout-on-stages`): deleted with their tests; the WAM knockout phase is delivered on stages — a WAM whose groups are played converts to KNOCKOUT (or gets a KNOCKOUT / PLACEMENT_BRACKET stage authored after its WAM stage 0): an appended knockout stage seeded per group (`TOP_K_PER_GROUP`, `CROSS_GROUP_SNAKE`: A1–B2 / B1–A2), winner bracket only. Follow-ups: A27–A31. A conversion whose later group rounds are not played yet deletes them once the arbiter accepts the CONVERT_AFTER_ROUNDS block (by design; the dialog and the WAM help say so) | – | `docs/plans/wam-knockout-phase.md` (superseded) |
  | ~~`src/lib/badges/catalog.ts`, `src/lib/badges/detect.ts`~~ | **Done (2026-12-13, review fixes 2026-12-14):** wired — the writer `src/lib/badges/award.ts` runs when a tournament reaches COMPLETED (`src/lib/tournament-completed-hooks.ts`; not after an import) and on a profile claim; claimed profiles with a real-identity key only (`src/lib/badges/eligibility.ts`); six types shipped, shown on the player page (`src/components/profile/badges-wall.tsx`); backfill `scripts/backfill-badges.ts` (see `docs/plans/entropy-refactoring-round-2.md`, "Follow-up builds (2026-12-13)"; open: A23, D18) | `docs/plans/player-journey-bundle.md` D2 |
  | ~~`src/lib/notify/tournament-completed.ts`~~ | **Done (2026-12-13, review fixes 2026-12-14):** sent by the daily reminder cron (`runTournamentCompletedMails`: published tournaments with `completedAt` 2 hours to 7 days ago) and by `POST /api/tournaments/[id]/notify-completed` ("Send reports now"), once per normalized email (`ReminderSent`, kind `TOURNAMENT_COMPLETED`, claim then send) (open: A24, A25) | `docs/plans/player-journey-bundle.md` C1 |
  | ~~`src/lib/dwz/official/index.ts`~~ **Wired, not official** (owner's decision 2026-12-13, `feat/official-dwz-report-and-app-settings`): the SUPER_ADMIN-only report "DWZ engine test (experimental)" (`official-dwz`) runs the unverified engine read-only through `evaluate-tournament.ts` / `load.ts` (all seven types; nothing persisted) beside the DWZ preview; calling it official needs A19 | the reports page | `docs/plans/portal64-legacy-dwz-migration.md` |
  | ~~`src/lib/app-settings.ts`~~ **Done** (same branch): the runtime setting `notify.adminEnabled` overrides `ADMIN_NOTIFICATION_ENABLED` (`isAdminNotifyEnabled()` in the three admin-notification senders), `GET/PUT /api/admin/settings` (SUPER_ADMIN, audited), the "Runtime settings" card on Admin → System and the alerts-off banner on every admin page | notify senders, admin pages | – |
  | ~~`src/lib/export/swt-from-import.ts`~~ | **Done (2026-12-13):** moved to `src/lib/export/__tests__/helpers/swt-from-import.ts` (a test helper, import input → exporter input) | – |

- **Impact:** code that looks live but is not wired; it has to be kept compiling and its tests green through every refactor.
- **Why left:** deleting a planned feature's groundwork is the owner's call.
- **Next step:** per row, wire it up (ship the feature) or delete it together with its tests and the plan's reference.

### A10. ~~Redirect target of a non-manager on a "new" page~~ Fixed (decision 2026-12-13)

- **Fixed (decision 2026-12-13, `9ccd232e`):** both pages send a non-manager to `/tournaments`, the target of the dashboard's other role refusals; `/events/new` also returns a signed-out visitor to the form (`/login?next=/events/new`). Pinned by `src/app/(dashboard)/events/new/__tests__/new-event-role-gate.test.ts`.
- **What (was):** a signed-in user who may not manage tournaments is sent to `/` from `/events/new` (`src/app/(dashboard)/events/new/page.tsx:19`) but to `/tournaments` from `/tournaments/new` (`src/app/(dashboard)/tournaments/new/page.tsx:25`).
- **Impact:** cosmetic; two sibling pages answer the same refusal differently.
- **Next step:** pick one target for both.

### A11. Route behaviours pinned in entropy round 2, Issue 3

Found in the review of `refactor/route-rules-to-lib` (`docs/plans/entropy-refactoring-round-2.md`, "Issue 3 outcome"); each is pinned by the route characterization (`src/app/api/tournaments/[id]/__tests__/route-characterization/`).

| Behaviour | Where | Scenario | Decide |
|---|---|---|---|
| ~~The full regenerate sends no pairing notification and writes no `mode` in its ROUND_REGENERATED meta; the keep-paired regenerate does both (`fireRoundPublished`, `meta.mode: "swiss-keep-paired"`)~~ **Fixed (decision 2026-12-13, `43f3a6e1`):** the full regenerate calls `fireRoundPublished` and writes `mode: "swiss-full"` (`"round-robin-manual-full"` for a manual round robin; `fullRegenerateMode`, `src/lib/pairing/regenerate-gate.ts`) | `src/app/api/tournaments/[id]/rounds/[roundNumber]/regenerate/route.ts` (the full branch's `logAudit`), `src/lib/pairing/keep-paired-regenerate.ts` | the arbiter regenerates a whole Swiss round: players subscribed to pairing e-mails are not told their new opponent; the audit cannot tell the full regenerate from older entries | notify and add `mode: "swiss-full"`? |
| ~~PENDING placeholder rounds count for the FIDE / KO bracket / Chess960 settings locks (`readRoundFacts` counts every round)~~ **Fixed (decision 2026-12-13, `01eda54e`):** the settings locks, "rounds below existing" and the in-transaction re-check count only rounds that are not PENDING (`src/lib/tournament-settings/round-facts.ts`); the edit page computes the same facts for the form; the re-check keys on count + latest round number (D17). Review F6 (`27367ba1`): lowering `rounds` below a PENDING round that holds bye requests / exclusions is the explained 409 `ROUNDS_BELOW_PENDING_ROUND` (pre-check and re-check under the round locks); empty placeholders above the new count are deleted in the same transaction (`src/lib/tournament-settings/pending-rounds-above.ts`) | `src/app/api/tournaments/[id]/_actions/update-settings.ts` (`readRoundFacts`), `src/lib/tournament-settings/settings-locks.ts` | a player's bye request for round 1 creates a PENDING round 1 before anything is paired; from then on the bracket shape, the Chess960 mode and FIDE mode can no longer be changed | count only non-PENDING rounds, like the player move and the conversions? |
| ~~A round that is not editable answers 400 `editPairingsOnlyWhenPaired` in the individual pairing editor but the explained 409 `ROUND_NOT_PAIRED` block in the team editor~~ **Fixed (decision 2026-12-13, `ec9b35aa`):** both editors answer the explained 409 `ROUND_NOT_PAIRED` (`roundNotPairedBlock`, `src/lib/pairing/locked-games.ts`). Review F2 (`8ff0ca18`): its "enter results" way out leaves edit mode and reloads the round; none for a PENDING round | `rounds/[roundNumber]/pairings/route.ts` (the `isEditableStatus` check), `rounds/[roundNumber]/team-pairings/route.ts` (`roundNotPairedBlock`) | saving the editor after another tab completed the round | one answer for both editors |
| ~~Reopening the final of a finished knockout leaves the tournament COMPLETED: `syncTournamentStatus` returns early for knockout types~~ **Fixed (decision 2026-12-13, `37760e1f`):** reopening a round of a decided bracket (KNOCKOUT, KNOCKOUT_TEAM, a bracket stage that ends a pipeline) sets the stage ACTIVE and the tournament IN_PROGRESS (`reopenDecidedBracket`, `src/lib/tournament-status.ts`); completion stays the generation's (it finds the bracket decided). Review F9 (`9a5d15cd`): the stage, the status and the audit entry are written in one transaction, Tournament row first | `src/app/api/tournaments/[id]/rounds/[roundNumber]/_actions/reopen.ts`, `src/lib/tournament-status.ts` (`syncTournamentStatus`) | the arbiter reopens the KNOCKOUT / KNOCKOUT_TEAM final to correct the result; the tournament still shows as finished until a status is set by hand | reopen to IN_PROGRESS for knockout too? |
| ~~`setStatus` can mark a SETUP tournament without rounds COMPLETED~~ **Fixed (decision 2026-12-13, `0acd04d5`):** COMPLETED needs a round that is not PENDING (400 `tournamentApi.completeNeedsPlayedRound`, `checkManualStatusChange`); the overview's status control disables "mark finished" with the reason. Review F10 (`de327210`): "played" means a round with an entered result or a COMPLETED round (`playedRoundWhere`); the 400 carries `code` | `src/lib/tournament-settings/set-status.ts` (`MANUAL_TOURNAMENT_STATUSES`), `tournaments/[id]/_actions/set-status.ts` | PUT `{ action: "setStatus", status: "COMPLETED" }` on a tournament that never started: it is listed as finished with no games | require a started tournament for COMPLETED? |
| ~~A row reactivated on a move back never gets the WAM group the move asked for (the re-pointed and copied rows do)~~ **Fixed (decision 2026-12-13, `27866db2`):** the reactivated row joins the group the move names, in both modes — unless the target's schedule paired that row (a paired WAM player keeps their group, WAM_GROUP_SCHEDULE_BOUND). Review F8 (`800acfb5`): then the answer's `moves[].groupKept` and the PLAYER_MOVED audit say so (`byesOnly` for a row paired only by late-entry byes), and the move dialog shows a notice | `src/lib/player-move/apply.ts` (`buildReactivatedData` without `groupData`) | a player moved A → B → back to a WAM A with a target group: their old withdrawn row is reactivated with its old (or no) group | apply `groupData` to the reactivated row? |
| ~~The FIDE-mode checkbox of the settings form is looser than the server: it checks `canToggleFideMode` (current mode, any round) only, the server `checkFideModeTransition` (permanent revoke, recorded results, pairing settings)~~ **Fixed (decision 2026-12-13, `b1bcb348`):** the checkbox evaluates `checkFideModeTransition` on the form's values (`fideModeCheckboxLock`) and shows the reason; while FIDE mode is being switched on, club protection, STANDARD acceleration and Burstein are disabled with a reason (once saved ACTIVE they stay offered: the save's FIDE_MODE_LOCKED offers the break-glass). Review F12 (`f5b02c28`): a reason caused by a hidden algorithm select names the engine switch | `src/components/tournament/form/other-pairing-controls-section.tsx`, `src/lib/tournament-settings/fide-mode-rules.ts` | the form lets the arbiter tick FIDE mode, the save then answers 400 / 409 | the form could call `checkFideModeTransition` (type-only import) |
| ~~`autoAssignGroups` stays allowed for a Scheveningen round robin after its schedule was paired (refused for every other type since `573dbee4`)~~ **Fixed (decision 2026-12-13, `4f0cc09b`):** refused once a round that is not PENDING exists (explained 409 `SCHEVENINGEN_GROUPS_SCHEDULE_BOUND`); the players page disables the button with the reason. Review F5 (`509922b4`): the check runs under the Tournament row, where round generation meets it (remaining race: D19); review (i) (`8bd4617a`): the button is offered only for a Scheveningen round robin | `src/lib/tournament-settings/scheveningen-groups.ts` (`canAutoAssignGroups`), `tournaments/[id]/_actions/auto-assign-groups.ts` | the arbiter presses "auto-assign groups" after round 1: the A / B labels change, the paired games do not (round-robin standings do not read the groups; the per-player group chip changes them the same way) | refuse after the first paired round? |
| ~~The event POST silently replaces a user-given `publicSlug` that is taken by a generated one (the event PUT and every tournament write answer 409)~~ **Fixed (decision 2026-12-13, `0d874a0b`):** 409 `slugAlreadyInUse`, `details.field: "publicSlug"`, like the PUT; a missing slug is still generated; the event form shows the message at the slug field (review F11, `dec4682a`: there only, no second toast) | `src/app/api/events/route.ts` (the `existing` probe → `generateSlug`) | an admin creates an event with slug `stadtmeisterschaft`, which another event holds: the event is created under another URL without notice | 409 like the PUT? |

- **Why left:** behaviour-preserving refactoring; each is a product decision.
- **Next step:** one decision per row; flip the characterization case with it. **Decided and done (2026-12-13):** all nine rows (docs/plans/entropy-refactoring-round-2.md, "Follow-up decisions (2026-12-13)").

### A12. Grouped stages shown as one table (extends A4)

- **Done** (owner's decision 2026-12-13: add the grouped view shape; branch `feat/grouped-stage-views`): the kiosk standings and crosstable, the public crosstable page, the dashboard reports, the prize list and the arbiter's standings page (review finding 1) show a grouped round-robin stage as one table per `StageGroup`, `StageGroup.index` order, the groups `loadStageStandings` ranks (the engine, `GET /standings`, the stage workbook and the public standings page already did). The arbiter's standings page reads the reports' stage loader (`loadReportFirstStage`) and prints the group tables with its own table markup; a selected category keeps its rows per group, a group without one is omitted. Other dashboard surfaces checked: the pairings page ("scores before" are not a ranking), the tournament overview (a link only), the print row (links to the public pages), the stage transition dialog (the engine's per-group cut, group labels shown), the team board-performance tables (per-board statistics across the field, not a stage table). Kiosk standings snapshot: new `variant: "grouped"` (`kind` individual / team, `groups[]` of `{ groupId, index, label, rows, tiebreakColumns }`; ungrouped shapes unchanged), the view stacks the group tables as it does WAM groups. Kiosk crosstable snapshot: `variant: "grouped"` with one matrix per group. Public crosstable page (crosstable and progress view): one table per group under an `h3` naming it; its scope comes from `resolvePublicStageScope`, shared with the public standings page. Reports (standings, two-column standings, crosstable, progress; single and bulk): one table per group headed "<tournament> — <stage> — <group>", also for a pipeline in its group phase (all rounds still in stage 0); Excel was already per group (stage workbook). Prize list: a grouped current stage awards no prize — per-group preliminary rankings, the prizes follow the final ranking; a grouped LAST stage (a pipeline ending in grouped round robins, a grouped single stage) never awards place prizes automatically, also after completion — each group's ranking and a note that the organiser assigns the prizes (review finding 3; `src/lib/reports/CLAUDE.md`, "Prize list rule"). All callers now pass `groups: "perGroup"` with `onAllGroupsEmpty: "ungrouped"` (plan "Issue 5 outcome"; the TRF / SWT exports keep `ignore`: one file per stage). Only ROUND_ROBIN and RR_TEAM stages carry groups. A single-stage round robin can be grouped as well (`groupCount` on the implicit stage; proved end to end by `stages/[stageId]/__tests__/single-stage-groups.integration.test.ts`) and is shown per group on the same surfaces (review finding 2): the kiosk (`loadKioskStages`), the public pages (`resolveSingleStageGroups`), the reports and the arbiter's standings page (`loadReportFirstStage` / `loadReportScoreStages`, header without the implicit stage's name) and the Excel export (the stage's grouped sheet, no combined ranking).
- ~~**What:** a stage with `StageGroup`s is ranked per group by the stage engine, `loadStageStandings` (arbiter standings, standings API, stage workbook) and the public standings page, but as ONE table across its groups by the kiosk standings and crosstable snapshots (`src/lib/kiosk/stage-pipeline.ts`), the public crosstable (`public/tournaments/[slugOrId]/crosstable/page.tsx`), the reports (`src/lib/reports/stage-scopes.ts`) and the prize list's preliminary ranking (`src/lib/reports/prize-list.ts`); a grouped stage 0 is even unscoped on the kiosk and the public crosstable (the whole tournament in one table). Each passes `groups: "ignore"` to `resolveStageScope` (docs/plans/entropy-refactoring-round-2.md, "Issue 5 outcome").~~
- ~~**Impact:** high for grouped pipelines (GROUPS_TO_KO): the hall screen, the public crosstable and the printed reports rank players against a group they never played; "rank 1" is not the group winner.~~
- ~~**Why left:** behaviour-preserving refactoring; the fix is not an option flip — the kiosk snapshot, the crosstable and the report views have no grouped shape.~~
- ~~**Next step:** a grouped snapshot / view shape (one table per group, as `loadStageStandings` answers), then `groups: "perGroup"` on those callers; decide what the prize list awards across groups.~~
- **Also (A9) — done (final review, finding 2, 2026-12-14):** a WAM stage (groups = `Player.group` labels, no `StageGroup` rows) is grouped on the same surfaces as a grouped round-robin stage: the standings, two-column standings, crosstable and progress reports (single and bulk) print one table per WAM group (two or more labels; WAM group order; the tables of `calculateWamStandings`), for stage 0 of a WAM → knockout pipeline in its group phase and while the bracket is played, and for a plain WAM; Excel answers a plain WAM with groups with the stage workbook's grouped sheet (a pipeline already had it); the kiosk crosstable answers `variant: "grouped"` (the kiosk standings already answered the WAM groups; once the knockout is active the kiosk shows the bracket — it has no stage-0 tab); the prize list awards no overall place from a grouped WAM stage (`preliminaryGrouped` until the bracket is decided, `grouped` for a plain WAM). One group derivation: `groupWamPlayers` (`src/lib/wam/group-order.ts`) feeds the WAM group tables and `loadWamGroupScopes` (`src/lib/wam/group-scopes.ts`). Plain WAM: before this the reports, Excel and the prize list ranked it as one table across the groups while the dashboard, public and kiosk standings showed the groups — the same cross-group defect, so it follows the same rule (a WAM with one label or none prints one table as before). Left: the public crosstable page (A32).

### A13. ~~`GET /standings?stageId=` of a single-stage WAM answers one score table~~ Fixed (decision 2026-12-13)

- **Fixed (decision 2026-12-13, `c00b1bf0`; narrowed in review F3, `1702c175`):** `?stageId=` naming the lone stage of a tournament answers the classic path — the body of the request without it, plus the `stages` summary — only when that stage pairs the system of the tournament type and has no groups (`isClassicSingleStage`, `src/lib/stages/type-mismatch.ts`), whichever of the seven types (the WAM groups for WAM). A lone stage of another system (a converted tournament) or with groups answers the stage path as before; an unknown `stageId` is still a 404. Pinned by `standings-stage-route.test.ts`.
- **Also fixed** (`feat/wam-knockout-on-stages`, A9): `loadStageStandings` answers a WAM stage with its WAM groups (the `grouped` variant, one table per `Player.group` label, from `calculateWamStandings`), so the single-stage `?stageId=` request, the stage tabs and the stage workbook agree with the classic path; also stage 0 of a WAM → knockout pipeline.
- **What (was):** with `stageId` naming the implicit stage of a single-stage WAM, `api/tournaments/[id]/standings/route.ts` answers `loadStageStandings` (one score table) instead of the WAM groups that the same request without `stageId` answers (`loadClassicStandings`).
- **Impact:** low; an API client (MCP `get_standings` with a stage id) gets a table that ignores the WAM groups.
- **Why left:** found while characterizing the stage scope (entropy round 2, Issue 5); behaviour-preserving.
- **Next step:** route a single-stage `stageId` to the classic path, or answer the WAM groups from `loadStageStandings`.

### A14. Team standings give a withdrawn team its later byes

- ~~**What:** `src/lib/tiebreak/team-calculator.ts` has no withdrawal credit cut-offs (`src/lib/tiebreak/withdrawal.ts`, which the individual standings, progress table, WAM and TRF use): in RR_TEAM a team withdrawn after round 2 still scores its scheduled round-4 bye.~~
- **Fixed** (owner's decision 2026-12-13: team standings follow the individual cut-offs; `feat/team-withdrawal-cutoffs`, `02316e5d`, `2b1cefb4`). The rule in `withdrawal.ts` runs once over entrant rows, with a player and a team adapter; `withdrawal-cutoffs.ts` reads the rounds for both (`resolveTeamCreditCutoffs`). A withdrawn team (`Team.active === false`; no withdrawal round is recorded, so it is derived as for a player) keeps everything in rounds of a system paired one at a time (SWISS_TEAM, KNOCKOUT_TEAM and rounds stamped with them: a withdrawn team is never paired again); every round of the round-robin family (RR_TEAM, a team round-robin stage) is read as a schedule written in one go — a bye or a match it did not come to after its last appearance (a board played at the board, or one its player won by forfeit against a seated opponent; a board facing an empty seat or a 0-0 match without boards proves nothing) credits it neither match points nor board points. Not every round-robin round is part of such a schedule: in manual mode, the pre-filled round after a conversion and a round made by hand, every row counts (A18, `15d63011` / `29e4f7b5`). Applied by `buildTeamContext` (every team standings surface: dashboard, public, kiosk, Excel, prize list, stage engines, scores before a round; opponents' TEAM_BUCHHOLZ / TEAM_SONNEBORN_BERGER read the credited match points) and the team progress table. A reinstated team is active again and keeps everything. Pinned by `src/lib/tiebreak/__tests__/team-withdrawn-credit.test.ts`, `withdrawal.test.ts`, `src/lib/reports/__tests__/progress*.test.ts` and `e2e/tests/api/altbach-day/06-derived-teams.spec.ts` (RR_TEAM, Club 24). Review fixes: a generated forfeit win facing an empty seat is no appearance (`9396b784` / `4ad59b53`), nor is a 0-0 match without boards (`662713bd` / `8d80901b`); the withdrawn team's progress row is marked like a withdrawn player's (`f9edf9f9` / `66ec4e16`). Left open: A16, A17, the manual → standard case of A18, F9.

### A15. Pairing-view behaviours kept in entropy round 2, Issue 4

Found in the review of `refactor/pairing-views-shared-hooks` (`docs/plans/entropy-refactoring-round-2.md`, "Issue 4 outcome"); the views run on the shared hooks and keep each behaviour below as it was.

| Behaviour | Where | Scenario | Decide |
|---|---|---|---|
| ~~A knockout round under FIDE mode has no break-glass delete path: KnockoutView deletes with `fideBreakGlass: false`, so the FIDE-mode lock answer is a plain error toast (PairingsView opens the break-glass confirmation)~~ **Fixed (decision 2026-12-13, `ea219667`):** reachable — a FIDE-mode Swiss can carry a KNOCKOUT stage (the pipeline is authored before round 1; POST /stages checks no FIDE mode), pinned by `round-delete.characterization` (409 FIDE_MODE_LOCKED, the break-glass deletes and revokes); KnockoutView now opens the `FideModeBreakGlassDialog` (`deletion.fideBreakGlass: true`). Review F7 (`554fe447`, `fc51f9f2`): the KO_RESULT_LATER_ROUND way out goes through the same dialog; the knockout dialog says the deletion revokes FIDE mode; and the root cause is closed: `POST /stages` / `from-preset` with a non-Swiss stage under active FIDE mode answer the explained 409 `STAGE_FIDE_MODE` (accepted with the FIDE break-glass, which revokes FIDE mode) | `src/components/pairing/knockout-view.tsx` (`useRoundLifecycle`'s `deletion`), `src/lib/rounds/delete-round.ts` | reachable only if a FIDE-mode Swiss tournament carries a knockout stage (unverified): the arbiter cannot delete its bracket round with recorded results from the view | offer the break-glass dialog in the knockout view too? |
| ~~The knockout view has no Chess960 "redraw all" row in per-game mode (PairingsView and TeamPairingsView pass `redrawAll` to `Chess960Banner`)~~ **Fixed (decision 2026-12-13, `09a1a890`):** KnockoutView passes `redrawAll="tailwind"` | `knockout-view.tsx` (`<Chess960Banner>` without `redrawAll`) | a KNOCKOUT tournament in Chess960 GAME mode: positions are redrawn per game only | add the row, or keep per game only for brackets? |
| ~~`unratedLottery: !isRrTeam` also turns the round-1 lottery on for KNOCKOUT_TEAM's embedded team view, where the server never offers it (Swiss round 1 only): a dead branch~~ **Fixed (decision 2026-12-13, `c7d5c9aa`):** `unratedLottery` and the `drawUnratedLottery` way out are `SWISS_TEAM` only (RR_TEAM manual and KNOCKOUT_TEAM dropped). Review F4 (`ccf8e452`): keyed on the system in effect (the stage's system, else the type) | `src/components/pairing/team-pairings-view.tsx` (`useGenerationFlow`) | none today; a reader takes it for a knockout feature | `unratedLottery: isSystem(tournamentType, "SWISS_TEAM")` or the rrMode-manual case too |
| ~~The team view embedded in KNOCKOUT_TEAM renders its own generate button, whose success handler reads the answer as a team round (`TeamRoundData`); the knockout generation answers `{ message, tiebreakRoundCreated, … }` (unverified)~~ **Fixed (decision 2026-12-13, `46f43e34`):** verified real; the embedded team view renders no generate button (KnockoutView generates). Review F1 (`ccf8e452`): decided on the system in effect, so a KNOCKOUT_TEAM stage of a converted pipeline is covered too, with its `pairManually` / `previewAgain` / `deleteRound` ways out | `team-round-toolbar.tsx` (generate button, not hidden for `isKoTeam`), `team-pairings-view.tsx` (`onSuccess`) | the arbiter of a team knockout opens the list view and presses that button: a round summary with undefined fields may be appended to the tabs until the page refreshes | hide the button for `isKoTeam` (KnockoutView generates) |
| ~~The embedded team view keeps its own round selection: the bracket view's round tabs and its `enterResults` way out select the round in KnockoutView only (the fix round made the way out switch to the list view)~~ **Fixed (decision 2026-12-13, `46f43e34`):** KnockoutView hands its selected round to the embedded view (`steerRoundNumber`), so "enter results of round N" lands on round N | `knockout-view.tsx` (`teamResultEntry`), `src/app/(dashboard)/tournaments/[id]/pairings/page.tsx` | KNOCKOUT_TEAM: "enter results of round 1" opens the list on the round the embedded view shows (initially the latest) | steer the embedded view's selection from the bracket view |

- **Why left:** behaviour-preserving refactoring; each is a product decision.
- **Next step:** one decision per row; the view-behaviour tests (`src/components/pairing/__tests__/view-behaviour/`) pin the current behaviour. **Decided and done (2026-12-13):** all five rows.

### A16. Team Buchholz / Sonneborn-Berger treat a forfeited match as a real opponent

- **What:** `calculateTeamBuchholz` sums every opponent's match points and `calculateTeamSonnebornBerger` weighs every opponent by the match result, whether the match was played or forfeited (`src/lib/tiebreak/team-tiebreaks.ts`). The individual twins replace a forfeited game by the virtual opponent (`buchholz.ts`, `sonneborn-berger.ts`, FIDE C.13.15.4). Since A14 the effect is larger for the opponents of a withdrawn team: their forfeit win against it counts the withdrawn team's (now lower) match points as a real opponent's.
- **Where:** `src/lib/tiebreak/team-tiebreaks.ts`; related: RISK-003 (team Buchholz adds 0 for a bye, `src/lib/tiebreak/__tests__/team-buchholz-unplayed.test.ts`).
- **Impact:** medium for team events with forfeited matches; a visible tiebreak value and possibly the order change if decided.
- **Why left:** a tiebreak rule change, not part of A14.
- **Next step:** decide whether a team match lost / won by forfeit (no board played; or a match-level forfeit) counts as unplayed for the team tiebreaks, then align Buchholz (and RISK-003) and Sonneborn-Berger in one change.
- **Decided and done (2026-12-15):** FIDE C.07 (effective 1 March 2026) art. 15 / 16, the same rule as the individual tiebreaks (`src/lib/tiebreak/team-unplayed-rounds.ts`). In a Swiss team round a match one team did not come to (`teamMatchUnplayed`) is an unplayed round for both: a dummy with the team's own match points, at most the scheduled opponent's (16.4.1); a bye or a round not paired: at most draw MP × rounds (16.4.2). In a team round robin (pre-determined pairings, 15.2) a forfeited match counts as a match and a bye adds nothing. Team direct encounter leaves a forfeited Swiss match out (6.1.1) and reads only credited points (withdrawal cut-off). RISK-003 resolved in the same change. Pinned by `team-scoring.arbiter-cases.test.ts` ("a team match not come to (A16)"), `team-buchholz-unplayed.test.ts`, `team-sonneborn-berger-unplayed.test.ts`.

### A17. Board-level BYE rows of a withdrawn team's members

- **What:** a team bye is written with one BYE board per seated member (`teamByeMatch`, `round-generation/team-entrants.ts`). A14 stops crediting a withdrawn team's later bye in the team standings, but its members' BYE boards stay, and whatever reads boards per player (board statistics of team events) sees them by `Player.active`, not by the team's withdrawal (which reader counts a bye board was not checked one by one).
- **Where:** `src/lib/pairing/round-generation/team-entrants.ts` (`byeBoardSeats`), the player-level readers of `BoardPairing`.
- **Impact:** low; a withdrawn team's members can show bye points for rounds after the withdrawal in per-player tables.
- **Why left:** player-level scoring of team events is outside A14.
- **Next step:** decide whether a member's bye board follows its team's cut-off (then apply `teamMatchCredits` to the board-level readers) or stays as written.

### A18. Round-robin rounds paired one at a time are read as a schedule (withdrawal cut-off)

- ~~**What:** `isScheduledRound` (`src/lib/tiebreak/withdrawal.ts`) treats every round of the round-robin family as part of a schedule written in one go. `rrMode: "manual"` (an empty round at a time) and the pre-filled round after a conversion to a round robin (`round-generation/rr-team.ts:66-83`, `round-robin.ts:~102`, `not-yet-met-round.ts`) are paired one at a time, stamped RR_TEAM / ROUND_ROBIN; a withdrawn entrant is never seated there, so its rows predate the withdrawal and should all count. Scenario (manual RR_TEAM, W draws round 1, has the bye in round 2, withdraws before round 3): the bye is dropped. The individual ROUND_ROBIN manual mode has the same gap (same function).~~
- **Fixed, except one case** (owner's decision 2026-12-13: no schema change, no new settings lock, full credit when the data is ambiguous; `feat/team-withdrawal-cutoffs`, red `91d590b9` / `5d27d5c7`, green `15d63011` team / `29e4f7b5` individual). A round-robin round is part of a schedule written in one go only when (1) the round-robin mode in effect is not manual — `Tournament.rrMode`, also for a round-robin stage of a pipeline: a stage carries no mode of its own (`validations/stage.ts`) and round generation pairs it in the tournament's mode (`generation-state.ts`) — and (2) the round is not made by hand: some row of it (`Pairing` / `TeamPairing`) has `isManual = false`, the deletion policy's "made by hand" (`describeRoundsForDeletion`, `rounds/delete-round.ts`), read as one filtered `_count` with the round (`SCHEDULED_ROUND_INCLUDE`). Otherwise the round is read like a round paired one at a time: every row of a withdrawn entrant counts. The conversion to a round robin after rounds sets `rrMode: "manual"` (`tournament-conversion.ts`), so its pre-filled not-yet-met round is covered by (1). Same function for ROUND_ROBIN and RR_TEAM; WAM ignores `rrMode` (a field it hides), and only a WAM group round made by hand changes (read as paired one at a time). Surfaces: every standings surface, the progress tables (individual and team) and the TRF export (its round's `scheduled` flag) follow it; each loader reads `rrMode` from the tournament row it already selects (`rrMode` added to the selects of `calculateStandings`, `calculateTeamStandings`, `loadProgressTable`, `loadTeamProgressTable` and the TRF export route; no extra query). Consequences: a schedule generated in standard mode whose tournament was switched to manual later is read as paired one at a time — full credit, the pre-A14 behaviour (the safe side). Pinned by `team-withdrawn-credit.test.ts`, `withdrawn-credit-standings.test.ts`, `withdrawal.test.ts`, `progress-data.test.ts`, `trf-stage-route.test.ts`.
- **Left open:** a tournament switched from manual to standard after rounds were paired in manual mode and kept as pre-filled (rows `isManual: false`): those rounds are read as a schedule and a withdrawn entrant's bye in them after its last appearance is cut, although they were paired one at a time. The data cannot tell them apart from a generated schedule.
  - **Impact:** low; needs a manual round robin, a switch to standard mid-event and a withdrawal with a bye after the last appearance.
  - **Next step:** choose one: (a) lock `rrMode` once a round-robin round exists (a settings lock, no migration; tournaments that already switched stay ambiguous); (b) stamp the generation mode on the round (`Round` column, migration; backfill: standard for rounds created with the whole schedule, else unknown → full credit).

---

### A19. The DWZ engine port is unverified; what an official evaluation needs

- **What:** `src/lib/dwz/official/` is a port of the legacy Portal64 Go engine (`portal64godwz`, `internal/utils/rating.go`), checked only against that Go code (`go-parity.test.ts`). Nothing establishes that the Go engine is the DSB's evaluation: its parity fixtures cover Botwinnik only for an unrated newcomer and Aljechin only for one rated player, and for rated players the results are far from a DWZ change — Botwinnik iterates them to a performance rating (six 1800s, 5/5 → 3099, the others on 2/5 → 1730; 3.5/5 → 1947 where the preview gives 1827; a 1700 losing once to an 1800 → 559; a 1900 winning once → 3041), Aljechin damps the change (3/5 against 1800s → +3, preview +13). The J coefficient is computed but never used. The probability table is a generated logistic approximation, not the DSB's. These numbers are pinned as characterization in `src/lib/dwz/official/__tests__/evaluate-tournament.test.ts` ("characterization: the engine on rated players (unverified)"). The report built on it is therefore "DWZ engine test (experimental)", SUPER_ADMIN only (`viewerIsSuperAdmin`, database role), with a banner saying the port is unverified and a column with the DWZ preview's result.
- **Impact:** no official DWZ evaluation in the app; arbiters see the DWZ preview only.
- **Why left:** the reference to verify against is missing.
- **Next step:** get the DSB's reference implementation or its rules for rated players (Wertungsordnung) and a regression corpus (the Portal64 dump's `evaluation` rows, `docs/plans/portal64-legacy-dwz-migration.md`, "Deferred" 1 and 2) and the real probability table; fix the engine until the corpus passes; only then rename the report to an official evaluation, open it to arbiters (`case "official-dwz"` in `src/lib/reports/availability.ts`, the view's refusal, the toolbar's flag) and decide whether to persist results.

### A20. DWZ preview and DWZ engine test count different games

> **Fixed (2026-12):** knockout tiebreak games at a faster time control are not DWZ-rated; the player-page preview loader (`src/lib/dwz/loader.ts`) and the DWZ / Elo preview column of the standings (`src/lib/tiebreak/calculator.ts`, step 9: rounds with a `koTiebreakStage` left out) now leave them out like the export. They still count in the score and the tiebreaks. See `docs/plans/arbiter-case-decisions.md`.

- **What:** the DWZ preview loader (`src/lib/dwz/loader.ts`, player pages) counts the games of knockout tiebreak sub-rounds (it reads every COMPLETED round); the DWZ XML export and the DWZ engine test (`src/lib/dwz/rated-games.ts`, `koTiebreakStage: null`) leave them out. The engine test's preview column is computed on the engine test's games, so for a knockout with tiebreak games it can differ from the player page's preview. Both take the age at the tournament's first day, else today (`src/lib/dwz/age.ts`).
- **Impact:** for KNOCKOUT / KNOCKOUT_TEAM tournaments (and knockout stages) with tiebreak games, the player page's DWZ preview rates games the DSB export does not report.
- **Why left:** a preview behaviour change, out of scope of the review fixes.
- **Next step:** decide whether tiebreak (rapid / blitz) games are DWZ-rated; then align the preview loader with the export (or the export with the preview).

### A21. Groups of unequal size share one round schedule

- **What:** the groups of a grouped round robin are paired in the same rounds, so the smaller group of an odd split (e.g. 5 and 4 entrants) has a bye round or a round with fewer games while the larger one plays. Tiebreaks that count rounds (anything relative to the number of rounds played, a bye's or a forfeit's value per round) and the withdrawal cut-offs (`src/lib/tiebreak/withdrawal-cutoffs.ts`: "after their last appearance in a schedule written in one go") are computed over the shared round numbers, not per group.
- **Impact:** possibly skewed tiebreaks / withdrawal credits in the smaller group; the same in every surface, because they all rank through the shared group scopes (`loadStageStandings`, the kiosk, the public pages, the reports, the prize list).
- **Why left:** found in the review of `feat/grouped-stage-views` (A12); not verified with a fixture, not a display question.
- **Next step:** a characterization fixture with groups of 5 and 4 (one withdrawal in the smaller group) through `loadStageStandings`; decide whether round-relative tiebreaks and cut-offs are per group.

### A22. Finished-tournament rankings of a pipeline ending in a grouped stage

- **What:** the prize list no longer hands out overall places from a grouped last stage (A12, review finding 3), but `loadFinalRanking` still interleaves its groups by in-group rank. Every other consumer of "the final rank" of a tournament — the kiosk / public Endstand (`src/lib/kiosk/final-ranking.ts`, the public "Endstand" tab), the stage workbook's combined sheet (`src/lib/export/stage-workbook.ts`), and on the branches that add them the badges, event leaderboards and completion mails (`feat/completion-mail-and-badges`) — may treat "rank 1" of that interleaving as the tournament winner although several entrants share it (one per group).
- **Impact:** a pipeline ending in grouped round robins (SWISS → grouped ROUND_ROBIN) or a single-stage round robin played in groups: the Endstand / badges could name one winner where every group has one.
- **Why left:** out of the A12 scope (display surfaces); not checked.
- **Next step:** check each consumer against a grouped last stage; decide whether the final ranking of such a tournament is per group (as the prize list now shows it) or has ties across groups.

### A23. Badges and mails for people known only by an email address

- **What:** a profile key derived from an email (`email-<hash>`) is not a person: siblings or a family often share one address. Badges are therefore written, shown and backfilled only for claimed profiles keyed by a FIDE id, a DSB PKZ or a national id (`src/lib/badges/eligibility.ts`: the writer `award.ts`, the wall, the report, the share image, `backfill.ts`). The completion mail and the reminders group players by normalized email and send one mail listing every player of that address.
- **Impact:** low; a player without a FIDE / DSB / national id earns no badges; a shared address gets one mail for all its players.
- **Why left:** a per-person identity (separate from the address) is a data-model decision.
- **Next step:** decide whether a claimed account may confirm "this email-keyed player is me" (a per-person claim) before badges go to `email-` keys.

### A24. A tournament finished through portal result submissions does not reach COMPLETED

- **What:** the portal result routes (`api/public/tournaments/[slugOrId]/results/route.ts`, `results/confirm/route.ts`) set the last round COMPLETED under the round lock but do not call `syncTournamentStatus`, so the tournament stays IN_PROGRESS until an arbiter action syncs it.
- **Impact:** medium where results are entered by the players (DIRECT_SUBMIT / BOTH_CONFIRM): no `completedAt`, so the cron sends no completion mail and the badge hook does not fire until the arbiter touches the tournament.
- **Why left:** found in the review of `feat/completion-mail-and-badges`; the status sync inside those routes changes their lock order (Tournament row last).
- **Next step:** call `syncTournamentStatus` on `db` after the portal transaction commits (as the arbiter result PATCH does), with a real-DB case.

### A25. OPERATIONS collaborators can send the completion mail

- **What:** `POST /api/tournaments/[id]/notify-completed` is guarded by `requireTournamentAccess` only, without `requireConfigPermission`; a collaborator with the OPERATIONS permission can mail every player.
- **Impact:** low; the mail is sent once per address (`ReminderSent`), so a second press sends nothing new.
- **Why left:** which permission a player-facing mail needs is the owner's call.
- **Next step:** decide OPERATIONS vs CONFIG; if CONFIG, add `pass(await requireConfigPermission(permission))` and hide the button for OPERATIONS.

### A26. A result submission of a finished tournament can still be disputed

- **What:** `api/public/tournaments/[slugOrId]/results/dispute/route.ts` checks the submission's own status (PENDING) only, not the round's or the tournament's; the other portal mutations of a COMPLETED tournament answer 409 since the review of `feat/completion-mail-and-badges`.
- **Impact:** low; needs a submission still PENDING after its round was completed.
- **Why left:** disputes keep their own post-completion window by design (`disputes` POST); whether a PENDING submission's dispute belongs to it is a product decision.
- **Next step:** decide; either refuse with the `tournamentFinished*` 409 or document it as part of the dispute window.

### A27. The unused legacy WAM knockout columns

- **What:** after the WAM knockout moved onto stages (A9), the schema still carries the legacy phase's fields: `Tournament.wamKoEnabled`, `wamKoQualifyCount`, `wamKoSeedingMethod`, `wamKoBracketMode`, `wamKoGamesPerMatch` (and the enums `WamKoSeedingMethod`, `WamKoBracketMode`), `Player.koBracket`, and `Round.wamPhase` values other than `GROUP`. Nothing writes them (a create body's `wamKoEnabled: true` is dropped); readers tolerate a non-GROUP `wamPhase` (`isWamGroupRound`, `isBracketRound`, `isScheduledRound`, the conversion's CONVERT_WAM_KNOCKOUT_STARTED).
- **Impact:** low; dead columns in every backup, test copy and the Prisma client.
- **Why left:** the owner's decision of 2026-12-13: no schema change and no migration for the WAM knockout.
- **Next step:** a migration dropping the columns and enums (state the impact: data lost = none written; lock = `ALTER TABLE … DROP COLUMN` on Tournament / Player / Round, brief ACCESS EXCLUSIVE; rollback = re-add nullable columns), the backup format (`src/lib/backup-fields.ts`, `src/lib/validations/backup.ts`: accept and ignore the fields in old backups), `src/lib/test-copy/copy-fields.ts`, and the `wamPhase` readers (keep `GROUP` or drop the column with them).

### A28. No consolation bracket after a WAM

- **What:** the 2026-04 plan (`docs/plans/wam-knockout-phase.md`) gave the players a WAM's cut leaves behind a consolation knockout of their own. The stage pipeline is linear (one stage after another), so the appended knockout stage is the winner bracket only; the others are ranked by their group rank in the final ranking (`src/lib/stages/final-ranking.ts`).
- **Impact:** low; an organiser who wants games for everyone after the groups plays the consolation bracket as a separate tournament of the event.
- **Why left:** the owner's default of 2026-12-13 (winner bracket only).
- **Next step:** parallel stages (two stages fed by one transition: qualifiers and non-qualifiers), a pipeline model change.

### A29. An appended knockout stage's own bracket settings are not read

- **What:** the knockout stage a conversion appends (Swiss / round robin / WAM → KNOCKOUT after rounds were played, `src/lib/tournament-conversion-apply.ts`) is written with `Stage.config.bracketFormat: "SINGLE_ELIMINATION"` and a `Stage.rounds`, but nothing reads them: the knockout generators take the bracket shape from `Tournament.koBracketFormat` / `koGrandFinalMode` / `koGamesPerMatch` (the settings form shows that section for an appended knockout stage and locks it once a bracket round exists, review finding 5 of the WAM knockout on stages).
- **Impact:** low; a reader of the stage row (stage tab, MCP `list_stages`, a backup) sees "single elimination" for a double-elimination bracket.
- **Why left:** found in the review of `feat/wam-knockout-on-stages`; changing which source decides is a design decision across every pipeline with a knockout stage.
- **Next step:** one source of truth — either the generators read the stage's config (and the settings form edits it), or the conversion stops writing the stage fields and the stage views read the tournament's.

### A30. Cross-group seeding over an odd number of groups

- **What:** `CROSS_GROUP_SNAKE` (`src/lib/stages/seeding.ts`) orders the qualifiers A1, B1, C1, …, A2, B2, …; the bracket pairs seed i with seed n+1−i. With an even number of groups no two players of one group meet in round 1; with an odd number they can: 3 groups × 2 → C1–C2, 3 × 4 → A3–A4, 5 × 3 → A2–A3, 5 × 4 → D3–D4; with byes also in round 2 (3 × 3 → C1 v C2, 5 × 4 → A2 v A3). Characterized in `src/lib/stages/__tests__/cross-group-snake-odd-groups.test.ts`; the convert dialog shows a notice for an odd number of groups and the help says so.
- **Impact:** medium for a WAM (or grouped round robin) of 3 or 5 groups: a group rematch in the first knockout round.
- **Why left:** the review's decision: `seeding.ts` is not changed in `feat/wam-knockout-on-stages`.
- **Next step:** a seeding that keeps group mates apart in the first round for any group count (e.g. place seeds by bracket half and swap within a tier when two group mates meet), with the characterization flipped.

### A31. The final ranking compares equal group ranks across unequal groups by raw score

- **What:** the final ranking places the non-qualifiers of a grouped stage by group rank, then — among the same group rank — by score (`src/lib/stages/final-ranking.ts`). Across groups of different sizes (a WAM of 4, 4 and 3 players) the raw score is not comparable: a third place in a group of four played one game more than a third place in a group of three.
- **Impact:** low to medium; the order among equal group places across groups can be unfair (ties are shared when the scores are equal).
- **Why left:** found in the review of `feat/wam-knockout-on-stages`; which measure is fair (percentage, points per game, shared place) is the owner's call.
- **Next step:** decide the measure (e.g. score per game played, or always a shared place for an equal group rank) and apply it to every grouped stage.

### A32. The public crosstable page of a WAM is one matrix across its groups

- **What:** the public crosstable page (`src/app/public/tournaments/[slugOrId]/crosstable/page.tsx`, crosstable and progress view) prints a grouped round-robin stage one table per group (`resolvePublicStageScope`, `resolveSingleStageGroups`: round robins only), but a WAM — plain, or stage 0 of a WAM → knockout pipeline — as one matrix across its `Player.group` labels. The reports, Excel, the kiosk crosstable and the prize list group it since the final review (finding 2, `loadWamGroupScopes`).
- **Impact:** medium for WAM events with a public crosstable link: rows of players who never met, "rank 1" not a group winner.
- **Why left:** outside the surfaces of finding 2 (reports, Excel, kiosk, prize list); found while tracing it.
- **Next step:** give `resolveSingleStageGroups` / `resolvePublicStageScope` a WAM branch from `loadWamGroupScopes` and rank each matrix with `loadGroupStandings`, as the kiosk crosstable does.

### A33. The completion mail is sent once per tournament lifetime

- **What:** the tournament-completed mail claims a `ReminderSent` row (kind `TOURNAMENT_COMPLETED`, unique per tournament and email) and never releases it after a successful send (`src/lib/notify/tournament-completed.ts`). The row survives every way of leaving COMPLETED: a knockout stage appended after a finished Swiss (conversion after rounds), a reopened decided bracket, a reset and replay. When the tournament finishes again (a new `completedAt`), the cron finds every address claimed: nobody is mailed about the real end. While reopened, the mailed portal link shows no report (the report answers only for a COMPLETED tournament).
- **Impact:** medium for converted or reopened events: the players' mail points to the first, provisional end; the final results are never announced.
- **Why left:** final review of entropy round 2 (finding 5), recorded only. Mailing again needs the claim keyed on the completion (e.g. `completedAt` in the key, or a completion counter), which is a schema change.
- **Next step:** owner decision — mail again on a later completion (then: key the claim on the completion, with a migration) or keep one mail per tournament (then: say so in the help and in the "Send reports now" dialog).

## B. Translations (needs native speakers)

Severity: **high** for every locale except `de` and `en`. The 29 other bundles and the help content were machine-translated; rules catch only junk, never wrong meaning.

### B1. English copies

- **What:** values identical to `en`. Measured 2026-11-29 (rule below), messages (`messages/*.json`, 3,784 string keys) and help content (`src/app/help/content.<locale>.ts`, 883 translatable paths):

  | Locale | msg identical | msg sentence-like | help identical | help sentence-like |
  |---|---|---|---|---|
  | ar | 601 | 207 | 298 | 17 |
  | az | 594 | 177 | 283 | 13 |
  | bg | 478 | 161 | 285 | 13 |
  | bs | 711 | 154 | 318 | 14 |
  | ca | 638 | 217 | 276 | 13 |
  | cs | 509 | 155 | 287 | 13 |
  | da | 601 | 162 | 287 | 13 |
  | el | 481 | 170 | 270 | 13 |
  | fi | 556 | 187 | 280 | 14 |
  | fr | 471 | 134 | 277 | 13 |
  | hr | 489 | 152 | 282 | 13 |
  | hy | 444 | 152 | 282 | 13 |
  | id | 573 | 158 | 283 | 13 |
  | it | 571 | 162 | 288 | 13 |
  | ja | 438 | 171 | 268 | 13 |
  | lt | 482 | 154 | 275 | 13 |
  | mk | 429 | 153 | 273 | 13 |
  | nl | 547 | 161 | 289 | 14 |
  | pl | 512 | 158 | 278 | 13 |
  | pt | 505 | 164 | 279 | 14 |
  | ro | 461 | 136 | 276 | 13 |
  | ru | 425 | 152 | 273 | 14 |
  | sk | 528 | 171 | 279 | 13 |
  | sr | 578 | 244 | 268 | 13 |
  | sv | 828 | 190 | 325 | 14 |
  | tr | 822 | 214 | 325 | 14 |
  | uk | 469 | 181 | 270 | 13 |
  | vi | 568 | 213 | 270 | 13 |
  | zh | 477 | 185 | 268 | 13 |
  | *de (reference)* | *135* | *2* | *174* | *2* |

  "Identical" includes legitimate copies (brand names, abbreviations, "Buchholz"); "sentence-like" (two or more lowercase English words) are near-certainly untranslated. The earlier rounds quoted ~9,500 message and ~60–107 help values with a different, uncommitted rule; these numbers replace them.
- **How to re-run:** no counting script is committed. Rule: flatten each bundle to dotted string leaves (`flattenBundle` / `flattenHelpContent` in `src/i18n/__tests__/helpers/translation-corruption.ts`); a value counts as identical when it equals the `en` value at the same path and contains a run of ≥ 3 ASCII letters; sentence-like when, after removing `{…}` and `<…>`, it also contains ≥ 2 words matching `\b[a-z]{3,}\b`. The parity test `src/i18n/__tests__/translations.test.ts` ("is actually translated") only enforces < 25 % identical.
- **Next step:** native review per locale, starting with the sentence-like values.

### B2. Wrong-meaning machine translations (no rule can detect them)

| Locale | Key(s) | Value | Means | Should be about |
|---|---|---|---|---|
| tr | `reports.standingsReport`, `publicNav.standings` (8 values with "Ayaklar") | Ayaklar | "feet" | standings (Sıralama) |
| az | `reports.standingsReport`, `publicNav.standings`; also `saved`, `validationFailed` | Daxil ol | "log in" | standings / saved / validation failed |
| az | `pairing.pairings` | Qeydiyyat | "registration" | pairings (cütləşmələr) |
| uk | `pairing.pairings` (6 values with "Пірсінг") | Пірсінги | "piercings" | pairings (жеребкування) |
| uk | `common.federation`; `pageTitle.datenschutz` | Професор; Контакти | "professor"; "contacts" | federation; privacy |
| sv | `reports.standingsReport`; pairing texts | Stående; parningar | "standing (upright)"; "matings" | ställning; lottning |
| fi | `reports.standingsReport`; arbiter texts | Seisokit; sovittelija | "stoppages"; "mediator" | sarjataulukko; tuomari |
| ja | `tournament.settings`; `common.close` | コンテンツ; ふりがな | "content"; "furigana" | 設定; 閉じる |
| zh | help `pageSubtitle`, WAM section | 围棋锦标赛… | "Go tournament" | chess tournament |
| az | help (one section title) | Azərbaycan Respublikasının Prezidenti | "President of the Republic of Azerbaijan" | – |

- **Impact:** core navigation labels are nonsense in several locales.
- **Next step:** native speakers; a glossary of the ~30 core chess terms per locale would fix most at once.

### B3. Machine-written repairs without native review

- ~1,200 values repaired in the earlier rounds (813 in messages, 367 in help content) and 52 in this round (`fix/final-followups`: 4 `&Q` residues, 47 values that had lost one side of "X & Y", ja `me.manageProfiles`) were written by a model from the `en`/`de` source, not reviewed by native speakers.
- **Next step:** include them in the native review (`git log -p -- messages/ src/app/help/` lists them).

### B4. Help content: about 200 values lost one side of "X & Y"

- **What:** help values that begin or end with a stray "&" ("القائمة &", "Hasil &"), the trace of the MT engine's "&" protection. The message bundles are clean and guarded (`hasDanglingAmpersand`, `src/i18n/__tests__/translation-corruption.test.ts`); the help content is not checked by that rule.
- **Counts (201):** id 22, pt 22, it 17, pl 17, el 16, ar 13, cs 13, sk 10, fr 8, mk 8, ru 8, uk 7, vi 6, az 5, ja 5, lt 5, bs 4, ca 3, hr 3, ro 3, fi 2, nl 2, bg 1, tr 1.
- **Why left:** mostly section and item titles needing real translation work; out of scope of S2.
- **Next step:** retranslate, then apply `hasDanglingAmpersand` in the help-content artefact test (`describe("help content corruption: machine-translation artefacts (rule d)")`).

### B5. Serbian transliterates brand names and URLs

- `messages/sr.json` has 9 values with Cyrillic transliterations such as "ОпенПаиринг2"; `src/app/help/content.sr.ts` has it 5 times. Next step: keep product names, URLs and code in Latin script.

### B6. FIDE reference dropped

- `tournament.unratedHandlingHelp` drops (or transliterates) "FIDE C.04.2 §2.1" in ar, ca, hy, sk, sr, vi. Next step: restore the literal reference; consider an invariant rule (like rule (e)) for "C.04".

### B7. `common` vs `apiError` translations differ

- See E2: the same key differs between namespaces in `ro.json` (3 of 4 shared keys).

---

## C. Test suite and infrastructure

Severity: **medium** (missing safety nets, no wrong behaviour).

### C1. Real-DB race tests are not run in CI

- **What:** `npm run test:integration` (`RUN_INTEGRATION=1 vitest run .integration.test.ts`; `vitest.config.ts` excludes `*.integration.test.ts` otherwise). `.github/workflows/ci.yml` runs `npm test` without a Postgres service (its comment says integration stays excluded). `result-entry-race.integration.test.ts` (49 cases: 25 `test` + 12 `test.each` × 2) uses `describe.skipIf(!DATABASE_URL)`, so it skips silently. 22 integration files exist; ko-tiebreak-flow, sync-concurrency and refresh-rankings were seen failing against a bare DB for mock/data reasons in the earlier rounds (not re-run here).
- **Impact:** the proof of the lock order (`src/lib/rounds/lock.ts`) can regress unnoticed.
- **Next step:** add a Postgres service and a `test:integration` job (migrate, then run the race file at least); fix or quarantine the three failing files.

### C2. CI runs no e2e

- `ci.yml` jobs: audit, typecheck, lint, unit tests, build, docker-smoke. No Playwright. Next step: a nightly or label-triggered e2e job (api project first: no browser).

### C3. `./e2e/run.sh` needs the full Chromium directory

- Check #4 (`e2e/run.sh` ~150–163) requires every directory `npx playwright install chromium --dry-run` lists, including the full `chromium-<rev>`, although the ui project runs headless (`headless: !process.env.HEADED`) and the headless shell suffices. Next step: require only `chromium_headless_shell-*` unless `HEADED` is set.

### C4. MinIO image

- ~~`docker-compose.yml` defines `minio/minio:latest` and the app defaults to `STORAGE_DRIVER=s3`; the image could not be pulled in the earlier rounds.~~ **Fixed:** MinIO no longer publishes images (`minio/minio` is gone from Docker Hub, quay.io is private). Compose now runs the community fork `pgsty/minio`, pinned to `RELEASE.2026-08-04T00-00-00Z`: same server, `mc`, console, env vars and data format, so the `minio_data` volume is reused as is; checked locally with the app's `S3StorageProvider` (bucket auto-create, put, get, exists, delete). The filesystem driver (`STORAGE_DRIVER=filesystem`) still works and nothing under `e2e/` needs S3.
- **Production — before the next deploy** (prod keeps tournament images in MinIO; `up -d --no-build` will pull the new image and recreate the `minio` container):
  1. Note the release that runs now: `docker exec openpairing2_minio minio --version`. The fork's release (2026-08-04) is newer than every image upstream published, so this is an upgrade; if the running release is somehow newer, stop.
  2. Back up the volume: `docker run --rm -v <project>_minio_data:/d:ro -v "$PWD":/b alpine tar czf /b/minio_data-$(date +%F).tgz -C /d .` (`docker volume ls | grep minio_data` gives the name).
  3. Deploy as usual, then open a tournament with a banner on the public page and check the image loads; `docker compose ps minio` shows `healthy`.
  - Rollback: point `image:` back at the old cached image (`docker images | grep minio`) and `up -d minio`; if the data was touched, restore the tarball into the volume first.

### C5. API specs under `E2E_DRIVER=ui`

- The `ui` project has no `testIgnore`, so it runs every api spec; the UI driver logs in through the browser page, and the bare `request` fixture has no session cookie (`e2e/fixtures/base.ts`, `e2e/drivers/ui-driver.ts`). 22 non-ui spec files use bare `request` (e.g. `e2e/tests/admin/users-crud.spec.ts:39`); some work around it with `driver.cookieHeader()`. The earlier rounds counted 55 failing specs; not re-counted here. Next step: `testIgnore` api specs in the ui project, or give `request` the session via `driver.cookieHeader()`.

### C6. Spec failures with known causes

| Spec | Cause (confirmed in code) | Next step |
|---|---|---|
| `e2e/tests/ui/add-player-search.spec.ts:53,101` (2) | Two "Spieler hinzufügen" buttons on an empty list (toolbar `player-table-toolbar.tsx:399`, empty state `player-table.tsx:262-272`): strict-mode violation | scope the locator |
| `e2e/tests/ui/pairings-sort-warning.spec.ts:63-75` "Round Robin (manual)" | Manual RR never runs the sort check by design (`src/lib/pairing/sort-check-scope.ts`) | drop or invert the case |
| `e2e/tests/ui/roles/arbiter-read-only.spec.ts` | `/Aktivität/` matches the overview tab's `aria-label` (label + help text, `tournament-nav.tsx:66-67`); the tabs are now "Verlauf" / "Sicherungen"; A's undated tournament can miss page 1 of "Alle Turniere" (24 per page, `dateFrom desc nulls last`) | exact tab names; give the fixture a `dateFrom` or search |
| `e2e/tests/ui/screenshot-tour.spec.ts:315-318` admin tours (6) | `loginAs` clicks `role="button"` "Passwort", the login toggles are `role="tab"` (`login-form.tsx:123,133`) | `getByRole("tab")` |
| `e2e/tests/ui/tournament-description.spec.ts:51` | Public page shows the description only with `?view=description` (`public/tournaments/[slugOrId]/page.tsx:39-42`); the "hides when empty" case passes for the wrong reason | add the query |
| `e2e/tests/ui/dark-band-buttons.spec.ts:77,95-97` | Two `edit-pill-*.png` baselines never committed; mobile "Verwalten" sits in `hidden md:flex` (`navbar.tsx:84`), so the 375 px expectation is impossible | commit baselines; fix the mobile case |
| `e2e/tests/api/talent-index/talent-index.spec.ts` | Needs ≥ 30 DWZ entries per birth-year cohort (`MIN_COHORT_SIZE`, `src/lib/rankings/percentile.ts:26`) | seed a cohort |
| `e2e/tests/ui/help/help-mcp.spec.ts:114-125` clipboard | Code matches the spec; likely headless clipboard environment (unconfirmed) | investigate with a trace |
| `e2e/tests/ui/landing/landing-visuals.spec.ts:125-131` reduced motion | Stat tiles render 0 until hydration (`use-reduced-motion.ts` server snapshot `false`); the spec reads `innerText()` once; 0 on a DB without published tournaments | `toHaveText` with retry; seed data |
| flaky: `api-tokens/tokens-page.spec.ts:214` (ADMIN lists), `arbiter-round/settings-ux.spec.ts:202` (convert dialog by keyboard) | not visible in code; the latter likely a Base UI highlight timing race | traces |

### C7. Skips and stale comments

- `e2e/tests/lifecycle/wam.spec.ts:156` skipped: "Standard RR mode does not enforce within-group pairings (WAM)".
- `e2e/tests/admin/users-crud.spec.ts:346` skipped: last-admin guard unreachable through PATCH (unit-covered).
- Stale: `e2e/tests/api/tournaments/stage-transition.spec.ts:58` says `ApiDriver.getPairings` GETs a PATCH-only route; it reads `GET /rounds/:n` now (`e2e/drivers/api-driver.ts:356-364`). `e2e/tests/ui/public/progress-table.spec.ts:71` says the signed-in public header overflows at md/lg; the header-threshold work since then may have fixed it (unverified).

### C8. Source-text tests

- ~~80 test files read source text (`readComponentSources` / `readFileSync` on `.ts(x)`), brittle against refactors (plan Issue 5 item 12), with no guard against new ones.~~ **Ratchet in place** (entropy round 2, Issue 1): `src/test/__tests__/source-text-ratchet.test.ts` lists every such file in `src/test/source-text-allowlist.json`; a new one fails, the list may only shrink. Its detector (`src/test/source-text-detector.ts`) also counts aliased readers, `?raw` loads, `grep` over `src`, directory scans and reading helper modules. The list held 204 files when it landed and 110 at the end of the round.
- **Remaining:** 110 listed files. Next step: convert them to behavioural tests (`*-api.ts` / `*-logic.ts` unit tests, the component harness `src/test/component-harness.ts`, the DOM harness `src/test/dom/` (C9), `src/test/server-page.ts`, parity specs), shrinking the allowlist.

### C9. No DOM test environment

- ~~Component tests had no DOM (no jsdom / happy-dom / Testing Library): stateful client components were driven by calling handler props from an element tree (`src/test/component-harness.ts`), so what happens inside an open popup (Base UI Select / Dialog / AlertDialog portals), focus, the keyboard and a child dialog's own state across renders were covered only by e2e.~~ **Done** (owner's decision 2026-12-13, "add happy-dom to have real clicks"): `happy-dom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/dom` as dev dependencies; DOM tests opt in per file with `// @vitest-environment happy-dom` (the node suite is unchanged) and use `src/test/dom/` (`renderDom`, `chooseOption`, `findDialog`, `stackRows`, module mocks, a `fetch` guard against requests after a test ended; its own test `src/test/__tests__/dom/harness.dom.test.tsx`); first tests in `src/components/pairing/__tests__/dom/` (the three pairing views, ExclusionDialog, SeedingEditor). When to use which harness: `src/components/CLAUDE.md`, "Tests". Still not reachable in happy-dom: layout (every rect is zero; `stackRows` stubs a vertical list for keyboard sorting) and pointer dragging (dnd-kit's PointerSensor needs real geometry: e2e).

---

## D. Concurrency leftovers

Severity: **low** (each needs two writers within milliseconds to a second; the worst outcome is a deadlock answered with a 500, nothing inconsistent is committed). Lock order and its exceptions: `src/lib/rounds/lock.ts`. Re-checked after `fix/final-followups` (commit `5ea09a2e`): the former D1 (deletion re-run cap unpinned), D3 (team DELETE check-then-act) and D4 (Player writers outside the order) are resolved, as are the team-sort half of D2 and the restore half of D6; the items below are what remains.

| # | What / where | Race scenario | Likelihood | Next step |
|---|---|---|---|---|
| D1 | Every operation that deletes rounds, players or teams re-runs its transaction when a round appeared while it waited, capped at `ROUND_SET_ATTEMPTS = 3` (`src/lib/rounds/tournament-wide.ts`; reset, TRF re-sync, restore, tournament DELETE, player and team deletions). The last attempt proceeds: its delete statement then covers the new round (and the player/team guards see it), but the cascade writes rows under that round without having locked it first | a new round committed during each of 3 consecutive attempts | practically nil | none, unless it is ever observed |
| D2 | Resort committed just before round-1 generation: generation reads players and starting ranks outside its transaction (`round-generation/swiss.ts:81-84,303-312`); `markStageActive` re-checks type, participant set, predecessor and (round 1) the SETUP status only, not the ranks. RR/KO/WAM schedules are then fixed to the old order and the resort is blocked afterwards | generation prelude → resort commits → generation commits | low (two tabs/arbiters within the engine run) | re-read a starting-rank checksum in `markStageActive` |
| D3 | Tournament DELETE vs a generation's Round insert (`src/app/api/tournaments/[id]/route.ts` DELETE): the insert checks its Tournament and Stage foreign keys one after the other. A DELETE that locks the stage between the two checks makes the insert wait on the stage while holding the Tournament row's key share, which the DELETE's `FOR UPDATE` waits for (exception listed in `lock.ts`) | tournament DELETE and round generation within the same sub-millisecond | practically nil | none; a 500, nothing committed |
| D4 | TRF re-sync vs a local generation of round N+1 on a synced tournament: the re-sync locks no Stage row, so a generation between its Round insert and its first pairing insert does not make it wait; when the re-sync then recreates a round with the same number it waits on the generation's uncommitted unique-index entry while the generation waits on the re-sync's player locks | local round generation on an externally synced tournament (the sync skips locally edited ones) within milliseconds | practically nil | lock the Stage rows in the re-sync like the restore, if synced tournaments are ever generated locally |
| D5 | Rounds PATCH auto-backup decided before the transaction (`rounds/[roundNumber]/route.ts:450-463`, `539-551`); an override seen only under the lock answers 409 (`overrideSeenUnderLockResponse`, :298). Gaps: if the pre-read already saw one override, more overrides committed meanwhile are overwritten with no backup containing them; a backup is orphaned when the transaction fails | two writers on one round within ~1 s | low | take the backup decision under the lock (needs the backup inside or a second pass) |
| D6 | `replaceStageSlots` (`src/lib/stages/groups.ts:172-207`) writes StageSlot rows before the Tournament row in round-robin round 1 (`round-generation/round-robin.ts:209`, `rr-team.ts:201`) — against "Stage rows after the Tournament row" and not listed as an exception. Safe against the deletions (they all lock every player first, which round 1 holds from its rating snapshot); the other StageSlot writers (`stages/transition.ts`, `playoff.ts`, `ensure-stage.ts`) were not audited for it | stage transition vs round-robin round 1 (inferred) | very low | audit the StageSlot writers, then list the exception in `lock.ts` or move the writes after the Tournament step |
| D7 | Generation takes the Tournament row (`markStageActive` → `lockTournamentRow`, `src/lib/stages/stage-status.ts`) on every round; no load or perf test exists | many concurrent writers of the Tournament row (settings PUT, status/broadcast bumps) | per tournament only | a small load test before large events |
| D8 | Broadcast ingest and manual match: unit pins only (`src/lib/broadcast/__tests__/ingest-round-lock.test.ts`), no real-DB case; resolve-tied-match has one real-DB case (two resolves) but none against a result PATCH, regenerate or rounds DELETE | – | – | add real-DB cases |
| D9 | Writers covered by unit pins only (list in `src/app/api/CLAUDE.md`): full regenerate, swap-colors / pairings PATCH on a deleted round, the FIDE break-glass revoke order (pairing edit, colour swap, forbidden pairs), rounds DELETE with FIDE break-glass, package deletion, exclusions PUT, starting-position, Swiss placeholder lock / late discard, public dispute flip, `ensureImplicitStage`, profile-erasure cron, player PUT FIDE break-glass, the re-run caps, the one-statement player/team lock of the rating-list update, unrated lottery, WAM groups, subgroup members, player move and team sort, the Tournament step of every round-creating transaction (real-DB for SWISS, KNOCKOUT R1/R2 and SWISS_TEAM / RR_TEAM / KNOCKOUT_TEAM round 1 only), KNOCKOUT_TEAM / double-elim R2+ vs rounds DELETE | – | – | extend the integration file once C1 runs it |
| D10 | ~~Tournament PUT `autoAssignGroups`: an array transaction of one `player.update` per player with no one-statement lock first~~ **Fixed** (entropy round 2, Issue 3 review, `573dbee4`): an interactive transaction under `lockTournamentPlayers` (`tournaments/[id]/_actions/auto-assign-groups.ts`) | – | – | none |
| D11 | Remaining P2025 / FK 500s on a row deleted between a pre-read and the transaction: the unrated lottery (`round-generation/unrated-lottery.ts`, ranks precomputed from the pre-read) and the forbidden-pairs PUT (a pair naming a player deleted meanwhile fails its key) | player deleted while the lottery / a forbidden-pairs save runs | very low | re-read under the (existing) player lock and answer the route's 404/409 |
| D12 | The generation's 409 for a deleted stage or tournament (`Round_stageId_fkey`, `Round_tournamentId_fkey`, mapped in `round-generation/participant-fk.ts` so a restore or tournament DELETE does not alert the admin) reuses `participantsChangedDuringGeneration` ("the player list changed"); after a tournament DELETE the user sees that text before the 404 | restore / tournament DELETE while a round is generated | low | a dedicated i18n key (all 31 bundles) |
| D13 | One-statement multi-row lockers (`lockTournamentPlayers`, `lockPlayersForDeletion`, the rating snapshot, `updateMany` by `tournamentId`) have no ORDER BY and rely on taking the rows in the same order (index and sequential scans both return equal keys in heap order); two of them could still disagree for rows updated between their snapshots (new tuple versions). The event DELETE's `SET NULL` cascade updates its tournaments in scan order, not the ascending id of the player move's `lockTournamentRows` | two multi-row lockers of one tournament within milliseconds | practically nil | `ORDER BY "id"` in all of them in one change (pins in many tests) |
| D14 | No withdrawn-entrant re-check inside the round-creating transaction of individual round robin (manual and schedule), WAM, knockout (every variant), double elimination, placement, playoff and a team knockout advance (`recheckWithdrawn: "none"`, marked `// Difference to verify` at each call site of `src/lib/pairing/round-generation/`). Reviewed 2026-12-13 (entropy round 2, Issue 2): accepted — round 1 is covered by `markStageActive` (`roundOneSeatsAny`) | a player / team withdrawn between the plan's read and the transaction of a later round | very low (milliseconds); ends like a withdrawal right after the pairing | none |
| D15 | The pairing editors do not re-read the entrants under their lock: the team editor validates the teams (active, roster) read before its transaction (`rounds/[roundNumber]/team-pairings/route.ts`, `src/lib/team/manual-pairings-apply.ts`); the individual editor the same for players (`rounds/[roundNumber]/pairings/route.ts`). Accepted in the Issue 3 review (entropy round 2) | a team / player withdrawn or deleted (FK → 409) while the editor saves | very low (milliseconds); ends like a withdrawal right after the edit | re-read under `lockTournamentTeams` / `lockTournamentPlayers` if ever observed |
| D16 | The full regenerate has no "edited meanwhile" re-check: it re-reads the hand-made decision under the round lock (`hasHandMadePairing`) but replaces a pairing changed by an automatic edit or a colour swap committed after its engine read (`src/lib/pairing/regenerate-full.ts`, `rounds/[roundNumber]/regenerate/route.ts`); the keep-paired regenerate re-checks. Accepted in the Issue 3 review | colour swap committed during the engine run of a full regenerate | low; the swap is lost (the full regenerate throws every pairing away by design) | compare a pairing digest under the lock like the keep-paired path |
| D17 | Settings PUT vs a round generation (fixed in part, `de19dec7`: the settings transaction re-counts the rounds under the Tournament row and re-checks the KO bracket / Chess960 / FIDE / structure locks): a generation whose Round insert is not yet committed when the settings transaction re-counts, and that reaches its Tournament step (`markStageActive`) only after the settings commit, pairs with the settings it read before; its Tournament step re-checks the type only (`src/lib/stages/stage-status.ts`, `tournaments/[id]/_actions/update-settings.ts`) | settings save between a generation's round insert and its Tournament step (milliseconds); ~~and the settings re-check keys on the round count only (`round.count` of every round, PENDING included): a generation that discards N PENDING placeholders and creates N rounds in one transaction leaves the count unchanged, so the locks are not re-checked~~ **Fixed (decision 2026-12-13, `01eda54e`):** the re-check keys on the rounds that are not PENDING (count + latest round number, `readSettingsRoundFacts`) | very low | re-check the paired settings (bracket, Chess960 mode, FIDE) at the Tournament step |
| D18 | Profile erasure vs the badge writer: the erasure cron (`src/lib/jobs/profile-erasure-cron.ts`) deletes the profile's badges (step 3) before it updates the profile row (step 4) and takes no lock on it first. The writer (`src/lib/badges/award.ts`) re-reads the profile `FOR SHARE` in its transaction and writes nothing for an unclaimed or ineligible profile, but a writer whose `FOR SHARE` read precedes the erasure's update commits its badges after the erasure deleted them | a badge sync (tournament completion, claim) within milliseconds of the erasure of the same profile | very low | lock the PlayerProfile row `FOR UPDATE` as the erasure's first statement |
| D19 | Scheveningen auto-assign vs a round-robin generation (review F5 of decision 8): the auto-assign now checks for a started round under the Tournament row (`tournaments/[id]/_actions/auto-assign-groups.ts`), but a generation that planned its schedule from the old groups before the auto-assign committed, and reaches its Tournament step after it, pairs from the old groups; the generation's in-transaction entrant re-check does not include the group assignment (adding it would thread a groups digest through the context, `GenerationTarget` and `markStageActive`, changing every round-1 snapshot) | auto-assign committed during the engine run of a Scheveningen round 1 | very low (milliseconds) | re-check a groups digest at the Tournament step |
| D20 | Public bye request vs lowering `rounds` (review F6): `public/tournaments/[slugOrId]/byes/route.ts` checks `roundNumber > tournament.rounds` outside a transaction and upserts the PENDING placeholder; a settings PUT that lowers `rounds` locks the rounds that exist, so a placeholder created for a round above the new count after that lock is left above it | a player's bye request for round 7 while the arbiter lowers the rounds to 5 | very low | re-read `Tournament.rounds` under the Tournament row in the byes route |

---

## E. Code-structure follow-ups

Severity: **low**. Open follow-ups of the refactoring plan, under their issue.

### General

- **E1. Large files.** ~~`team-pairings-view.tsx` 982 and `knockout-view.tsx` 810 lines (target ~400; `pairings-view.tsx` is 363); neither uses `useRoundData` or `useGenerationGate` (own sort-warning state). Next step: split the two pairing views onto the shared hooks.~~ **Done** (entropy round 2, Issue 4): both views run on the shared hooks (`use-round-data`, `use-generation-flow`, `use-round-lifecycle`, `round-dialogs.tsx`), 608 / 642 lines (`pairings-view.tsx` 496). View-specific by design (`entropy-refactoring-round-2.md`, "Issue 4 outcome"): result entry (three mechanisms: games; boards plus the board swap; the knockout view's optimistic ledger and `router.refresh()`), the round made by hand, the toolbars. Still over 800 lines: `public/tournaments/[slugOrId]/page.tsx` 1,035, `(dashboard)/tournaments/[id]/standings/page.tsx` 916, `stage-builder-model.ts` 869, `stage-transition-dialog.tsx` 859, `stage-builder.tsx` 854, `broadcast-tab.tsx` 803 (help content data files excluded).
- **E2. i18n error namespaces.** 105 API routes use `common`, 155 `apiError` (42 both); in `ro.json` 3 of 4 shared keys differ (`internalServerError`, `notFound`, `validationFailed`). Next step: merge into one namespace.
- **E3. No ESLint guard for inline role comparisons.** Non-helper files comparing role strings inline: `src/app/register/page.tsx` (8 sites), `(dashboard)/admin/{jobs,audit,system}/page.tsx`, `(dashboard)/admin/layout.tsx:33`, `(dashboard)/tournaments/page.tsx:198`, `api/auth/email-link/request/route.ts:33`, `api/admin/users/route.ts:50`, `api/admin/users/[id]/route.ts` (4), `api/admin/users/[id]/reset-password/route.ts:50`, `components/admin/user-table.tsx:31-32`, `components/rating-list/rating-list-table.tsx:58`, `rating-list-tabs.tsx:31`, `lib/tournaments/load-tournaments-page.ts:55`, `lib/bootstrap-admin.ts:52`, `lib/url/post-login.ts:30-31`, `lib/notify/templates.ts:159`, `lib/notify/notify-user-registered.ts:29`, `lib/password-reset.ts:21`, `lib/mcp/context.ts:157`, `lib/profile/split-player.ts:26,32`, `lib/admin/user-management-ui.ts` (7), `lib/api-token/admin-target.ts:27`. Next step: helpers in `auth-helpers.ts` / `roles.ts`, then a `no-restricted-syntax` rule.
- **E4. No ESLint guard for lib importing next-intl.** Importers: `email-templates.ts`, `auth-helpers.ts`, `email/locale.ts`, `api/route.ts`, `api/stage-name-translator.ts`, `notify/templates.ts`, `notify/notify-user-registered.ts`, `pairing/round-generation/context.ts`, `export/excel-reports.ts`, `api-token/admin-target.ts`. The rule in `src/lib/CLAUDE.md` targets route logic; decide which of these are allowed, then guard.
- **E5. Individual/team near-copies.** Round generation: `swiss.ts`/`swiss-team.ts`, `round-robin.ts`/`rr-team.ts`, `knockout-individual.ts`/`knockout-team.ts`; tiebreak: `calculator.ts`/`team-calculator.ts`, `context.ts`/`team-context.ts`, `registry.ts`/`team-registry.ts`, `types.ts`/`team-types.ts`; `src/lib/knockout/team-knockout.ts`.
- **E6. Shared vitest factories.** ~~None.~~ **In part** (entropy round 2, Issue 1): `src/test/mocks/` holds `intlKeyOnly`, `auditMock`, `backupMock` and `notifyAdminMock` (used where the round touched a file, not swept). Remaining: 602 test files declare their own `vi.mock("@/lib/db")` (517 on `master`; kept, short and specific to each test), and there is no `authHelpers` factory (the `@/lib/auth-helpers` mock bodies all differ, none dominant).
- **E7. Table primitive and inline styles.** No table primitive in `src/components/ui/`; `style={{` 1,169× in `src/components`, 746× in `src/app` (top: `stage-builder.tsx` 52, kiosk `standings-view.tsx` 38).
- **E8. exhaustive-deps suppressions (8).** `player-table.tsx:133` (cells call the handlers of the render that last rebuilt the memo), `clubs/club-map.tsx:58`, `arbiter/arbiter-tournament-grid.tsx:81`, `landing/landing-explorer.tsx:80`, `tournament/description-editor.tsx:83`, `landing/landing-map.tsx:66`, `landing/landing-filter-bar.tsx:42,51`.

### Issue 2 (API route helpers)

- **E9.** (b) public write routes answer genuine server failures with 400 and never alert: withdraw, email-preferences, accept-rules, byes, disputes, profile/claim, and the `tournaments/[id]/disputes/[disputeId]` PATCH (e.g. `public/tournaments/[slugOrId]/withdraw/route.ts:16-24`); (c) malformed multipart (`images/route.ts:83`, `broadcast/upload/route.ts:75`) is an alerting 500; (d) schema-less routes throw and alert on an odd valid JSON body (`auth/forgot-password`, `auth/reset-password`; reset, split, event, players/resort, mcp also schema-less); (e) hand-built `details` in `players/resort/route.ts:95`, `teams/sort/route.ts:60`; (f) `internal/backup-status/route.ts:38` returns `details: err.message`; (g) anonymous inputs can trigger an admin alert (`public/dwz-archive/players/[pkz]/route.ts:31` URIError, ics builder errors, report.pdf `reportUnavailable`); (h) malformed bodies on public disputes and profile/claim are no longer logged; (j) `public/stats`, `activity`, `leaderboards` are `force-dynamic` (caching undecided); `tournaments.ics` / `tournaments.rss` keep `revalidate = 300` and may prerender with `NEXT_PUBLIC_BASE_URL` set — verify with a production build.

### Issue 3 (report loading)

- **E10.** Duplicates kept: `board-order.ts:46` `whitePointsFor` duplicates `converter.gameResultToScore`; Excel `gameScoreLabel` (`excel.ts:1121`) equals IT1 `formatGameScore` (`it1-report.tsx:32`). The toolbar and the bulk dialog hold duplicate `REPORT_TYPE_KEYS` label maps; MCP `EXCEL_REPORT_TYPES` duplicates the non-null `EXCEL_REPORTS` entries (test-checked). Adding a report type still touches several files (`src/lib/reports/CLAUDE.md`).

### Issue 4 (business logic out of routes)

- **E11.** ~~`src/lib/results/open-pairings.ts` has no production importer (tests only).~~ Deleted (entropy round 2, Issue 1). `loadTransitionTarget` reads `stage.findMany` twice (`transition-target.ts:118`, `active-stage.ts:49`) and `getStageEngine` twice.

### Issue 5 (client API helper and components)

- **E12.** Large hook return objects (`use-pairing-editor` 29 members, `use-player-actions` 54) and setters passed across hooks (`useGenerationGate` drives the editor); silent failures / missing catch blocks (portal byes/withdraw/rules/dispute, layout-config-sheet, `split-dialog.tsx`, team-form, subgroup-manager, collaborators-config, broadcast-tab patch/delete, `schedule-tab.tsx`, `prize-config.tsx`) and no ok check (`landing/saved-row.tsx:26`, kiosk result-submit-dialog, `admin/job-run-row.tsx:85`); `||` vs `??` and hardcoded English fallbacks (`use-player-actions.ts:123,138` "Failed to delete/update player", player-search-modal, aliases-manager, profile-form, clubs-admin, check-in success toast); JSON-`null` error bodies would throw at call sites reading `res.body.x` (`api-fetch.ts:45-48`; no route sends one); exclusion-dialog / event-search-field / live-ticker read order differs only on malformed responses (not re-verified).

### Entropy round 2

- **E13. Round-creating transaction, differences kept on purpose (entropy round 2, Issue 2; reviewed 2026-12-13).** Each is an option value of `persistGeneratedRound` marked `// Difference to verify` with its verdict: Swiss team discards a PENDING placeholder that Swiss reuses (intended, `3cb79ac7`: exclusions exist only for individual Swiss); Swiss clears only the Pairing rows of a reused placeholder (harmless); Swiss and Swiss team announce only when the response read found the round (harmless); knockout tiebreak / advance, double elimination, placement and playoff audit without the forced-start record (harmless: round 1 only; placement and playoff create round 1 only after every round of the qualifying stage was deleted, and then the rounds POST's fallback row `auditStartingOrderOverride` records it). Fixed in the same review: knockout round 1 publishes, knockout / team knockout / rr-team manual write ROUND_GENERATED, a leftover PENDING placeholder no longer blocks the generators (`docs/plans/entropy-refactoring-round-2.md`, "Differences to verify").
- **E14. Two stage-close sequences (entropy round 2, Issue 3).** `closeAppendedStage` (`src/app/api/tournaments/[id]/_actions/convert-after-rounds.ts`, the close of the stage a conversion appends a knockout stage to) and the stage close route (`src/app/api/tournaments/[id]/stages/[stageId]/close/route.ts`) close a stage differently: the conversion's close has no in-transaction re-check, no preview hash, no playoff insertion and no arbiter qualifier override. The planned shared `closeStageTx` was not built: merging them changes behaviour. Next step: decide which checks the conversion's close needs, then share one writer.
- **E15. `next/server` in lib (entropy round 2, Issue 3).** `src/lib/pairing/regenerate-full.ts` and `src/lib/pairing/keep-paired-regenerate.ts` import `NextResponse` (their refusals are built as responses), against "Lib never imports `next/server`" (`src/lib/CLAUDE.md`). Next step: return `{ code, params }` / block unions and let `regenerate/route.ts` build the responses.
- **E16. The editors' reinstatement writes stay in the routes (entropy round 2, Issue 3).** The accepted PLAYER_WITHDRAWN / TEAM_WITHDRAWN reinstatement of the pairing editors is written inline in `rounds/[roundNumber]/pairings/route.ts` and `rounds/[roundNumber]/team-pairings/route.ts`, not in `src/lib/pairing/manual-edit-apply.ts` / `src/lib/team/manual-pairings-apply.ts`. Next step: move them into the `tx` writers (route characterization snapshots unchanged).
- **E17. Two kiosk copies of the stage loaders (entropy round 2, Issue 5).** `src/lib/kiosk/stage-pipeline.ts` (`loadKioskStages`) maps the stage rows itself where `loadPublicStagePipeline` (`src/lib/stages/public-surface.ts`) does the same, because the public loader also selects `rounds` and the kiosk's `stage.findMany` is pinned by its characterization snapshot; `src/lib/kiosk/final-ranking.ts` loops over the stages and ranks each one itself where `loadFinalRanking` (`src/lib/stages/final-ranking.ts`) does the same (it adds only the names and the FINAL gate). Both read the same rows by the same rules today (pinned in `kiosk/__tests__/snapshots-two-stage-pipeline.test.ts`, `stages/__tests__/final-ranking-roster.test.ts`). Next step: a `select` parameter on `loadPublicStagePipeline`, then the kiosk calls it; `loadKioskFinalRanking` on top of `loadFinalRanking`.
- **E18. Three in-memory database fakes (entropy round 2).** Each characterization suite of the round built its own stand-in for Prisma, with its own tables and its own query matching: `src/app/api/tournaments/[id]/__tests__/route-characterization/world.ts` (the routes of Issue 3), `src/lib/pairing/round-generation/__tests__/persist-characterization/world.ts` (the generators of Issue 2) and `src/lib/stages/__tests__/helpers/pipeline-fixture.ts` (the stage pipelines of Issue 5); next to them `createDbStub` in `src/test/server-page.ts` (every `db.<model>.<method>` a `vi.fn` with an empty default, for the server pages of Issue 1). Candidates for one shared test world in `src/test/`. Next step: merge them where they model the same tables, keeping every snapshot unchanged.
- **E19. The individual pairing view decides on the tournament type (review F1 of decision 14, not swept).** `PairingsView` keys `rrAuto`, the whole-schedule deletion (WAM / automatic round robin) and the Swiss-only ways out (`drawUnratedLottery`, `tryOtherEngine`) on `tournamentType`, while the pairings page picks the view by the stage's system; the team view now decides on the system in effect (`pairingSystem` prop, `ccf8e452`). A pipeline whose stage pairs another individual system than the type (a round-robin stage of a Swiss, a converted tournament) gets the type's ways out. Next step: pass `systemInEffect` to `PairingsView` as to the team view and key those decisions on it (view-behaviour tests per composition). Checked again in the final review of entropy round 2 (finding 9, 2026-12-14): not the one-prop change the team view was — six consumers read `tournamentType` (`isRrAuto`, `useGenerationGate`, `computeRoundGates`, `PairingsEmptyState`, `RoundSelector`, `RoundToolbar`) plus the deletion scope and the ways out, and a round-robin stage's automatic mode is a stage-config question (`Tournament.rrMode` is the tournament's); left open.
- **E20. Two pairing views past the size target (final review of entropy round 2, finding 10).** `src/components/pairing/knockout-view.tsx` (672 lines) and `src/components/pairing/team-pairings-view.tsx` (640 lines) are past the ~600-line target of the view split (`docs/plans/entropy-refactoring-round-2.md`, Issue 4), and no guard holds a component to a size (the route size guard covers `route.ts` / `_actions/` only). Next step: move the knockout view's bracket-specific dialogs and the team view's toolbar / round-made-by-hand pieces into siblings (DOM pins and refactor-parity e2e unchanged), then a `max-lines` ESLint block for `src/components/pairing/*.tsx` as for the routes.
- **E21. A single-stage tournament's pairing view is chosen by its type (final review of entropy round 2, finding 9).** The pairings page picks the view by the stage's system only in a pipeline; a single stage goes through `pairingViewForTournamentType(tournament.type)`. A lone authored KNOCKOUT stage under type SWISS (`isClassicSingleStage` false, generation pairs a bracket) shows its rounds in the individual list view instead of the bracket. The team view now gets the lone stage's system (`loneStageSystem`), the view choice does not. Next step: choose `viewKind` / `bracketKind` by `pipeline.loneStageSystem ?? tournament.type` (with the knockout entrant count from the stage) and pin each composition in `pairings-stage-wiring.test.ts`.

---

## F. UI/UX and accessibility

Severity: **low**.

| # | What | Where | Why left | Next step |
|---|---|---|---|---|
| F1 | Hero text sits on an opaque `--bg-dark` plate over custom banner images (design change made for contrast: a white banner left status text at 1.19:1) | `src/app/globals.css:537-545`, pinned in `src/app/__tests__/globals-css.test.ts` | needs design review | review the look; alternative: stronger scrim |
| F2 | Contrast verified only in Chromium, light theme | axe runs (Playwright Chromium) | no other engines in the setup | add Firefox/WebKit projects for the a11y specs |
| F3 | Dark theme cannot be enabled: `.dark` is defined (`globals.css:127`) but nothing adds the class; forcing it showed failing contrast pairs in the earlier rounds (not re-measured) | `src/app/globals.css` | no theme switch exists | decide: ship a switch (and fix the pairs) or drop the dark tokens |
| F4 | Header thresholds measured in headless Chromium (overlay scrollbars) only; classic-scrollbar platforms, Safari and Firefox not measured | `src/components/nav/inline-nav.ts` | tooling | measure on Windows/Firefox/Safari |
| F5 | Wizard: touch double-tap on Next/Create not tested (mouse double-click is, `REPEAT_CLICK_MS`) | `src/components/tournament/form/wizard-navigation.tsx` | no touch emulation case | add a `hasTouch` Playwright case |
| F6 | `html:has(header.bg-top) { scroll-padding-top }`: Firefox < 121 lacks `:has()` and falls back to no padding (anchors land under the sticky header) | `src/app/globals.css:311` | accepted fallback | none, or a class on `<html>` |
| F7 | Native `confirm()` / `prompt()` instead of dialogs: reopen round (`use-round-lifecycle.ts:103`), regenerate (`use-pairing-editor.ts:177`), `layout-config-sheet.tsx:204,239`, `user-table.tsx:115,128`, `description-editor.tsx:120`; `window.location` navigations instead of the router | listed | out of scope of the split | shadcn dialogs |
| F8 | ~~Expert form offers double elimination for KNOCKOUT_TEAM (the server rejects it)~~ fixed (altbach-day FINDING-17: the form offers single elimination only, the schema refuses it); the form in edit mode without an id posts to `/api/tournaments/undefined`; the `fideRatingType` Select has no `items` prop | `form/general-knockout-section.tsx:31-38`, `form/tournament-submit-request.ts:30`, `form/other-scoring-section.tsx:100-105` | DOM pins forbade changes during the split | fix with a DOM-pin update per case |
| F9 | A progress-table cell whose points are not credited (a withdrawn entrant's bye / forfeit / match not come to after the withdrawal) is printed like any other: the bye shows "+" (team: "+"; a match its board points), only the running total under it does not grow; the row is marked withdrawn (name muted) and nothing marks the cell, individual and team alike (dashboard, public crosstable page; Excel marks neither the row nor the cell) | `src/components/reports/progress-report.tsx`, `src/app/public/tournaments/[slugOrId]/crosstable/page.tsx`, `src/lib/export/excel.ts` (`buildProgressWorkbook`, `buildTeamProgressWorkbook`) | both tables behave the same (A14 review, finding 5) | a cell-level mark (e.g. parentheses or strike) for an uncredited cell in HTML and Excel, plus a legend line |
| F10 | The stage-close dialog shows STAGE_FIDE_MODE as a plain error: a Swiss → Swiss pipeline in FIDE mode whose close would insert a knockout / round-robin playoff (final review, finding 4(b)) answers the explained 409, and the dialog (`transitionFailureMode` default branch) shows its sentence without the FIDE break-glass; the arbiter decides the tie by hand (qualifier override) or accepts through the API / MCP (`breakGlass: true`) | `src/components/tournament/stage-transition-dialog.tsx` | the stage builder has no break-glass UI either (POST /stages answers the same block) | route the close through `useBlockedAction` with the FIDE break-glass dialog, as the pairing views do |

---

## G. Pre-existing bugs pinned by expected-fail tests

Severity: **medium**. Not caused by the refactoring; each is documented by `it.fails` / `test.fails` (63 expected failures in `npm test`). A fix flips the test to a plain `test`.

| Area | Test file (under `src/`) | Bug |
|---|---|---|
| Disputes | `app/api/tournaments/[id]/disputes/[disputeId]/__tests__/state-machine.test.ts` | RISK-029, see A1 |
| Regenerate | `app/api/tournaments/[id]/rounds/[roundNumber]/regenerate/__tests__/type-guard-and-rating-parity.test.ts` (2) | KNOCKOUT and standard ROUND_ROBIN rounds can be "regenerated" with the Swiss engine |
| Player cap | `app/api/tournaments/[id]/players/__tests__/player-cap-bound.test.ts` (2) | the 500-player bound is not enforced on POST / bulk |
| Split | `app/api/tournaments/[id]/__tests__/split-category-matching.test.ts` (2) | split ignores the canonical category predicate; AGE_MIN players fall through |
| E-mail case | `app/api/auth/register/__tests__/email-case-duplicate.test.ts` | duplicate accounts by case (RISK-031; the portal lockout half — `{check-in,portal,results}/__tests__/email-case-lockout.test.ts`, 4 — fixed on `feat/completion-mail-and-badges`: the portal routes compare emails case-insensitively) |
| Backup | `components/tournament/__tests__/backup-json-validation-bug.test.ts`, `lib/validations/__tests__/backup-result-enum.test.ts` (2) | restore enabled for an unparseable file; invalid result values accepted, then 500 at restore |
| Tiebreaks | `lib/tiebreak/__tests__/team-buchholz-unplayed.test.ts` (RISK-003), `koya-points-scale.test.ts`, `games-as-black-unplayed.test.ts` | bye value in team Buchholz; Koya threshold scale; forfeits counted as games with black |
| FIDE | `lib/fide/__tests__/fide-tables-conformance.test.ts` (10), `title-norm-conformance.test.ts` (6), `fide-calculator-fixtures.test.ts` (`it.fails.each`, RISK-016) | p/dp table boundaries off; norm games count and title-holder rule; fixture cases drifting from the tables |
| DWZ | `lib/dwz/__tests__/formulas-acceleration-boundary.test.ts` (3), `loader.test.ts` | acceleration factor at age 20; NOT_PLAYED counted as a loss |
| TRF | `lib/trf/__tests__/transform-double-forfeit-roundtrip.test.ts`, `result-mapping-fullpoint-bye.test.ts`, `lib/pairing/__tests__/trf-forfeit-encoding.test.ts` (3) | forfeit encoding to the engine and on re-import |
| Pairing | `lib/pairing/__tests__/board-order-unplayed.test.ts` (RISK-006) | double forfeit credits black (the Berger-table pins of `round-robin-berger.test.ts`, RISK-005, pass since the Altbach FINDING-01 fix) |
| Knockout | `lib/knockout/__tests__/double-elim-bye-matchups.test.ts` (3), `ko-calculator-provisional-ranks.test.ts` (RISK-009), `ko-calculator-double-elim.test.ts` (RISK-008) | bye seeds meet the wrong opponents; provisional ranks; rank 1 in double elimination |
| Prizes | `lib/prizes/__tests__/calculator-hort-system.test.ts` (2), `calculator-equal-split-grouping.test.ts` | Hort system and equal-split grouping |
| Other | `lib/validations/__tests__/ranking-query.test.ts` (RISK-022, 2), `club-protection-team-dead-config.test.ts` (2), `lib/broadcast/__tests__/poller.test.ts` (RISK-034), `lib/rating-lists/__tests__/search-query-offset-paging.test.ts`, `lib/highlights/__tests__/detect.test.ts` (2), `lib/wam/__tests__/group-naming-overflow.test.ts`, `lib/parsers/__tests__/csv-multiline-quoted.test.ts`, `lib/reports/__tests__/player-report.test.ts` | query `"false"` parsed as true; dead SWISS_TEAM club-protection config; a transient ingest error disables a broadcast source; paging loses rows; streak badges for losers; WAM group names past Z; multiline CSV fields; forfeit win dropped from the player report |
