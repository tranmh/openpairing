# Altbach day — findings of the life-cycle e2e suite

> **Status: all 43 findings and the follow-ups fixed (2026-12-04).** Every pin is now a normal test
> titled "(fixed)", the known A3 / A4 item included; no expected-failure test is left in the suite. See
> "Fix status" below for the commit of each finding, the decisions taken and the follow-up round. The
> sections "Findings" and "Details" are kept as recorded on 2026-12-01.

## What the suite is

One real tournament day (Altbach, 14.06.2026: one WAM with 23 groups of 4 and five Swiss youth / school
tournaments in one event) decoded from SwissChess `.SWT` files into pseudonymized fixtures
(`e2e/fixtures/altbach-2026/`, decoder `scripts/decode-swt.ts`) and replayed through the app the way an
arbiter runs it, with the arbiter-flexibility features and corner cases chained in.

| Spec | Scenario |
|---|---|
| `api/altbach-day/01-faithful-replay` | all six tournaments, recorded pairings forced, scores equal SwissChess |
| `api/altbach-day/02-swiss-chaos` | SSGT Kl3-7: start, preview, late entry, edits, regenerate, force-complete, deletes |
| `api/altbach-day/03-wam-chaos` | the WAM: groups, extra rounds, cross-group games, withdrawals, WAM → Swiss |
| `api/altbach-day/04-event-moves` | moving the child who really changed tournaments, in every phase |
| `api/altbach-day/05-convert-mid-day` | RR ↔ Swiss, Swiss → knockout stage, refusals and their ways out |
| `api/altbach-day/06-derived-teams` | team events built from the real clubs: short teams, withdrawals, lineups |
| `api/altbach-day/07-derived-knockout` | knockout of the 23 WAM group winners, single and double elimination |
| `api/altbach-day/08-rehearsal-and-undo` | test copy, random results, backups and restore |
| `api/altbach-day/09-concurrency` | two arbiters acting at the same moment |
| `ui/altbach-day/arbiter-day` | the day clicked through the browser |

Run (throwaway database, never the shared dev database — the teardown truncates):

```bash
E2E_SKIP_TEARDOWN=1 E2E_DRIVER=api BASE_URL=http://localhost:3100 \
  npx playwright test --config e2e/playwright.config.ts --workers=2 e2e/tests/api/altbach-day
E2E_SKIP_TEARDOWN=1 E2E_DRIVER=ui  BASE_URL=http://localhost:3100 \
  npx playwright test --config e2e/playwright.config.ts --workers=1 e2e/tests/ui/altbach-day
```

Reference run (2026-12-01, quiet dev server, 2 workers): the API folder ends with 80 passed and
1 skipped in 32.8 min — 45 scenario tests pass, 35 pinned tests fail as expected, the skipped one is the
load-dependent `S06-5`. The browser walk: 31 legs in under 8 min. Pins of known open items (RISK-007,
RISK-008, A3 / A4) are among the 35.

Severity: **high** = wrong results, data loss or a dead end; **medium** = wrong or misleading output;
**low** = polish. "Known" refers to `docs/plans/open-issues-after-refactoring.md` or the open items of
`docs/plans/arbiter-flexibility.md`.

## Fix status (2026-12-04)

Verification after the last fix: `tsc` clean, lint without errors, `npm test` 21558 passed; the API
folder `altbach-day` 81 passed (1 worker, 26.5 min; one expected failure, A3 / A4); the browser walk
31 passed; `api/arbiter-flexibility` + `lifecycle` 208 passed, 1 failed (`swiss-javafo`: no `javac` on
the machine, not a regression).

| Finding | Commit | Behaviour now |
|---|---|---|
| 01 | 6ab73797 | round-robin family follows the FIDE Berger tables |
| 02 | 1aa5ac8f | TRF rank column = place in the standings (per group in a grouped stage) |
| 03, 34 | ab960953 | unrated round 1: 409 `NO_RATING_FOR_DISPLAY` / `BLANKET_DEFAULT_NOT_CONFIGURED`, lottery offered as a way out (not in FIDE mode) |
| 04, 30 | 8a71bef4 | knockout standings from every bracket round, every entrant listed |
| 05 | ab4ac2f7 | a result that flips a match a later round was paired from: 409 `KO_RESULT_LATER_ROUND` |
| 06, 07, 10 | a399b426 | loser-bracket byes spread; a withdrawn entrant is a walkover; a missing loser round is paired again |
| 08 | c2095bc4 | a settings PUT without `publicSlug` keeps the public URL |
| 09, 24, 29 | ab960953 | readiness runs the generator's own checks; a WAM group of one: 409 `GROUPS_INCOMPLETE` |
| 11 | 91f298ab | starting rank allocated under the tournament lock |
| 12 | 8575ca25 | category type `GRADE` (migration `20261203120000`, forward-only) |
| 13 | b6f0e9c7 | notice `REINSTATED_OPEN_ROUND` (Swiss individual); reinstatement during a generation refused |
| 14 | 431f22d6 | withdrawn players stay in the category standings |
| 15 | 5ee0eea3 | `BoardPairing.whiteIsHome` (migration `20261203130000`) |
| 16 | cdb27519 | `matchPointsForBye` settable (default stays 0) |
| 17, 18 | 8db4af46 | `KO_TEAM_DOUBLE_ELIMINATION`, `RR_TEAM_MODE_UNSUPPORTED`: refused at setup, explained when stored before |
| 19 | 436ab2de | round writes batched, explicit transaction limits (`src/lib/tx-policy.ts`) |
| 20, 21, 23 | 263b0fb2 | `MOVE_ALREADY_IN_TARGET`, `MOVE_DEST_COMPLETED`; the move 409 carries the block's reason |
| 22 | e11750e5 | a withdrawn player keeps the points scored before the withdrawal (standings, reports, TRF) |
| 25, 26, 27, 33 | 6c61ec72 | table-driven backup (format 1.1), `RESTORE_OTHER_TOURNAMENT`, batched restore |
| 28, 31, 32 | 12b2e4c4 | `WAM_GROUP_SCHEDULE_BOUND`; group sizes and group rounds count what was played |
| 35 | 4ac306a9 | the player import maps a grade column |
| 36 | f8a57b7a | "Export DWZ" checks first and explains missing data in a dialog |
| 37, 38, 39, 43 | 2255fd08 | reports toolbar wraps, controls named, AA contrast, player-form buttons wrap |
| 40 | 5a9cbafe | TRF pre-check warns only for a FIDE-rated tournament |
| 41, 42 | e7886653 | stale convert / move texts corrected; failed link copy reported; player count refreshed |

