# QA matrix — Multi-stage transition UX (arbiter, Phase 9)

Per `src/components/CLAUDE.md`'s UI/UX QA harness. Covers the three surfaces
Phase 9 adds to `/tournaments/[id]/pairings`:

- `src/components/tournament/stage-stepper.tsx` — the pipeline header, plus the
  "Stufe wiedereröffnen" affordance and its confirm dialog;
- `src/components/tournament/stage-transition-dialog.tsx` — the close CTA
  ("Stufe abschließen → Aufstieg prüfen") and the qualifier dialog;
- `src/components/tournament/stage-transition-model.ts` — the pure model both
  render over.

> **Status of the browser half: not verified yet — carried into Phase 12.**
> Everything under "Automated coverage" is green today and gates merge.
> The cells left unticked need a real browser (axe-core, three viewports,
> dark/light, RTL/CJK) and are the Phase-12 docs+QA sweep's work, exactly like the
> remaining cells of `docs/qa/multi-stage-builder.md`.
>
> **Phase 12 close-out (docs/QA pass, no new browser session run).** Reconfirmed
> at commit `73a12af3`: 10,671 unit tests green, 30/30 stage API e2e tests green
> across the five specs under `e2e/tests/api/tournaments/` (`stages.spec.ts`,
> `stage-transition.spec.ts`, `stage-groups.spec.ts`,
> `stage-cut-tie-policies.spec.ts`, `stage-placement.spec.ts`). The RSC blocker
> that 500'd every multi-stage public/dashboard page (`buildStageTabs` was
> `'use client'` but called from four Server Components) is fixed — moved to
> the server-safe `src/lib/stages/stage-tabs-model.ts` — and that fix is what
> the automated suites above exercise indirectly (the affected pages render at
> all again). **Every row and checkbox below this note that was already `[ ]`
> is STILL `[ ]`: this docs pass did not open a browser.** Do not read the
> reconfirmed automated numbers as coverage for the unticked
> roles×viewports / locales / a11y / theme / functional-checklist rows —
> those remain genuinely outstanding manual work.

## Automated coverage that exists today

| Check | Where |
| ----- | ----- |
| Single-stage tournament renders NO stepper (zero DOM change) | `src/components/tournament/__tests__/stage-transition-render.test.tsx` |
| Single-stage tournament triggers no engine call / name map (zero extra query) | `src/lib/stages/__tests__/manage-surface.test.ts` |
| Stepper: index order, `aria-current="step"` on exactly one cell, playoff badge, round counts | `stage-transition-render.test.tsx` |
| Stepper: reopen offered only on a COMPLETED stage with an unplayed tail, never read-only | `stage-transition-model.test.ts` + `stage-transition-render.test.tsx` |
| CTA replaces the round-generation control in all three views (`stageAction`) | `src/components/pairing/__tests__/read-only-gating.test.ts` + `e2e/tests/ui/tournaments/multi-stage.spec.ts` |
| Dialog render matrix: loading / error / TIEBREAK / PLAYOFF / ALL_ADVANCE / override / mandatory override | `stage-transition-render.test.tsx` |
| Cut line: one per group, never split by a withdrawal or an override gap | `stage-transition-model.test.ts` |
| Tie-at-cut rows highlighted, deciding tiebreak named on the line | both render + model tests |
| Withdrawn rows marked, `withdrawnSkipped` reported | both render + model tests |
| Seeding list + bracket pairs = the engine's own `standardBracketSeeding` | `stage-transition-model.test.ts` |
| ALL_ADVANCE: enlarged bracket, byes to the top seeds | `stage-transition-model.test.ts` |
| PLAYOFF: "Stichkampf-Stufe wird eingefügt", seats, participants, system | `stage-transition-render.test.tsx` |
| Override count check against `expectedQualifierCount` (incl. per-group totals) | `stage-transition-model.test.ts` |
| 409 classification: STALE_PREVIEW / STAGE_STATE_CHANGED / TRANSITION_CONFLICT → refetch; ARBITER_MUST_RESOLVE / MULTIPLE_PLAYOFFS_REQUIRED / TEAM_PLAYOFF_UNSUPPORTED → mandatory override; INVALID_OVERRIDES → stay; rest → fatal | `stage-transition-model.test.ts` |
| The three override 409s carry ranking + rule + stage names + `previewHash` | `src/app/api/tournaments/[id]/stages/[stageId]/__tests__/transition-routes.test.ts` |
| Launcher wiring: previewHash sent, overrides only in override mode, confirm gate, toast + refresh, no `alert()` | `stage-transition-render.test.tsx` (source block) |
| Structural a11y sweep (duplicate `id`, orphan `for`/`aria-labelledby`, unnamed controls, `colSpan` = header count) | `stage-transition-render.test.tsx` |
| Full happy path in a browser: qualifier → CTA → dialog → cut line → confirm → bracket round + stepper advanced | `e2e/tests/ui/tournaments/multi-stage.spec.ts` |
| API contract for close / reopen / stale / playoff / reopen-blocked | `e2e/tests/api/tournaments/stage-transition.spec.ts`, `stage-cut-tie-policies.spec.ts` |
| 31-locale key parity for the ~50 new `stages.stepper.*` / `stages.transition.*` keys | `src/i18n/__tests__/translations.test.ts` |

