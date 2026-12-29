# QA — explained blocks, why-blocked panel, stuck-round recovery

Feature: Phase 1 of `docs/plans/arbiter-flexibility.md`. Wherever round
generation refuses, the arbiter sees what is blocked and why, and either
accepts the consequence ("Accept and continue") or takes a named way out.

Surfaces:

- `src/components/blocks/readiness-panel.tsx` — above the generate button of
  `PairingsView`, `TeamPairingsView` and `KnockoutView`: "This round will be
  paired as: <system>" (active stage's system) and, when something blocks the
  next round, every reason plus a button per workaround.
- `src/components/blocks/blocked-action-dialog.tsx` — opens on a 409 with a
  `block` (generate, force-complete).
- Team / KO views: reopen button (config permission) and, in the KO view, a
  delete button for the latest non-completed round.
- Settings form, General tab, KNOCKOUT / KNOCKOUT_TEAM with a round: bracket
  format, seeding and games per match disabled with a hint.

Automated: `src/components/blocks/__tests__/blocks-client.test.tsx` (static
render, i18n keys), `pairing-views-dom-pin.test.tsx`,
`tournament-form/general-knockout-lock.test.tsx`; browser:
`e2e/tests/ui/arbiter-flexibility/blocked-action-dialog.spec.ts` (dialog flow,
axe WCAG 2 A/AA on the open dialog), API: `e2e/tests/api/arbiter-flexibility/explained-blocks.spec.ts`.

## Matrix

Viewports: 375 / 768 / 1280. Locales: DE + EN (hand-authored), AR (RTL), ZH (CJK) —
the other 27 are key-parity translations covered by the parity test.

Roles (pairings page of a Swiss tournament whose planned rounds are all played):

- [ ] anonymous — no access (redirect to login)
- [ ] PLAYER without claimed profile — no access
- [ ] PLAYER with claimed profile — no access
- [ ] ARBITER own tournament — panel with reasons; "Next round" enabled; dialog accept works
- [ ] ARBITER not owner (read-only) — panel with reasons, no workaround buttons, no generate button
- [ ] ARBITER OPERATIONS collaborator — panel; force-complete answers 403 (config permission), no reopen button
- [ ] ADMIN — as owner
- [ ] SUPER_ADMIN — as owner

Seven types (owner, 1280 × DE): "paired as" line names the active stage's system;
stuck round → "Complete round by force" → round completed → next round:

- [ ] SWISS
- [ ] ROUND_ROBIN (schedule already generated: class-ii reason, no accept button)
- [ ] WAM (as round robin)
- [ ] KNOCKOUT single elimination (tied 0–0 after forcing → resolver)
- [ ] KNOCKOUT double elimination, single final
- [ ] KNOCKOUT double elimination, bracket reset
- [ ] SWISS_TEAM (reopen button on a completed round)
- [ ] RR_TEAM
- [ ] KNOCKOUT_TEAM (one panel only — the embedded team view shows none)

Layout (owner, blocked dialog open):

- [ ] 375 × DE — dialog fits, workaround buttons wrap, no horizontal scroll
- [ ] 768 × DE
- [ ] 1280 × DE
- [ ] 1280 × EN
- [ ] 1280 × AR (RTL: buttons and panel mirror)
- [ ] 1280 × ZH
- [ ] 375 × AR

Heuristics:

- [ ] dialog: focus lands inside, Esc / Cancel closes, Accept is a real button
- [ ] panel: `<section aria-labelledby>`, links are links, actions are buttons
- [ ] engine failure: raw engine text only inside "Technical detail"
- [ ] print: panel hidden (`print:hidden`)
- [ ] KO settings with a round: three fields disabled, hint names reset / copy, grand-final mode still editable
- [ ] axe: zero WCAG 2 A/AA violations on the open dialog (ui spec)


# QA — rounds made by hand, the team pairing editor, withdrawn teams (Phase 2)

Feature: Phase 2 of `docs/plans/arbiter-flexibility.md`. Whatever stops
automatic generation, the arbiter creates the next round by hand in any of
the seven types, fills it, and the tournament continues automatically.

Surfaces:

- "Pair manually" (`PairingsView`, SWISS / ROUND_ROBIN / WAM) and "Create
  round by hand" (`TeamPairingsView` for SWISS_TEAM / RR_TEAM, `KnockoutView`
  for KNOCKOUT / KNOCKOUT_TEAM) — `data-testid="create-manual-round"`, enabled
  when the readiness answer's `manual.ready` says every block it meets can be
  accepted; a block opens the BlockedActionDialog.
- `pairManually` workaround in the readiness panel and the dialog (all types),
  and as the action of a failed generation's toast.
- `ko-side-picker` (double elimination): winner or loser bracket.
- `match-editor` (`MatchListEditor`): team round (home / away / bye) and
  knockout round of players (bracket order hint). Move up / down / remove,
  add match, save, cancel.
- "Edit team matches" on a PAIRED team round; "Edit pairings" on a PAIRED
  knockout round of players (not a tiebreak sub-round).
- Team list: withdraw (confirm dialog) / reinstate buttons, "(withdrawn)"
  marker; team standings mark withdrawn teams.