Decisions taken while fixing (open to revision):

- Knockout withdrawal = walkover; no third-place match when a semi-final loser withdrew.
- A flipped knockout winner is refused, not propagated; the way out is deleting the later round.
- A WAM group change after the schedule is refused outright (pairings do not store their group).
- A repeated move is refused rather than made idempotent; a move into a completed tournament needs a reopen.
- `matchPointsForBye` defaults to 0; RR_TEAM Scheveningen / simultaneous are refused, not implemented.
- A backup restores profile links only onto the same tournament.
- Split by category now uses the standings predicate (fixes RISK-025; some players land elsewhere than before).

### Follow-up round (2026-12-04)

Verification after it: `tsc` clean, lint without errors, `npm test` 21895 passed; the API folder
`altbach-day` 105 passed (no expected failure left); `api/arbiter-flexibility` + `lifecycle` +
`self-service` 243 passed, 1 failed (`swiss-javafo`: no `javac`); the UI folders `altbach-day` +
`arbiter-flexibility` 67 passed. No schema change.

| Item | Commit | Behaviour now |
|---|---|---|
| starting-rank race (moves, teams) | 9110cb23 | every rank allocated under the tournament lock |
| add into a COMPLETED tournament | e81fe555, b46112ec, 86f19a60 | 409 `ENTRY_TOURNAMENT_COMPLETED` (reopen; a knockout offers a copy), shown wherever an add is offered |
| "activate all" / team reinstatement | 3e3d59e9 | notice `REINSTATED_OPEN_ROUND_SEVERAL` / `REINSTATED_OPEN_ROUND` (Swiss, Swiss team) |
| "pair the rest", regenerate, unrated | af35e56a | the explained 409 rating block (no lottery: round 1 exists) |
| WAM group on a move / late entry | 030c5f44 | optional `group`, asked for in the move dialog and the add form |
| settings PUT with omitted fields | ca691dee, 15fb4326 | omitted fields are kept, validated as the merged record; null / "" clears |
| bye-only bracket round, withdrawn finalists | 6b3ad50c | the round completes itself; walkover decides; both withdrawn share rank 1 |
| A3 / A4: knockout ranking | 0d50cb4b, c632204a | public, kiosk, reports, Excel, prize list, crosstable rank by the bracket |
| `KO_RESULT_LATER_ROUND` in the UI | 5822ffef, 362ce84e | "Delete round N" in all three views and the tied-match resolver |
| bulk registration approval | f9cfbc2a | all or nothing |
| grade in public registration | 83ba3f39 | asked for in a school tournament, carried to the player (teams too) |
| help texts | f71988eb | GRADE item, no category prizes, conversion after rounds (31 locales) |
| unnamed controls | 91c080c7 | about 40 controls named; `control-names.spec.ts` sweeps wizard, settings, dashboard, public |
| translations | 143c92e2, d3e1af49 | "Convert tournament type" and the texts quoting it; "save" in ru, ar |
| cleanup | 2b1eab06, ab185210 | unused move keys and an unused import removed |

Further decisions: category tables keep tied ranks (1, 2, 2, 4) for every type; the registration form
requires the grade but the server accepts a registration without one; a withdrawn player in an already
paired knockout match stays in (the arbiter scores the forfeit).

### Third round (2026-12-04): the items left open

| Item | Commit | Behaviour now |
|---|---|---|
| registration checkbox names | a01a1afe | "Select {name}", "Select all pending registrations"; the control-name tests catch technical names |
| unused message keys | 40dd42dc | two keys removed; `unused-keys.test.ts` guards `apiError` and `common` |
| knockout progress report | 42602db5 | progress table for KNOCKOUT (all three configurations), KNOCKOUT_TEAM and bracket stages: reports page, print, Excel, public |
| chess terminology of the 29 translated locales | 3a1f360f, 505f0bbe, a9daf9d6, 5c5b3ff8, e3350bd5 | wrong-sense, untranslated and broken strings fixed; glossary `docs/i18n-glossary.md` (84 terms); `glossary-senses.test.ts` pins 15 labels per locale and ICU argument parity |

The terminology review changed between about 500 and 2,700 of 4,199 message values per locale, and the
help files. It was done by a model, not by native speakers.

Still open:

- 107 glossary cells are marked uncertain in `docs/i18n-glossary.md`; a native read is wanted above all
  for az, hy, el, lt;
- the help body text of most machine-translated locales still needs a full retranslation (not needed:
  hr, fr, nl); the developer / admin help sections there still carry mangled code identifiers;