## Roles × viewports (browser)

`/tournaments/[id]/pairings` is already behind the dashboard layout's access
check. A **foreign ARBITER** (`readOnly: true`) must see the stepper — it is a
read affordance — but neither the reopen button nor the close CTA.

| Role | 375px | 768px | 1280px |
| ---- | ----- | ----- | ------ |
| anonymous (redirect to /login) | [ ] | [ ] | [ ] |
| PLAYER (redirect) | [ ] | [ ] | [ ] |
| ARBITER — owner (stepper + CTA + reopen) | [ ] | [ ] | [ ] |
| ARBITER — foreign (stepper only, no CTA, no reopen) | [ ] | [ ] | [ ] |
| Collaborator OPERATIONS (stepper + CTA) | [ ] | [ ] | [ ] |
| ADMIN | [ ] | [ ] | [ ] |
| SUPER_ADMIN | [ ] | [ ] | [ ] |

## Locales (browser)

Spot-check DE (default), EN, `ar` (RTL) and `zh` (CJK); the other 27 are covered
by the parity test.

| Locale | Stepper wraps | Dialog table readable | Policy help fits | Cut-line label fits |
| ------ | ------------- | --------------------- | ---------------- | ------------------- |
| de | [ ] | [ ] | [ ] | [ ] |
| en | [ ] | [ ] | [ ] | [ ] |
| ar (RTL) | [ ] | [ ] | [ ] | [ ] |
| zh | [ ] | [ ] | [ ] | [ ] |

## a11y (browser)

- [ ] axe-core: zero WCAG 2 A/AA violations on the pairings page with the stepper, at 375 / 768 / 1280
- [ ] axe-core: zero violations with the transition dialog OPEN (focus trap, `aria-modal`, labelled title/description)
- [ ] axe-core: zero violations with the reopen confirm dialog open
- [ ] Keyboard only: Tab reaches the CTA, Enter opens the dialog, Tab cycles inside it, Esc closes
- [ ] Keyboard only: every per-row qualify/unqualify toggle is reachable and its `aria-pressed` state is announced
- [ ] `focus-visible` ring on the CTA, the reopen button and every row toggle
- [ ] Screen reader: the stepper is announced as a navigation list, the current stage as "current step"
- [ ] Contrast ≥ 4.5:1 for the amber tie rows and ≥ 3:1 for the accent cut line, in both themes
- [ ] `motion-reduce`: no spinner animation on the confirm button

## Theme (browser)

- [ ] Light: cut line, amber tie rows, `bg-panel warn` playoff block and the muted eliminated rows are all legible
- [ ] Dark: same — the `--bg-*` palette is light-only today, so check the dialog does not invert into unreadable text
- [ ] The stepper's "current" pill is distinguishable from the others without relying on colour alone (border + icon)

## Functional checklist (browser)

Stepper

- [ ] Single-stage (classic) tournament: no stepper anywhere on the page
- [ ] Swiss→KO: two cells, index order, the played stage marked current
- [ ] An inserted Stichkampf appears as a third cell with the "Stichkampf" badge, between the two
- [ ] Round counts update after each round
- [ ] Horizontal overflow scrolls at 375px instead of pushing the page wide
- [ ] `print:hidden` — the stepper does not appear in the print view

Close CTA

- [ ] While the qualifier still has rounds: normal "Nächste Runde" button, no CTA, no hint banner
- [ ] Qualifier finished: the CTA and the amber hint replace the generation button
- [ ] Pressing "Nächste Runde" is impossible (it is gone) — and the API's `STAGE_TRANSITION_PENDING` is unreachable from the UI
- [ ] Foreign arbiter: no CTA, no hint
- [ ] Team pipeline (SWISS_TEAM→KNOCKOUT_TEAM): the CTA replaces the team view's generate button
- [ ] KO→PLACEMENT pipeline: the CTA replaces the bracket view's generate button

Transition dialog