Automated: `src/components/pairing/__tests__/match-list-editor.test.tsx`,
`match-editor-logic.test.ts`, `match-editor-api.test.ts`, `round-api.test.ts`,
`pairing-views-dom-pin.test.tsx`; browser:
`e2e/tests/ui/arbiter-flexibility/manual-round.spec.ts` (the three views, the
side picker, axe WCAG 2 A/AA on the dialog, the editor and the picker); API:
`e2e/tests/api/arbiter-flexibility/manual-round-lifecycle.spec.ts`.

## Matrix

Viewports: 375 / 768 / 1280. Locales: DE + EN (hand-authored), AR (RTL), ZH (CJK).

Roles (pairings page, a Swiss round with a game open):

- [ ] anonymous — no access (redirect to login)
- [ ] PLAYER without / with claimed profile — no access
- [ ] ARBITER own tournament — "Pair manually" enabled; the dialog accepts; the editor opens
- [ ] ARBITER not owner (read-only) — no create / edit buttons; the panel explains without buttons
- [ ] ARBITER OPERATIONS collaborator — create and edit work (mutation guard)
- [ ] ADMIN — as owner
- [ ] SUPER_ADMIN — as owner

Seven types (owner, 1280 × DE): automatic generation refused → round by hand →
filled → results → next round automatic:

- [ ] SWISS (bye rows, pair in the editor; next round without rematch)
- [ ] ROUND_ROBIN (extra round after the schedule; two acceptances: completed tournament, schedule)
- [ ] WAM (extra round; a game across groups is explained)
- [ ] KNOCKOUT single elimination (empty bracket round, match editor, slots in editor order)
- [ ] KNOCKOUT double elimination, single final (side picker; loser round by hand)
- [ ] KNOCKOUT double elimination, bracket reset
- [ ] SWISS_TEAM (team editor; short roster warning toast)
- [ ] RR_TEAM (extra round; team editor)
- [ ] KNOCKOUT_TEAM (created in the bracket view, filled in the list view's team editor)

Layout (owner, match editor open):

- [ ] 375 × DE — selects wrap under the match label, buttons stay reachable, no horizontal scroll
- [ ] 768 × DE
- [ ] 1280 × DE
- [ ] 1280 × EN
- [ ] 1280 × AR (RTL: "–" between the sides, arrows still mean up / down)
- [ ] 1280 × ZH
- [ ] 375 × AR

Heuristics:

- [ ] every select has a screen-reader label naming side and match
- [ ] move / remove buttons have aria-labels; save is disabled (with a reason) while a line is incomplete
- [ ] a withdrawn team or player is offered, marked "(withdrawn)", and the save answers the explained block
- [ ] knockout: the hint says the order is the bracket order
- [ ] team list: withdraw asks first; reinstate is one click; the row is dimmed with "(withdrawn)"
- [ ] print: editor and picker are not printed (they only exist while editing)
- [ ] axe: zero WCAG 2 A/AA violations on the dialog, the editor and the side picker (ui spec)


# QA — changing the tournament type mid-event (Phase 3)

Feature: Phase 3 of `docs/plans/arbiter-flexibility.md`. After rounds were
played the arbiter changes the type: played rounds and results are kept,
unplayed rounds are deleted (backup first), the next round is paired by the
new system — or the dialog explains why not and offers the ways out.

Surfaces:

- `src/components/tournament/convert-type-button.tsx` (overview toolbar,
  `data-testid="convert-type-trigger"`): the dialog
  (`convert-type-dialog`) with `convert-after-rounds` (kept / deleted rounds,
  "Rounds in total" or "Players or teams in the knockout stage", what accepting
  does incl. the backup, "The next round will be paired as: …") or
  `convert-blocked` (reason, ways out as links). Confirm is disabled while the
  input is invalid or the change is blocked.
- Round chips (`PairingsView`) and team round tabs: the system of each round
  (`round-pairing-system`) once rounds of more than one system are listed.
- Readiness panel: "This round will be paired as: …" names the new system
  right after an in-place conversion; after an appended knockout stage whose
  cut needs the arbiter, the stage transition block and the stage dialog.
- Delete round: "Delete round" (not "Reset all pairings") for a round made by
  hand after an automatic round robin; deleting a schedule with results opens
  the BlockedActionDialog (DELETE_SCHEDULE_WITH_RESULTS).
- Dashboard standings of a pipeline: the first stage's table with a note
  (`standings-first-stage-only`).

Automated: `src/components/tournament/__tests__/convert-type-logic.test.ts`,
`convert-type-button.test.ts`; browser:
`e2e/tests/ui/arbiter-flexibility/convert-dialog.spec.ts` (Saturday's case
with axe WCAG 2 A/AA on the open dialog, a knockout's explained refusal);
API: `e2e/tests/api/arbiter-flexibility/convert-mid-event.spec.ts` (every
pair × played 0/1/2, Saturday's replay, TRF / Excel, refusals, deletion).

## What happens after rounds were played (per source → target)

| From → to | After played rounds |
|---|---|
| ROUND_ROBIN → SWISS, RR_TEAM → SWISS_TEAM, WAM → SWISS | in place; total rounds asked; Swiss engine over the kept rounds |
| SWISS / WAM → ROUND_ROBIN, SWISS_TEAM → RR_TEAM | in place, round robin by hand; each round pre-filled with pairs that have not met |
| SWISS / ROUND_ROBIN → KNOCKOUT, SWISS_TEAM / RR_TEAM → KNOCKOUT_TEAM | knockout stage appended (cut asked), type stays |
| WAM → KNOCKOUT | refused (WAM ranks inside groups) |
| KNOCKOUT / KNOCKOUT_TEAM → anything, anything → WAM | refused; copy or continue by hand |
| round in progress, pipeline, FIDE mode | refused with the way out |

## Read surfaces checked

Mixed history in place (one stage, rounds of two systems) — all fine:
standings (dashboard, API, public), every registered tiebreak
(`src/lib/tiebreak/__tests__/mixed-history.test.ts`), crosstable and progress
table, TRF (the `092` line names the current type), DWZ, Excel, the Swiss
engine input, pairings view and readiness, public pages and kiosk tables.

Type ≠ active stage (appended knockout stage): standings API, Excel, TRF (per
stage), DWZ, pairings page (view per stage, stage tabs), readiness, public
standings / pairings / crosstable and kiosk tables are stage-aware; the
dashboard standings were fixed (first stage). Fixed afterwards (also for every
Swiss → KO pipeline): the public bracket tab (next to the crosstable) and page,
the event sibling pills, the kiosk KO-bracket view, `bracket.json` and the
`tournament.json` bundle decide on "has a knockout stage"; the dashboard
crosstable / progress reports print one table per score stage. Still unscoped:
the dashboard standings / standings-2col / prize-list reports of a pipeline.

- [ ] Swiss converted to knockout, cut decided: public tabs show Crosstable and
      Bracket; the bracket page draws only the knockout rounds; the kiosk setup
      offers the KO-bracket view; `bracket.json` downloads it
- [ ] Same, transition pending: Bracket tab shows the empty state
- [ ] Reports → crosstable / progress of that tournament: one table for the
      Swiss stage, no bracket games in it

## Matrix

Viewports: 375 / 768 / 1280. Locales: DE + EN (hand-authored), AR (RTL), ZH (CJK).

Roles (overview of a round robin with two rounds played):

- [ ] anonymous — no access (redirect to login)
- [ ] PLAYER without / with claimed profile — no access
- [ ] ARBITER own tournament — the convert button opens the dialog; kept / deleted / total / backup stated; converting works
- [ ] ARBITER not owner (read-only) — no convert button
- [ ] ARBITER OPERATIONS collaborator — converting answers 403 (config permission)
- [ ] ADMIN — as owner
- [ ] SUPER_ADMIN — as owner

Seven types (owner, 1280 × DE), two rounds played, convert to each target:

- [ ] SWISS (→ round robin by hand, → knockout stage, → WAM refused)
- [ ] ROUND_ROBIN (→ Swiss: Saturday's case, → knockout stage, → WAM refused)
- [ ] WAM (→ Swiss, → round robin, → knockout refused)
- [ ] KNOCKOUT single elimination (every target refused, links to copy / pairings)
- [ ] KNOCKOUT double elimination, single final (refused)
- [ ] KNOCKOUT double elimination, bracket reset (refused)
- [ ] SWISS_TEAM (→ team round robin by hand, → team knockout stage)
- [ ] RR_TEAM (→ Swiss team, → team knockout stage)
- [ ] KNOCKOUT_TEAM (refused)

Layout (owner, convert dialog open after rounds):

- [ ] 375 × DE — the kept / deleted list wraps, the number field and its hint stay readable, no horizontal scroll
- [ ] 768 × DE
- [ ] 1280 × DE
- [ ] 1280 × EN
- [ ] 1280 × AR (RTL: the kept / deleted grid mirrors)
- [ ] 1280 × ZH
- [ ] 375 × AR

Heuristics:

- [ ] the number field has a visible label and its hint is linked (`aria-describedby`)
- [ ] an invalid total / cut is announced (`role="alert"`) and the confirm button is disabled
- [ ] a refusal is announced (`role="alert"`); its ways out are links
- [ ] the round chips name the system only for a converted tournament (no noise otherwise)
- [ ] axe: zero WCAG 2 A/AA violations on the open dialog, both states (ui spec)


# QA — late entry and moving players after the start (Phase 4)

Feature: Phase 4 of `docs/plans/arbiter-flexibility.md`. A participant added
after the start gets a choice per missed round (Swiss) or an explanation why
they are not paired (fixed schedule / bracket); a player can be moved to any
sibling of the event, before or after either started.

Surfaces:

- Add-player sheet (`player-form.tsx`, add mode, a round started): GET
  `…/late-entry`; `late-entry-section` — "Missed rounds", a labelled Select
  per completed round (`missed-round-<n>`, zero points preset), the FIDE-mode
  note (`late-entry-fide-note`); `late-entry-notice-LATE_ENTRY_OPEN_ROUND` /
  `…_NOT_PAIRED` (reason, ways out as links) before submit; `late-entry-roster`
  for a player of a team tournament. Both save buttons send `missedRounds`. A
  409 block (FIDE mode) opens the BlockedActionDialog; a notice in the answer
  opens `late-entry-notice-dialog` ("OK" closes it — and the sheet after
  "Save & Close").
- Edit-player sheet (edit mode, a round started): `missed-rounds-editor` —
  "no bye" plus the allowed results per completed round
  (`missed-round-edit-<n>`), a round with a game read-only
  (`missed-round-played-<n>`), `missed-rounds-save` (disabled until a change;
  PUT of the changed rounds only), toast "Missed rounds saved.".
- Add-team / edit-team sheet (`team-form.tsx`): the same for a Swiss team
  (zero points / bye), the notice for RR_TEAM / KNOCKOUT_TEAM.
- Move dialog (`player-move-dialog.tsx`, `player-move-dialog`): every sibling
  of the event, started ones labelled "· started"; a started target shows
  `move-dest-started` and its late entry; MOVE_SOURCE_STARTED /
  MOVE_DEST_STARTED in the BlockedActionDialog (accept resends with the
  acknowledgements so far), MOVE_OPEN_GAME with the pairings link; toast
  "Moved N players to …" and the notice dialog when the answer carries one.
  The move button is no longer disabled because rounds exist.

Automated: `src/components/tournament/__tests__/late-entry-client.test.tsx`,
`late-entry-team-form.test.ts`, `player-move-client.test.tsx`,
`player-table-logic.test.ts`, `player-table-dom-pin.test.tsx`; browser:
`e2e/tests/ui/arbiter-flexibility/late-entry-and-move.spec.ts` (each
missed-round choice, the edit sheet, open-round and round-robin notices, the
add-team notice, the three move blocks; axe WCAG 2 A/AA on the section, the
editor, the notices, the notice dialog, the move dialog and the block
dialog).

## Matrix

Viewports: 375 / 768 / 1280. Locales: DE + EN (hand-authored), AR (RTL), ZH (CJK).

Roles (players page of a Swiss tournament with round 1 completed, in an event):

- [ ] anonymous — no access (redirect to login)
- [ ] PLAYER without / with claimed profile — no access
- [ ] ARBITER own tournament — add sheet shows the section; move dialog offers every sibling; blocks accept
- [ ] ARBITER not owner (read-only) — no add / edit / move buttons
- [ ] ARBITER OPERATIONS collaborator — adding and editing missed rounds work (mutation guard)
- [ ] ADMIN — as owner
- [ ] SUPER_ADMIN — as owner

Seven types (owner, 1280 × DE), round 1 completed, add a participant:

- [ ] SWISS (section with 0 / ½ / 1; FIDE mode: only 0 and the requested-bye value, note shown)
- [ ] ROUND_ROBIN (not-paired notice before submit; links: create round by hand, convert to Swiss)
- [ ] WAM (as round robin)
- [ ] KNOCKOUT single elimination (notice; round 1 still paired: "place into a free bye slot" link)
- [ ] KNOCKOUT double elimination, single final (notice)
- [ ] KNOCKOUT double elimination, bracket reset (notice)
- [ ] SWISS_TEAM (add team: zero / bye per round; add player: roster hint)
- [ ] RR_TEAM (add team: notice; add player: roster hint)
- [ ] KNOCKOUT_TEAM (add team: notice; add player: roster hint)

Move (owner, 1280 × DE): source started / target started / both / an open game:

- [ ] source started → withdraw-and-copy explained, accept, source row withdrawn ("moved to …")
- [ ] target started → "· started", missed rounds chosen, accept, bye rows in the target
- [ ] both started → one acceptance (MOVE_SOURCE_STARTED), missed rounds chosen for the target
- [ ] open game → no accept, the pairings link
- [ ] moving back → the withdrawn row is reactivated

Layout (owner, add sheet with three completed rounds; move dialog with a started target):

- [ ] 375 × DE — label and Select side by side, no horizontal scroll; notice links wrap
- [ ] 768 × DE
- [ ] 1280 × DE
- [ ] 1280 × EN
- [ ] 1280 × AR (RTL: label / Select grid mirrors)
- [ ] 1280 × ZH
- [ ] 375 × AR

Heuristics:

- [ ] every missed-round Select has a visible label ("Round n")
- [ ] the notice is a `role="note"`; its ways out are links
- [ ] the notice after an add is a dialog with "OK", never only a toast
- [ ] edit sheet: a played round is text, not a disabled control; save waits for a change
- [ ] axe: zero WCAG 2 A/AA violations (ui spec)


## Delete vs withdraw, and the other explained refusals (Phase 4 sweep)

Surfaces: the player table keeps "delete" and "delete all" after the start;
the team table's delete; a refused delete opens the BlockedActionDialog with
"withdraw instead" (player / all players / team), which withdraws. Pairing
editor: a withdrawn player answers PLAYER_WITHDRAWN (accept reinstates).
Resort dialog / team sort (round robin, WAM, knockout after the start),
check-in "mark absent" after a played round, the exclusion dialog (offered
only for Swiss and a round robin in manual mode; a started round explained),
the team view's lineup swap on a board with a result: each shows its block.

Automated: `src/components/tournament/__tests__/delete-after-start.test.ts`,
`player-table-dom-pin.test.tsx`, `check-in-api.test.ts`, `resort-actions.test.ts`,
`src/components/pairing/__tests__/exclusion-dialog.test.ts`, `round-api.test.ts`;
browser: `e2e/tests/ui/arbiter-flexibility/late-entry-and-move.spec.ts`;
API: `e2e/tests/api/arbiter-flexibility/player-lifecycle-matrix.spec.ts`,
`late-entry-and-move.spec.ts`.

- [ ] SWISS, round 1 played: delete a player who played → dialog explains, "withdraw instead" withdraws, the row is dimmed
- [ ] SWISS: delete a late entrant without games after the start → deleted
- [ ] SWISS: "delete all" after round 1 → dialog, "withdraw everyone instead"
- [ ] SWISS_TEAM: delete a team that played → dialog, "withdraw the team instead"
- [ ] pairing editor: a withdrawn player kept on a board → dialog, accept reinstates
- [ ] ROUND_ROBIN after round 1: resort → explained, links to pairings / copy
- [ ] check-in after round 1: mark absent → explained
- [ ] exclusion dialog: not offered for WAM / automatic round robin; a completed round explained
- [ ] team view: swap a player onto a board with a result → explained, board restored
- [ ] 375 × DE and 1280 × AR: the dialog's buttons wrap / mirror
- [ ] axe: zero WCAG 2 A/AA violations on the open dialog (ui spec)

Double counting of one person with two rows in one event (after a post-start
move): profile tournament count and history ("Moved to …"), `/me`, event hub
participants, leaderboards' events, badges, arbiter stats — see the plan's
Phase 4 notes.

- [ ] profile of a moved player: tournaments counted once per event, A listed with "Moved to B" and its games
- [ ] `/me`: A not offered as an active portal; totals count the event once
- [ ] event hub: participant total unchanged by a move


# QA — pairing preview (Phase 5)

Feature: Phase 5 of `docs/plans/arbiter-flexibility.md`. Before creating a
round the arbiter sees exactly what it will be — nothing is written — and then
creates exactly that, or closes the dialog with nothing changed.

Surfaces:

- "Preview next round" (`preview-next-round`) beside the generate button:
  PairingsView (round selector and the empty state; not for an automatic round
  robin with rounds, which has no next round), TeamPairingsView (not inside
  KnockoutView's embedded team view), KnockoutView. Hidden for read-only
  viewers, generation suppressed and a stage action; disabled where generate is.
- Preview dialog (`round-preview-dialog`): title "Preview of round n" /
  "Preview of rounds a–b"; "This round will be paired as: …"
  (`round-preview-paired-as`); open blocks (`round-preview-block-<CODE>`:
  reason, consequence, the view's ways out, "Accept and preview" for an
  acceptable one); a plain refusal (`round-preview-refusal`, `role="alert"`);
  accepted blocks ("Creating it will also: …", `round-preview-accepted`); a
  decided bracket (`round-preview-outcome`, button "Complete"); the round as
  the pairings table shows it (read-only, points before the round, byes
  counted in `round-preview-byes`), team matches as cards with their boards
  (`round-preview-matches`), a schedule paged (`round-preview-prev` /
  `-next`, "Round n (i of k)"), a round made by hand shown as empty
  (`round-preview-empty`). Footer: Close, Preview again, "Create this round" /
  "Create these k rounds" (`round-preview-commit`, enabled only with a plan).
- Commit: the view's own generate handler with the preview's hash and token —
  the new round is selected as after "generate"; PREVIEW_STALE opens the
  view's BlockedActionDialog with "Preview again" (reopens the preview).

Automated: `src/components/pairing/__tests__/round-preview.test.tsx` (logic,
static body: individual, team, schedule, blocks, outcome, refusal),
`round-api.test.ts` (previewRound / commit request pins),
`pairing-views-dom-pin.test.tsx` (the button in every editable cell);
server: `src/app/api/tournaments/[id]/rounds/__tests__/preview-route.test.ts`,
`pairing-preview.integration.test.ts`, `generation-characterization.integration.test.ts`,
`src/lib/pairing/round-generation/__tests__/preview-hash.test.ts`; HTTP:
`e2e/tests/api/arbiter-flexibility/pairing-preview.spec.ts` (all seven types,
knockout ×3); browser: `e2e/tests/ui/arbiter-flexibility/pairing-preview.spec.ts`
(SWISS, ROUND_ROBIN schedule, SWISS_TEAM, KNOCKOUT; create and the stale flow;
axe WCAG 2 A/AA on the preview and the stale block dialog).

## Matrix

Viewports: 375 / 768 / 1280. Locales: DE + EN (hand-authored), AR (RTL), ZH (CJK).

Roles (pairings page of a Swiss tournament before round 2):

- [ ] anonymous — no access (redirect to login)
- [ ] PLAYER without / with claimed profile — no access
- [ ] ARBITER own tournament — button shown; preview, accept, create, preview again
- [ ] ARBITER not owner (read-only) — no preview button (the preview is a POST under the mutation guard)
- [ ] ARBITER OPERATIONS collaborator — preview and create work
- [ ] ADMIN — as owner
- [ ] SUPER_ADMIN — as owner

Seven types (owner, 1280 × DE): preview, compare with the created round:

- [ ] SWISS (round 1; round 2 after results; a bye; points before the round)
- [ ] ROUND_ROBIN (whole schedule, paged; "Create these k rounds")
- [ ] WAM (whole group phase, group headers)
- [ ] KNOCKOUT single elimination (round 1 with byes; the next round; a decided bracket → "Complete")
- [ ] KNOCKOUT double elimination, single final (winner + loser rounds)
- [ ] KNOCKOUT double elimination, bracket reset (the reset round)
- [ ] SWISS_TEAM (match cards with boards, team bye)
- [ ] RR_TEAM (schedule of matches, paged)
- [ ] KNOCKOUT_TEAM (bracket matches with boards, a bye)

Blocks and staleness (owner, 1280 × DE):

- [ ] round limit reached + completed tournament: both reported; "Accept and preview" twice; the round shows; create works
- [ ] previous round incomplete: reported with "enter results" / "force-complete" / "pair manually"
- [ ] no legal pairing (forbidden pair): ENGINE_FAILED with "pair manually" / "try the other engine"
- [ ] a tied knockout match: KO_MATCH_TIED with "resolve tied match"
- [ ] a player added / a result changed / a setting changed after the preview → "Create" opens the stale block; "Preview again" shows the new round
- [ ] Close → nothing created (round list unchanged, no backup, no audit entry)

Layout (owner, a Swiss round of 20 boards; a team round of 6 matches):

- [ ] 375 × DE — dialog scrolls inside (max 90vh), table scrolls horizontally, footer buttons wrap
- [ ] 768 × DE
- [ ] 1280 × DE
- [ ] 1280 × EN
- [ ] 1280 × AR (RTL: table and footer mirror)
- [ ] 1280 × ZH
- [ ] 375 × AR

Heuristics:

- [ ] the dialog has a title and a description; focus starts in the dialog, Esc closes it
- [ ] loading is announced (`role="status"`), a failure is an alert
- [ ] no result control in the preview table (read-only)
- [ ] "Create this round" disabled while loading and while blocked
- [ ] axe: zero WCAG 2 A/AA violations (ui spec)

# QA — test copy with random results (Phase 6)

Feature: Phase 6 of `docs/plans/arbiter-flexibility.md`. The arbiter copies a
real tournament into a clearly marked test copy (optionally with its rounds
and results), fills rounds with random results in one click and watches
pairing, standings and conversion behave — nothing reaches the real
tournament or anything public.

Surfaces:

- Overview → "Duplicate" (`duplicate-tournament`) opens the dialog
  (`duplicate-dialog`): "Normal copy" / "Test copy" (radios
  `duplicate-mode-copy` / `-test`), "Include rounds and results"
  (`duplicate-with-rounds`, enabled only for a test copy, checked when the
  tournament has rounds), "Create copy" / "Create test copy"
  (`duplicate-confirm`). A normal copy lands in its settings, a test copy on
  its pairings. `?duplicate=test|copy` opens the dialog (the blocks' links).
- TEST banner (`test-copy-banner`, `role="note"`) on every dashboard page of
  a test copy, above the hero: "TEST COPY", what it means, "Original: <name>"
  (`test-copy-original-link`) or "The original tournament no longer exists".
- "Fill with random results" (`fill-random-round`) in PairingsView (beside
  the round toolbar), TeamPairingsView (toolbar, also the team bracket's
  embedded view) and KnockoutView (individual): only on a test copy, a
  PAIRED / IN_PROGRESS round, not read-only. Dialog (`fill-random-dialog`):
  draws (%), seed (optional), "Also replace results that were already
  entered", the knockout hint; "Fill round" (`fill-random-confirm`); toast
  "Round n: k games filled (seed s)".
- Dashboard tournament lists: a "TEST" text badge next to a test copy.
- Settings form of a test copy: the visibility control disabled with the reason.
- Overview of a test copy: the DWZ export button disabled with the reason.
- Explained blocks (BlockedActionDialog / API): FILL_RANDOM_NOT_TEST_COPY,
  TEST_COPY_NOT_PUBLIC, TEST_COPY_RATING_EXPORT, COPY_ROUNDS_NEEDS_TEST.

Automated: `src/lib/test-copy/__tests__/` (copy/blank table vs Prisma's
columns, block definitions incl. every acknowledgement spelling),
`src/lib/simulation/__tests__/` (determinism, rates, rating awareness,
knockout and team knockout tie avoidance), route tests
`copy/__tests__/copy-test-options.test.ts` and
`rounds/[roundNumber]/fill-random/__tests__/fill-random.test.ts` (every
override alias on a real tournament), the sweep's tests (public filter,
profiles, mails, exports, settings PUT, event attach, restore, list badge),
`src/components/pairing/__tests__/fill-random.test.ts` (request pins, gates);
real DB: `copy/__tests__/test-copy.integration.test.ts` (every generator
scenario: same rows, same next-round preview, original byte-for-byte
unchanged after copying and after playing the copy out; fill-random vs result
entry both orders; backup import / restore); HTTP:
`e2e/tests/api/arbiter-flexibility/test-copy.spec.ts` (all seven types,
knockout ×3, RR → Swiss on a copy); browser:
`e2e/tests/ui/arbiter-flexibility/test-copy.spec.ts` (dialog, banner, fill
button in the three views; axe WCAG 2 A/AA on the dialogs and the banner).

## Matrix

Viewports: 375 / 768 / 1280. Locales: DE + EN (hand-authored), AR (RTL), ZH (CJK).

Roles (overview and pairings page of a Swiss tournament after round 1, and its test copy):

- [ ] anonymous — no access; the copy's public / kiosk URLs show "not found" (no name in the title)
- [ ] PLAYER without / with claimed profile — no access; the copy never appears in the profile or `/me`
- [ ] ARBITER own tournament — Duplicate dialog, test copy with rounds, banner, fill button
- [ ] ARBITER not owner (read-only) — no Duplicate button; on someone's test copy: banner, no fill button
- [ ] ARBITER OPERATIONS collaborator — fill button works on a test copy (result entry level)
- [ ] ADMIN — as owner; admin "all" list shows the TEST badge
- [ ] SUPER_ADMIN — as owner

Seven types (owner, 1280 × DE): test copy with rounds → fill → next round → … → standings:

- [ ] SWISS (withdrawn player and a late entrant's bye travel with the copy)
- [ ] ROUND_ROBIN (the whole schedule filled round by round)
- [ ] WAM (group phase)
- [ ] KNOCKOUT single elimination (no tied match; the bracket advances)
- [ ] KNOCKOUT double elimination, single final
- [ ] KNOCKOUT double elimination, bracket reset
- [ ] SWISS_TEAM (every board filled, match score from the boards)
- [ ] RR_TEAM
- [ ] KNOCKOUT_TEAM (button in the embedded team view; no level match)

Real tournament (owner): no fill button anywhere; `POST …/fill-random` (any
acknowledgement, `?ack=`, `force=1`, `breakGlass`) answers FILL_RANDOM_NOT_TEST_COPY
with "Create a test copy".

- [ ] the original is unchanged after copying and after the copy was played out
- [ ] the original's activity log shows one "copied" entry

Never public (test copy):

- [ ] settings: visibility locked with the reason; saving keeps DRAFT
- [ ] PUT visibility PUBLISHED / attach to an event → TEST_COPY_NOT_PUBLIC with "Copy it as a normal tournament"
- [ ] DWZ export / FIDE rating report → TEST_COPY_RATING_EXPORT with "Open the original tournament"
- [ ] TRF / Excel / reports still open in the dashboard
- [ ] landing, archive, event hub, leaderboards, arbiter page, RSS / ICS: not listed
- [ ] no mail on round published / tournament completed / reminders / registration decisions

Layout:

- [ ] 375 × DE — banner wraps, no horizontal scroll; dialogs fit
- [ ] 768 × DE
- [ ] 1280 × DE / EN
- [ ] AR (RTL) — banner and dialogs mirrored
- [ ] ZH — banner text wraps

Accessibility:

- [ ] banner: text label "TEST COPY" (not colour only), contrast ≥ 4.5:1 (warn background, inverse text)
- [ ] dialogs: title + description, radios in a fieldset with a legend, inputs labelled, hints via `aria-describedby`
- [ ] focus starts in the dialog, Esc closes it
- [ ] axe: zero WCAG 2 A/AA violations (ui spec)

# QA — final review fixes

Plan: `docs/plans/arbiter-flexibility.md`, "Final review fixes" (findings 1–17). Automated: the unit / route tests, the real-DB integration files named in the plan, e2e api `type-stage-mismatch`, `settings-and-convert-blocks`, `generation-reliability`, `late-entry-and-move`, `restore-test-copy`, ui `convert-dialog`, `in-progress-edit`, `late-entry-and-move`, `restore-test-copy` (axe on the new dialogs and markers).

## Round creation (findings 1, 3, 6, 7, 10, 11)

- [ ] Round robin, two rounds played, then `UPDATE "Tournament" SET type='SWISS'`: the pairings panel shows STAGE_TYPE_MISMATCH naming Swiss and Round Robin; "Create round by hand" is still offered
- [ ] Its workaround link opens the overview's convert dialog on Swiss with the mismatch note; it keeps rounds 1–2, deletes the rest of the schedule, asks the total; confirm → round 3 is a Swiss pairing without a rematch
- [ ] Same state, convert to Round Robin instead: every round kept, only the type changes
- [ ] Two tabs on the pairings page, "Generate next round" in both at once (Swiss, team, KO): one round; the other tab shows "round already created" with "Reload the rounds", which shows the round
- [ ] Completed Swiss where the remaining players already met: accept "reopen" and "one more round" → ENGINE_FAILED dialog; the tournament is still completed, the round count unchanged
- [ ] FIDE-mode Swiss with an unsorted list: Generate → the sort dialog; the readiness panel shows the FIDE block with "Open the participant list"
- [ ] Unrated lottery outside Swiss round 1 (API / MCP): explained 409 with "Generate without the draw"
- [ ] Swiss → Swiss pipeline after the cut: the panel shows the stage block with "create round by hand" enabled; the round by hand lists only the qualified players; editor, results and stage standings work; Regenerate is refused with an explanation
- [ ] KO tournament after round 1: settings PUT with another games-per-match → KO_BRACKET_LOCKED; its reset link opens the settings on the "Other" tab
- [ ] Swiss settings save with `rounds` below an existing round → BlockedActionDialog, not a toast
- [ ] FIDE-mode Swiss before round 1, convert to Round Robin: the dialog asks to revoke FIDE mode; accepting converts, FIDE mode shows REVOKED
- [ ] SWISS_TO_KO pipeline before round 1: "Change type" offered; confirming asks to replace the stage plan; accepting leaves one stage of the new type

## Editing and regenerating rounds (findings 2, 5, 8, 9)

- [ ] Swiss: round made by hand, two boards paired, one result entered → "Edit Pairings" opens; the game with a result shows a lock and the hint; its players cannot be selected or removed; two players still on bye rows are paired and saved; the result is kept
- [ ] Same round: delete / re-pair the locked game through the API or MCP → 409 `PAIRING_HAS_RESULT` with "Enter results"
- [ ] Swiss team: a board result in match 1 → "Edit matches" shows match 1 locked; add a match and save; match 1's boards are unchanged
- [ ] Knockout: an IN_PROGRESS bracket round → the match editor opens; a decided match is locked; a new match gets the next slot
- [ ] An edit that removes the last game without a result → the round turns COMPLETED (final round: the tournament completes)
- [ ] Round 2 unfinished, round 3 by hand, "Pair the rest automatically" / Regenerate → no rematch with round 2
- [ ] Regenerate a round with pairings made by hand via `?ack=REGENERATE_HAND_MADE_ROUND` → accepted and audited; `?ack=` also works on the pairings / team-pairings PATCH, player, registration and move routes
- [ ] Swiss → knockout stage with `koGamesPerMatch` 3: 2–0 completes the round; force-complete leaves game 3 unplayed

## Team matches (findings 4, 12)

- [ ] SWISS_TEAM: generate twice; the round GET, public pairings, kiosk, Excel pairings sheet and DWZ export list the matches in the same order; reloading never reorders them
- [ ] Team pairing editor: delete match 1 of 3 → the others become 1, 2; edit match 2 → it stays second; add a match → last; a KNOCKOUT_TEAM round is listed in slot order
- [ ] Restore a backup taken before this release: the team rounds keep the order of the file
- [ ] SWISS_TEAM with 4 boards, one member of team X withdrawn, no reserve: the readiness panel names X under "Before you generate the next round" with links to the team and participant lists; the round can be generated; X is paired, board 4 shows "—" on X's side and the forfeit result; the match starts 0:1 against X; entering only the played boards completes the round; the standings count the forfeit
- [ ] Same for RR_TEAM (standard, and the manual pre-fill after a conversion) and KNOCKOUT_TEAM (the team keeps its slot)
- [ ] Round under way with such a match: "Edit matches" does not lock it for its forfeit board alone; reinstate the member, rebuild the match → board 4 is a real game
- [ ] A Swiss team with every member withdrawn: named under "no active player", not paired, the round is generated
- [ ] Public pairings of such a round: the forfeited board shows "+:−" / "−:+", not BYE; a real team bye still shows BYE

## Player moves (findings 13–15)

- [ ] Both started, player moved A → B; move them back B → A in the dialog with the default missed rounds: the block says they return to their withdrawn entry with its games; accept → A shows one active row with its round-1 game, no bye
- [ ] Only the target started (A started, B not; A → B, then B → A): MOVE_DEST_STARTED names the return; after accepting, B no longer lists the player (nor their registration) and A has exactly one active row
- [ ] After a move A → B, "Activate all" in A: the toast names the moved player with B; they stay withdrawn; ordinary withdrawn players come back
- [ ] Reactivate the moved player's row in A: PLAYER_ACTIVE_ELSEWHERE names B, "Move … back … instead" opens B's player list; Accept reinstates (backup in the list, BLOCK_OVERRIDDEN in the audit log)
- [ ] Pairing editor: seating that withdrawn player asks PLAYER_WITHDRAWN, then PLAYER_ACTIVE_ELSEWHERE

## Restore and reports (findings 16, 17)

- [ ] Overview of a real tournament → Restore Backup → upload a test copy's backup → the block dialog explains, no Accept button; "Import the backup as a new tournament" opens a new tournament with the TEST banner; the original is unchanged
- [ ] Backups page of a real tournament with a stored test-copy backup → restore → the same block; the import works
- [ ] Restore an uploaded backup with auto-backups off → the backup list shows "Before Restore"; restoring it undoes the restore; the confirmation text says so
- [ ] Swiss converted to knockout, bracket running → Reports → Prize list: the Swiss table with "Preliminary: ranking of stage …"
- [ ] After the final → Prize list: the bracket winner first, "Prizes follow the final ranking of all 2 stages", "—" for bracket places
- [ ] Single-stage tournament → Prize list unchanged, no note

Layout / locales / accessibility (new dialogs, notices, lock markers):

- [ ] 375 / 768 / 1280 × DE; 1280 × EN — the readiness notices, lock markers and block dialogs wrap, no horizontal scroll
- [ ] AR (RTL) mirrored; ZH wraps
- [ ] lock marker has a text label (not colour only); notices are text with links; dialogs have a title and description; axe: zero WCAG 2 A/AA violations (ui specs)