- suspected errors in the German source, not changed: `pairing.float` "Gleiter" (Floater),
  `tournament.doubleElimination` "Doppelte K.O.-Runde" and "Einfache K.O.-Runde", "Verlierer- /
  Gewinnerklammer"; "Openpairing2" in `tournament.trfImport.description` (de and en).

## Findings

43 findings: 10 high, 22 medium (incl. low–medium), 11 low. "Pin" is the id in the title of the
expected-failure test.

| # | Sev. | Finding | Spec | Pin |
|---|---|---|---|---|
| 05 | high | Knockout: a winner flipped after the next round exists leaves the loser paired | 07 | S07-2 |
| 07 | high | Knockout: a withdrawn player is paired in the next bracket round | 07 | S07-4 |
| 10 | high | Double elimination: deleting the loser round alone eliminates the round-1 losers | 07 | S07-7 |
| 15 | high | Team events: a roster change after a played board gives its point to the other team | 06 | S06-3 |
| 20 | high | Repeating an accepted move enters the person twice in the target | 04 | S04-1 |
| 22 | high | A withdrawn player loses bye / forfeit points scored before the withdrawal | 04, UI | S04-4, S-UI-4 |
| 25 | high | Backup / restore drops player data (e-mail, profile link, grade, registrations) | 08 | S08-1 |
| 27 | high | Restore and import answer 500 on larger tournaments (5 s transaction) | 08 | S08-3 |
| 28 | high | WAM: changing a player's group after the schedule re-scores both groups silently | 03 | S03-2 |
| 38 | high (a11y) | Controls without an accessible name | UI | S-UI-9a |
| 01 | medium | Round-robin / WAM colours reversed against the Berger tables (known) | 01 | FINDING-01 |
| 02 | medium | TRF export: rank column holds the starting number | 01 | FINDING-02 |
| 04 | medium | Knockout standings ignore the third-place match | 07 | S07-1 |
| 06 | medium | Double elimination: three loser-bracket byes in a row for one player | 07 | S07-3 |
| 08 | medium | A settings PUT without `publicSlug` replaces the public URL | 07 | S07-5 |
| 09 | medium | Knockout: readiness ready, generation KO_MATCH_TIED | 07 | S07-6 |
| 11 | medium | Two late entries at once get the same starting rank | 09 | S09-1 |
| 12 | medium | Grade categories of a school tournament cannot be modelled | 02 | S02-1 |
| 16 | medium | `matchPointsForBye` cannot be set | 06 | S06-1 |
| 17 | medium | KNOCKOUT_TEAM double elimination: accepted at creation, bare 400 at generation | 06 | S06-2 |
| 19 | medium | Under load, generation and result entry answer 500 (5 s transaction) | 06, 03, 02 | S06-5 (fixme), S03-6 |
| 21 | medium | A move into a completed tournament is accepted as a late entry | 04 | S04-2 |
| 29 | medium | WAM: a group of one player answers 500 | 03 | S03-1 |
| 30 | medium | Knockout stage standings before any result: half the entrants, all rank 2 | 05 | S05-1 |
| 35 | medium | Player import cannot map a grade-level column | UI | S-UI-3 |
| 36 | medium | "Export DWZ" leaves the dashboard for a plain-text 400 page | UI | S-UI-7 |
| 37 | medium | Reports page overflows a phone screen | UI | S-UI-10 |
| 39 | medium (a11y) | Text below the AA contrast ratio | UI | S-UI-9b |
| 03 | low–medium | Unrated field: readiness ready, generation bare 400 | 01 | FINDING-03 |
| 18 | low–medium | RR_TEAM ignores the simultaneous / Scheveningen modes the form offers | 06 | S06-4 |
| 26 | low–medium | Another tournament's backup restores over a running one without a word | 08 | S08-2 |
| 34 | low–medium | Round-1 preview on an unrated field is a dead end | UI | S-UI-1 |
| 13 | low | Reinstating while a round is paired gives no notice | 02 | S02-3 |
| 14 | low | Withdrawn player missing from category standings (possibly intended) | 02 | S02-2 |
| 23 | low | Overridable move blocks carry an "impossible" error text | 04 | S04-3 |
| 24 | low | Move into a WAM: readiness ready, generation GROUPS_INCOMPLETE | 04 | S04-5 |
| 31 | low | CONVERT_WAM_GROUPS_UNEVEN states a falsehood after a late withdrawal | 03 | S03-3 |
| 32 | low | WAM: a cross-group game counts as a played round of both groups | 03 | S03-4 |
| 33 | low | Backup → import drops `Round.wamPhase` | 03 | S03-5 |
| 40 | low | TRF pre-check warns about FIDE data on non-FIDE tournaments | UI | S-UI-11 |
| 41 | low | Stale help texts say "before round 1" | UI | S-UI-5 |
| 42 | low | Stale player count heading; error toast reading "Link copied" | UI | S-UI-2, S-UI-6 |
| 43 | low | Import dialog and German add sheet do not fit a phone screen | UI | S-UI-12 |

### Recurring causes

- **Readiness does not see what the generator refuses** (03, 09, 17, 24, 29, 34): the readiness GET and
  the preview cover the prelude only; per-type generator refusals arrive as bare 400s or, for the
  one-player WAM group, as a 500.
- **One statement per row inside a 5 s interactive transaction** (19, 27): schedule generation, result
  entry, restore and import.
- **The backup format lags behind the schema** (25, 33, and `matchPointsForBye` being writable only
  through it, 16).
- **Standings recomputed from current state instead of the state at the time** (15, 22, 28): team
  membership, the active flag, the WAM group.
- **Knockout advancement trusts earlier rounds** (05, 07, 10): no guard when an earlier result, a
  withdrawal or a deleted round changes who should be in the next round.