- [ ] Opens with a "wird berechnet" state, then the table
- [ ] Cut line sits under the last qualifier, labelled "Schnittkante"
- [ ] TIEBREAK with an actual tie: amber rows + "Feinwertung <name> entscheidet"
- [ ] Withdrawn player above the cut: marked "zurückgezogen", not a qualifier, and the skip note appears
- [ ] Grouped RR predecessor: one cut line per group, each labelled with its group
- [ ] Seeding list reads 1..k with the entry rank in brackets
- [ ] Bracket preview reads "1. X – 8. Y", byes named "Freilos"
- [ ] ALL_ADVANCE 5-into-8: enlarged notice + three byes
- [ ] PLAYOFF: "Stichkampf-Stufe wird eingefügt", the participants and the disputed seats
- [ ] Round-robin next stage: seeding list but NO bracket preview
- [ ] Confirm → toast, dialog closes, page refreshes, next stage ready
- [ ] PLAYOFF confirm → toast names the Stichkampf and the stepper gains its cell

Manual override

- [ ] Toggling "Aufsteiger manuell festlegen" adds the per-row buttons and the counter
- [ ] The counter turns red and the confirm button disables at the wrong count
- [ ] Confirming a changed selection asks for confirmation first and says it is logged
- [ ] Un-toggling restores the computed cut exactly
- [ ] ARBITER_MUST_RESOLVE cut (manufacture one: a full all-draws round-robin): the dialog opens
      straight into mandatory-override mode with the server's sentence and the expected count
- [ ] The audit log shows `arbiterResolvedTie: true` for that close

Staleness

- [ ] Open the dialog, change a result in a second tab, confirm: warning toast + reloaded preview, no transition
- [ ] Close the same stage twice in two tabs: the loser gets the conflict sentence, not a 500

Reopen

- [ ] "Stufe wiedereröffnen" only on a COMPLETED stage whose successor has no rounds
- [ ] Confirm dialog explains that the qualifiers are discarded
- [ ] After reopening: the stage is ACTIVE again, the next stage's roster is gone, the CTA is back
- [ ] Generate the bracket's first round, then try to reopen: the button is gone (and the API 409s if forced)
- [ ] Play a round of an inserted Stichkampf, then try to reopen its parent: `reopenPlayoffBlocked` sentence

## Notes

- The dialog never writes anything until "Aufstieg bestätigen" is pressed; the
  preview endpoint persists nothing.
- The `previewHash` is what makes the confirm safe: any change to the ranking
  (including a withdrawal that moves nobody's score) invalidates it, and the
  dialog re-fetches instead of transitioning a field the arbiter never saw.
- ~~Per-stage round LABELS ("Runde 3 (Vorrunde)", "Viertelfinale") are Phase 10;
  until then the round chips are plain global numbers, and the pairings page still
  renders the *tournament's* type view for every stage.~~ **Both closed in Phase 10.**
  The pairings page now dispatches on the STAGE's `pairingSystem`
  (`src/lib/stages/pairing-view.ts`), scopes `initialRounds` and the bracket loader
  to the selected stage, offers a `?stage=`-deep-linkable tab strip
  (`src/components/tournament/stage-tabs.tsx`) and passes a `roundLabels` map built by
  `src/lib/stages/round-label.ts`. Automated coverage:
  `src/components/tournament/__tests__/stage-tabs-render.test.tsx` (dispatch table for
  all seven types + all eight stage systems, tab-strip render matrix, source-level
  wiring) and `src/lib/stages/__tests__/round-label.test.ts`.

## Known e2e-environment issue: wizard submit `click()` hangs (NOT an app bug)

`e2e/tests/ui/tournaments/multi-stage.spec.ts` — the end-to-end "author a
pipeline in the wizard and press *Turnier erstellen*" flow. Under the **dev
server** the click's promise never resolves, even though the submit itself
completes: the network trace shows `POST /api/tournaments` → `GET`/`PATCH`/`POST
…/stages` all returning 2xx, the tournament and its stages exist afterwards, and
the client-side navigation to `/tournaments/<id>` happens. What does not settle
is Playwright's `click()` await, which sits in the actionability/stability wait
while Turbopack Fast Refresh re-mounts the tree underneath it.

Investigated and NOT resolved:

- it is not a missing login (that was a separate, real spec bug — see the
  `driver` fixture note in the spec);
- it is not the effect: instrumenting `onSubmit` shows it running to completion;
- `noWaitAfter`, `force`, and dispatching the submit event directly all move the
  symptom rather than remove it, because the hang is in the wait, not the action;
- the trace is saved by the standard `trace: "on-first-retry"` config, so a rerun
  reproduces it with the timeline attached.

Treat as an **e2e-environment issue pending a re-check under a production build**
(`npm run build && npm start`, where Fast Refresh does not exist). The behavior
it would have covered is asserted at unit level instead:

- the submit call SEQUENCE and its resume semantics —
  `src/components/tournament/__tests__/stage-builder-model.test.ts`
  (`submitStagePipeline`, `submitStagePipeline resumes a half-written pipeline`);
- the wizard's own submit wiring (create-once, resume, keyed server issues,
  review/payload agreement) —
  `src/components/tournament/__tests__/wizard-multi-stage.test.tsx`.

Do not delete the spec; it is the only coverage of the real browser path once the
environment issue is cleared.