- **School tournaments** (12, 35, and the unrated-field family 03 / 34): grades have no path through
  import, categories or prizes.

## Details

### FINDING-01 — Round-robin / WAM colours are reversed against the Berger tables (known, medium)

- Types: WAM, ROUND_ROBIN. Spec 01.
- `POST /api/tournaments/:id/rounds` on a WAM with groups of 4, then `GET …/rounds/1`.
- Expected round 1: 1–4, 2–3. Actual: 4–1, 3–2; reversed in rounds 2 and 3 as well. All 138 real WAM
  games have reversed colours; the opponents per round equal SwissChess's.
- Source: `src/lib/pairing/round-robin.ts` `generateRoundRobinSchedule`. Known: RISK-005.

### FINDING-02 — TRF export: the rank column holds the starting number (new, medium)

- Types: every type with a TRF export. Spec 01.
- `GET /api/tournaments/:id/export/trf` after WJPT U08 is complete.
- Expected: the winner (5.0 points) has rank 1 in columns 86–89. Actual: rank = start number on every
  line (the winner shows 4).
- Source: `src/lib/export/trf-export.ts`, `rank: pairingNumber`.

### FINDING-03 — Unrated field: readiness says ready, generation answers a bare 400 (new, low–medium)

- Type: SWISS with unrated players under the default `unratedHandling: ESTIMATE_REQUIRED`. Spec 01.
- `GET …/rounds/next/readiness` → `{ready:true, blocks:[]}`; `POST …/rounds` → 400
  `NO_RATING_FOR_DISPLAY` without a `block`; the hint ("update the ratings or change the rating
  display") cannot help an unrated school field. The UI covers it with its lottery dialog; API and MCP
  clients get the bare 400.
- Source: `src/lib/pairing/preflight-validation.ts` `validatePairingInput`; not part of
  `explainGenerationBlockers`.

### FINDING-04 — Knockout standings ignore the third-place match (new, medium)

- Type: KNOCKOUT, single elimination with `koThirdPlaceMatch`. Spec 07.
- Play to the end, `GET …/standings`. Expected: winner of the third-place match rank 3, loser rank 4.
  Actual: both rank 3.
- Source: `src/lib/knockout/ko-calculator.ts` `calculateKoStandings` reads WINNER rounds only
  (the double-elimination twin is the known RISK-008).

### FINDING-05 — Knockout: a winner flipped after the next round exists leaves the loser paired (new, high)

- Type: KNOCKOUT. Spec 07.
- Round 1 played, round 2 generated; `PATCH …/rounds/1 {action:"reopen"}` → 200;
  `PATCH …/rounds/1 {results:[the other player wins]}` → 200.
- Expected: a refusal or an explained block, or round 2 rewritten. Actual: round 2 still pairs the
  player who now lost; the new winner is in no round; nothing is said.
- Source: `reopenRound` in `src/app/api/tournaments/[id]/rounds/[roundNumber]/route.ts` and the knockout
  result path, which has no later-round guard.

### FINDING-06 — Double elimination: one player gets a loser-bracket bye in three rounds in a row (new, medium)

- Type: KNOCKOUT, double elimination, 23 players. Spec 07.
- Observed: the same player has a bye in loser rounds 3, 4 and 5, then meets the winner-bracket
  runner-up in the loser final. Expected: at most one loser-bracket bye per player.
- Source: `src/lib/knockout/round-dispatch.ts` `planDoubleElimRounds`. Related to the known RISK-007
  (bye matchups), which does not list repeated byes.

### FINDING-07 — Knockout: a withdrawn player is paired in the next bracket round (new, high)

- Type: KNOCKOUT, single and double elimination. Spec 07.
- Round 1 played, `PATCH …/players/:id {active:false}`, `POST …/rounds` → 201 with that player paired.
  In double elimination a withdrawn winner-bracket loser is paired in the next loser round.
- Expected: not paired (opponent advances) or an explained block.
- Source: knockout advancement (`knockout-individual.ts`, `knockout-double-elim.ts`) does not use
  `refuseWithdrawnInNewRound` (`round-generation/entrants-check.ts`), unlike Swiss and hand-made rounds.

### FINDING-08 — A settings PUT without `publicSlug` replaces the public URL (new, medium)

- Types: all. Spec 07.
- `PUT /api/tournaments/:id` with a full settings body that omits `publicSlug` → 200 and a new slug;
  every public link, QR code and kiosk URL of the running tournament is dead.
- Source: `src/lib/validations/tournament-data.ts`,
  `publicSlug: validated.publicSlug || generateSlug(validated.name)`, also on update. The dashboard form
  sends the slug; API and MCP clients are exposed.

### FINDING-09 — Knockout: readiness says ready while generation answers KO_MATCH_TIED (new, medium)

- Type: KNOCKOUT. Spec 07.
- A round with a drawn one-game match: `GET …/rounds/next/readiness` → `{ready:true, blocks:[]}`;
  `POST …/rounds` → 409 `KO_MATCH_TIED`.
- Source: `src/lib/blocks/generation.ts` `explainGenerationBlockers` covers the prelude only. Same class
  as FINDING-03.

### FINDING-10 — Double elimination: deleting the loser round alone eliminates the round-1 losers (new, high)

- Type: KNOCKOUT, double elimination. Spec 07.
- Winner round 2 and loser round 1 generated together (rounds 2, 3); `DELETE …/rounds/3` → 200; play
  round 2; `POST …/rounds` → 201 with a loser round holding only the losers of winner round 2.
- Actual: the round-1 losers are in no loser round — out after one loss, without a word.
- Source: `src/lib/knockout/knockout-double-elim.ts` `planDoubleElimRound` reads only the latest
  completed winner and loser rounds.

### FINDING-11 — Two late entries at the same moment get the same starting rank (new, medium)

- Type: SWISS (any type through the same route). Spec 09, pinned as S09-1; 5 of 5 tries.
- Owner and collaborator each `POST /api/tournaments/:id/players` at the same time
  (`{name, ratingNational:0, ratingInternational:0, missedRounds:[{roundNumber:1,result:"ZERO_POINT_BYE"}]}`).
- Expected: starting ranks 1..n, each once. Actual: both 201 with the same `startingRank`. The TRF
  export renumbers, but the starting list, the reports and the engine's input order show two players
  with one number.
- Source: `src/app/api/tournaments/[id]/players/route.ts` — `nextRank = max(startingRank) + 1` is read
  before the transaction, without a lock or a unique index. The bulk import probably shares the pattern
  (not tested).

### FINDING-12 — Grade categories of a school tournament cannot be modelled (new, medium, feature gap)

- Type: SWISS school tournament (SSGT). Spec 02, pinned as S02-1.
- The real day awarded prizes by grade ("Kl 3/4", "Kl 5/7"; stored as `klassenstufe`). Categories are
  AGE / AGE_MIN / RATING only and prizes have no category; `PUT …/categories {type:"KLASSENSTUFE"}` → 400.
  Birth years cannot stand in: the real field has two children born 2015 in different grade groups.
- Source: `src/lib/validations/category.ts`, `src/lib/validations/prize.ts`.

### FINDING-13 — Reinstating a player while a round is paired says nothing about the open round (new, low)

- Type: SWISS. Spec 02, pinned as S02-3.
- Withdraw a player, generate the round, `PATCH …/players/:id {active:true}` → bare 200, no notice; the
  player has no row in the paired round. A late entrant in the same situation gets
  `LATE_ENTRY_OPEN_ROUND`. Reinstating while a later round is being generated likewise answers 201
  without the player and without a refusal (the re-check covers round 1 only).
- Source: `src/app/api/tournaments/[id]/players/[playerId]/route.ts` PATCH; `src/lib/stages/stage-status.ts`
  `markStageActive`.

### FINDING-14 — A withdrawn player vanishes from the category standings but stays in the overall table (new, low, possibly intended)

- Type: SWISS. Spec 02, pinned as S02-2.
- Round 1 played, a player withdrawn, `PUT …/categories [{type:"AGE", maxValue:2016}]`,
  `GET /api/public/tournaments/:slug/standings.json?category=:id` → the player is absent there, present
  with their points in the overall table.
- Source: `src/lib/category/load-filter.ts` `loadCategoryPlayerMap` loads `active: true` only.

### FINDING-15 — Team events: a roster change after a played board gives that board's point to the other team (new, high)

- Types: SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM. Spec 06, pinned as S06-3.
- Round 1: `PATCH …/rounds/1 {boardResults:[board 1 → home player wins]}`;
  `PUT …/teams/:home/members` without that player (no guard on this route);
  `PATCH …/rounds/1 {boardResults:[board 2 → DRAW]}`.
- Expected match score 1.5 : 0.5. Actual 0.5 : 1.5 (with a forfeit board: 1.5 : 1.5 instead of 2.5 : 0.5).
- Source: `src/lib/results/apply.ts` `recomputeAffectedTeamMatchScores` decides the sides from the
  current `homeTeam.members`, not from the sides at pairing time.
- Real case: the arbiter corrects a roster mix-up between two clubs during a round, then enters the
  next board.

### FINDING-16 — `matchPointsForBye` cannot be set (new aspect of a known item, medium)

- Types: all team types. Spec 06, pinned as S06-1.
- `POST /api/tournaments {…, matchPointsForBye: 2}` → stored 0; the full settings PUT → 200, still 0.
  Only a backup import writes the field.
- Effect: every team bye scores 0 match points while the Swiss team engine counts it as a win (the
  known "matchPointsForBye = 0" item), and the arbiter has no way to change it.
- Source: the field is missing from the create / settings schemas in `src/lib/validations/tournament.ts`.

### FINDING-17 — KNOCKOUT_TEAM with double elimination is accepted at creation and refused at generation with a bare 400 (medium)

- Type: KNOCKOUT_TEAM. Spec 06, pinned as S06-2.
- Create → 201; `GET …/rounds/next/readiness` → `{ready:true, blocks:[]}`; `POST …/rounds` and
  `POST …/rounds?manual=1` → 400 with an error text only, no `block`, no way out.
- Expected: refused at create / settings, or an explained block that readiness also reports.
- Source: `src/lib/pairing/round-generation/knockout.ts` `planKnockoutRound`, `manual.ts`. That the form
  offers the option is known (F8).

### FINDING-18 — RR_TEAM silently ignores the "simultaneous" and "Scheveningen" modes the form offers (new, low–medium)

- Type: RR_TEAM. Spec 06, pinned as S06-4.
- The create stores `rrMode: "simultaneous"`, readiness says ready, `POST …/rounds` → 201 with a
  standard schedule. `RR_HOST_REQUIRED` cannot be reached for teams.
- Source: `src/lib/pairing/round-generation/rr-team.ts` knows manual and standard only;
  `src/components/tournament/form/general-rounds-section.tsx` shows the modes for every round-robin type.

### FINDING-19 — Under load, schedule generation and result entry answer 500 from the 5 s transaction timeout (new, medium)

- Types: RR_TEAM, WAM, ROUND_ROBIN schedule generation; SWISS result entry. Specs 06 (S06-5, `test.fixme`,
  load-dependent), 02.
- `POST …/rounds` for an RR_TEAM with 7 teams × 4 boards, and `PATCH …/rounds/:n {results}`, answered
  500 with Prisma P2028 ("expired transaction … 5018 ms") several times while the server was busy.
- Source: rows are written one by one inside one interactive transaction with Prisma's default 5 s
  timeout (`round-generation/plan.ts` `writePlannedRows`, `rr-team.ts` `persistRoundRobinTeamRounds`;
  `results/apply.ts` `applyIndividualResults`; also `markStageActive` and `ensureImplicitStage`). The
  rollback keeps the data consistent, but a slow database turns a normal arbiter action into a server
  error. The specs retry and annotate (`S06-5`, `S03-6`).
- Scale: the real 92-player WAM schedule (138 single-row inserts) failed in about 9 of 20 generations
  while two spec files ran side by side, and never on a quiet server.

### FINDING-20 — Repeating an accepted move after the start enters the person twice in the target (new, high)

- Type: SWISS (move between tournaments of an event). Spec 04, pinned as S04-1.
- `POST /api/tournaments/:A/players/move {destinationTournamentId:B, playerIds:[p], acknowledge:["MOVE_SOURCE_STARTED"]}`
  sent twice (double click, retry after a slow answer). Both answer 200 "copied"; B holds two active rows
  of the person.
- Expected: the second request refused or idempotent.
- Source: `src/app/api/tournaments/[id]/players/move/route.ts`, `src/lib/player-move.ts` —
  `findReactivationCandidate` looks at withdrawn rows in B only; nothing checks that the source row was
  already moved out.

### FINDING-21 — A move into a completed tournament is accepted as a late entry (new, medium)

- Type: SWISS. Spec 04, pinned as S04-2.
- Move with `acknowledge:["MOVE_SOURCE_STARTED"]` and `missedRounds` (BYE in rounds 1 and 2) into a
  COMPLETED tournament → 200. The finished standings gain a player with 2 points who never played; the
  tournament stays COMPLETED.
- Expected: refused, or an explained block saying the target is finished.
- Source: `src/lib/player-move.ts` `planPlayerMove` only knows "started".

### FINDING-22 — A withdrawn player loses bye and forfeit points scored before the withdrawal (new, high)

- Type: SWISS. Spec 04, pinned as S04-4; browser walk, pinned as S-UI-4 (found independently: the
  arbiter enters "0 - 1 ff" in round 1, withdraws the winner after round 2, and the standings page, the
  API standings, the public `standings.json`, the crosstable total and the kiosk all drop the point,
  while the crosstable cell still shows "+"; the standings "after round 1" change after the fact).
- Real data: a U08 player won round 1 by forfeit; after that player is withdrawn (moved out), the U08
  standings show 0 points while the TRF shows 1.0. A late entrant with a full-point bye who is then
  withdrawn shows 0 vs 1 the same way.
- Expected: points from before the withdrawal stay, and all surfaces agree.
- Source: `src/lib/tiebreak/context.ts` (`isUnplayed` + `isActive`; deliberate for rounds after the
  withdrawal, but not limited to them); the TRF writer does not follow it.

### FINDING-23 — The overridable move blocks carry an error text saying the move is impossible (new, low)

- Spec 04, pinned as S04-3. The 409 `MOVE_SOURCE_STARTED` / `MOVE_DEST_STARTED` has the legacy `error`
  "players can no longer be moved" while `block.overridable` is true. Clients that show `error` tell the
  arbiter the opposite of the block.
- Source: `phaseBlock` uses `apiError.moveSourceStarted` / `moveDestStarted`.

### FINDING-24 — After a move into a WAM, readiness says ready while generation answers GROUPS_INCOMPLETE (low)

- Type: WAM. Spec 04, pinned as S04-5. The moved copy has no group; `GET …/rounds/next/readiness` →
  `{ready:true, blocks:[]}`, `POST …/rounds` → 409 `GROUPS_INCOMPLETE`.
- Same class as FINDING-03 and FINDING-09: `explainGenerationBlockers` covers the prelude only
  (`GENERATOR_REFUSALS` in `src/lib/blocks/generation.ts` documents it).

### FINDING-25 — Backup / restore drops player data (new, high)

- Types: all. Spec 08, pinned as S08-1.
- After `POST …/backups/:bid` or `POST …/restore` of the tournament's own backup, all 21 U10 e-mails are
  null. The backup does not carry `email`, `userId`, `klassenstufe`, `pkz` / `dwzIndex`,
  `withdrawnAt` / `withdrawnReason`, consents or fee status; registrations are deleted and not restored.
- Consequences: an undo silently unlinks player profiles, loses the identity the event uses to count a
  person once, and loses school grades.
- Source: `src/lib/backup.ts` `buildBackupJson` / `buildPlayerData`.

### FINDING-26 — Restoring another tournament's backup over a running tournament is accepted without a word (new, low–medium)

- Spec 08, pinned as S08-2.
- `POST /api/tournaments/:U10/restore` with the backup of an unrelated 8-player WAM in SETUP → 200; the
  started, public U10 becomes that WAM. Only the `BEFORE_RESTORE` snapshot gets it back.
- Expected: an explained block naming the other tournament (name, type, players, rounds).
- Source: `src/app/api/tournaments/[id]/restore/route.ts` checks `RESTORE_TEST_COPY_OVER_REAL` only.

### FINDING-27 — Restore and import fail with 500 on larger tournaments: one statement per row inside a 5 s transaction (new, high)

- Types: all. Spec 08, pinned as S08-3 (deterministic: a synthetic 500-player, 15-round backup answers
  500 every time; hit live under load when restoring a 22-player, 4-round snapshot).
- `POST …/restore`, `POST …/backups/:bid`, `POST /api/tournaments/import` → 500 P2028 ("expired
  transaction").
- Source: `src/lib/backup-restore.ts`, `src/app/api/tournaments/import/route.ts` use Prisma's default
  5 s interactive-transaction timeout; the copy route passes `{timeout: 60_000}`. Same root as
  FINDING-19, but here size alone triggers it: the undo of a large event does not work.

### FINDING-28 — WAM: changing a player's group after the schedule silently re-scores both groups (new, high)

- Type: WAM. Spec 03, pinned as S03-2.
- 3 rounds played, `PATCH …/players/:id {group:"A"}` (a group-B player) → 200. Group B's table changes
  (2.5 → 1.5, 2 → 1.5, 1 → 0 for the three others); the moved player shows 0 points and no games in
  group A.
- Expected: an explained block, like `RESORT_SCHEDULE_BOUND` for the starting ranks.
- Source: `src/lib/wam/wam-calculator.ts` builds the groups from each player's current group; the player
  PATCH has no guard once the schedule exists.

### FINDING-29 — WAM: a group of one player answers 500 on preview and generation (new, medium)

- Type: WAM. Spec 03, pinned as S03-1.
- `PATCH …/players/:id {group:"X"}` (a new group of one); readiness lists nothing about it;
  `POST …/rounds?preview=1` and `POST …/rounds` → 500 "Interner Serverfehler".
- Expected: `GROUPS_INCOMPLETE` as an explained block, also in readiness.
- Source: `src/lib/wam/pairing.ts` `generateWamPairings` → `generateRoundRobinSchedule(1)` throws
  ("requires at least 3 players", `src/lib/pairing/round-robin.ts`); only the 2-player group is
  special-cased.

### FINDING-30 — A knockout stage's standings before any result list only half the entrants, all at rank 2 (new, medium)

- Types: SWISS with an appended KNOCKOUT stage; a plain KNOCKOUT also starts with rank-2 rows. Spec 05,
  pinned as S05-1.
- Convert with cut 8, `POST …/rounds` (round PAIRED), `GET …/standings` → 4 rows (the white players),
  rank 2; the black players are missing.
- Source: `src/lib/knockout/ko-standings-core.ts` `calculateKoRanking` / `buildKoEliminationOutcome`, via
  `stages/engines/knockout-stage.ts` `rankStage`.

### FINDING-31 — CONVERT_WAM_GROUPS_UNEVEN states a falsehood after a late withdrawal (new, low)

- Type: WAM. Spec 03, pinned as S03-3.
- All groups played 3 games; one player is withdrawn afterwards; WAM → Swiss answers
  `CONVERT_WAM_GROUPS_UNEVEN` "3 to 4 players … played fewer games". Accepting works.
- Source: `groupSizes()` in `src/app/api/tournaments/[id]/route.ts` counts active players, not games.

### FINDING-32 — WAM: an accepted cross-group game counts as a played round of both groups (new, low)

- Type: WAM. Spec 03, pinned as S03-4.
- After the accepted cross-group game in an extra round, both groups show `completedRounds 4 / 4`,
  although the block says the game counts in no group table.
- Source: the `completedRounds` count in `src/lib/wam/wam-calculator.ts`.

### FINDING-33 — Backup → import drops `Round.wamPhase` (new, low)

- Type: WAM. Spec 03, pinned as S03-5.
- `GET …/export/backup` → `POST /api/tournaments/import` → the imported rounds have `wamPhase: null`
  instead of `GROUP` (a test copy keeps it). The guard `CONVERT_WAM_KNOCKOUT_STARTED` for imported or
  restored tournaments, as the plan describes it, can therefore never fire.
- Source: the rounds mapping in `src/lib/backup.ts`. Same family as FINDING-25.

### FINDING-34 — Round-1 preview on an unrated field is a dead end (low–medium)

- Browser walk, pinned as S-UI-1. The preview dialog says "14 players have no rating … change the rating
  display setting", "Create this round" is disabled, and it offers neither the lottery nor a link, while
  the Generate button next to it opens the lottery dialog. UI face of FINDING-03; previewing the lottery
  is a known leftover of plan Phase 5.
- Source: `src/components/pairing/use-round-preview.ts`, `round-preview-dialog.tsx`.

### FINDING-35 — The player import cannot map a grade-level column (new, medium)

- Browser walk, pinned as S-UI-3. `PLAYER_MAPPABLE_FIELDS` in `src/lib/parsers/csv-parser.ts` has no
  `klassenstufe`; the arbiter of a school tournament edits every player by hand. The target labels
  (`PLAYER_FIELD_LABELS`) are hard-coded English. Together with FINDING-12 the school-tournament grade
  data has no working path.

### FINDING-36 — "Export DWZ" leaves the dashboard for a plain-text 400 page (new, medium)

- Browser walk, pinned as S-UI-7. The overview's button is a plain link to `/api/…/export/dwz`; on a
  validation failure (time control missing, birth year missing for a player) the browser shows the raw
  error text. The TRF button runs a check first; DWZ does not.

### FINDING-37 — Reports page overflows a phone screen by about 400 px (new, medium)

- Browser walk, pinned as S-UI-10. At 375 px the report toolbar buttons do not wrap.

### FINDING-38 — Controls without an accessible name (new, a11y critical)

- Browser walk, pinned as S-UI-9a (axe `button-name` / `label`): the import dialog's column-mapping
  selects, the add sheet's "Sex" select (EN and DE), the overview's public-URL copy button, the reports
  page's report-type select, the restore dialog's file input.

### FINDING-39 — Text below the AA contrast ratio (new, a11y serious)

- Browser walk, pinned as S-UI-9b: the wizard's selected type card subtitle (1.17 : 1), "Draw lots
  anyway" in the lottery dialog (2.77 : 1), the withdrawn player's row in the public standings and the
  kiosk (about 2.2 : 1), muted text on the standings and reports pages (4.2 : 1).

### FINDING-40 — The TRF pre-check warns about FIDE data on tournaments that are not FIDE-rated (new, low)

- Browser walk, pinned as S-UI-11. `export/trf?check=1` (`findTrfMissingData`) ignores `ratedFide`: the
  school tournament gets "15 of 15 players lack data FIDE needs…" before every download.

### FINDING-41 — Stale help texts say "before round 1" for actions that work after the start (new, low)

- Browser walk, pinned as S-UI-5: `tournament.typeChangeViaConvertHint`,
  `arbiterHelp.overview.convertType`, and the Move help ("pre-start only").

### FINDING-42 — Stale or wrong feedback in two places (new, low)

- Browser walk, pinned as S-UI-2 and S-UI-6.
- After Withdraw in the player table the heading "Players 14 active / 14 total" stays until a reload
  (`players/page.tsx` renders it on the server; `refreshPlayers` refreshes the table only).
- When the clipboard write fails, the print dialog's "Copy link" shows an error toast reading
  "Link copied" (`print-confirm-dialog.tsx` `handleCopy`).

### FINDING-43 — Two dialogs do not fit a phone screen (new, low)

- Browser walk, pinned as S-UI-12. At 375 px the player import dialog's footer sticks out 25 px, and
  the German add sheet's "Speichern & Schließen" row is 110 px wider than the sheet (the English one
  fits).

## Known open items confirmed on real data (not re-reported)

- RISK-007: double elimination, winner round 2 after byes pairs seed 2 against seed 7.
- RISK-008: double-elimination standings rank the grand-final loser first (SINGLE_FINAL), places 3 wrong
  (BRACKET_RESET).
- A3 / A4: public `standings.json` and the kiosk table rank a knockout by points, not by the bracket.
- A2: Excel standings / crosstable / progress / player cards and the public `crosstable.json` are refused
  for a knockout.

- RR_TEAM: a member withdrawn after the schedule was built stays seated in the later rounds; a reserve
  cannot be put on a generated forfeit board with the lineup edit (rebuild the match in the editor).
- FINDING-03 also hits team fields with unrated players.


## Observations (design questions, not pinned)

- TRF export of a WAM is refused (400) although the WAM had Elo-rated players.
- The WAM public `crosstable.json` is one 92-player table with global ranks; the WAM standings rank per
  group.
- Withdrawing a player with an open knockout game leaves the game open; no automatic forfeit.
- Accepting `TOURNAMENT_COMPLETED` on a decided bracket answers 200 "Tournament completed"; the stated
  consequence ("reopened, next round drawn") does not happen.
- Knockout tiebreak policy, third-place toggle and grand-final mode stay editable after the start.

- A team whose players are all withdrawn is not paired (readiness says so), but the standings show it
  without a mark; only `Team.active = false` produces `withdrawn: true`.
- In RR_TEAM a withdrawn team still gets the board points of its scheduled bye.
- Knockout standings always carry `eliminatedInRound: null` (`ko-calculator.ts`).
- Concurrency (spec 09): every race between two arbiters — generate / generate, preview commit /
  generate, delete / generate, two results for one game, regenerate / result, result / pairing edit,
  delete / result, force-complete / result, withdraw or reinstate / generate — ended in a consistent
  state with explained refusals and no 5xx, over five rounds each with varied head starts. A foreign
  arbiter got 200 on 8 reads and 403 on 33 mutating routes.

- An accepted `MOVE_DEST_STARTED` is audited on the source only; the target's trail shows the move but no
  override.
- Move refusals for "no event", "another event" and "test copy" are plain 409 `{error}` without a block;
  for a test copy the text ("only tournaments of an event") hides the real reason.
- A moved player's bye in the source's open round stays as a `BYE` row.
- A failed restore leaves a stray `BEFORE_RESTORE` backup; restoring a stored backup is not audited
  (only the upload route is).
- Backups: entering results, a withdrawal and a late entry take no automatic backup; pairing, result
  overrides, pairing edits, force-complete and accepted blocks do.
- An older backup without `unratedHandling` restores to the default policy (the one of FINDING-03).
- The TRF export of a test copy is allowed (known leftover).
- After moving back and forth before the start, the returning player is appended at the end and the old
  starting rank stays a gap (the TRF renumbers).

- `WAM_CROSS_GROUP_GAME` is asked again on every later edit of that round (the whole round is checked).
- WAM group tables count COMPLETED rounds only: one open game in one group hides that round's results
  for all 23 groups.
- WAM → ROUND_ROBIN of 92 players offers a 91-round round robin by hand.
- Deleting a completed, older round is a bare 400, not an explained block.
- The automatic group draw (serpentine) shares 4 of the 138 real group pairs: the real groups were
  seeded by rating bands, which the app cannot draw.
- There is no WAM knockout phase: `wamKoEnabled` is dropped on create (known).


## Side results

- With unrated players sorted to the end, bbpPairings reproduces SwissChess's pairings exactly for
  WJPT U10 (5 of 5 rounds), WJPT U12 (5 of 5), SSGT Kl1-2 (7 of 7) and WJPT U08 rounds 1–2. SSGT Kl3-7
  differs from round 1: its recorded first round is not a standard Dutch pairing.
- The e2e teardown truncates the database of `.env`; `E2E_SKIP_TEARDOWN=1` keeps the data when several
  runs share one database.
