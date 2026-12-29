# QA matrix — Multi-stage pipeline builder (wizard, Phase 8)

Per `src/components/CLAUDE.md`'s UI/UX QA harness. Covers `stage-builder.tsx`,
`stage-config-fields.tsx` and the wizard's multi-stage path.

> **Status: user-reachable since Phase 9.** `MULTI_STAGE_WIZARD_ENABLED`
> (`src/components/tournament/multi-stage-flag.ts`) is now `true`, so
> `/tournaments/new` shows the "Mehrstufig" card and the builder is the third step
> of the multi-stage path. The cells below marked **P9-auto** are covered by the
> Playwright/vitest suites listed under "Automated coverage"; the remaining
> unticked ones are browser-eye checks (screenshots at three viewports, WCAG
> contrast, pointer/keyboard drag feel, RTL/CJK wrapping) and are carried into the
> Phase-12 docs+QA sweep, together with `docs/qa/multi-stage-transition.md`.
>
> The flag flip's only DOM consequence is the eighth card on the type step
> (`wizard-dom-pin.test.tsx` regenerated exactly those cells; every other
> (type x step) cell is still byte-identical, and `wizard-multi-stage.test.tsx`
> asserts flag-on/flag-off equality per cell).
>
> **Phase 12 close-out (docs/QA pass, no new browser session run).** Reconfirmed
> at commit `73a12af3`: 10,671 unit tests green, 30/30 stage API e2e tests green
> (the five specs under `e2e/tests/api/tournaments/`), and the RSC blocker that
> 500'd multi-stage public/dashboard pages (`buildStageTabs` moved out of
> `'use client'` into `src/lib/stages/stage-tabs-model.ts`) is fixed. That same
> commit also fixed real wizard-submit bugs this matrix's automated coverage
> exercises: resume-after-partial-failure, draft conversion on individual/team
> mode switch, and the review step rendering the actual submit payload. **Every
> row and checkbox below this note that was already `[ ]` is STILL `[ ]`: this
> docs pass did not open a browser.** The P9-auto rows stay accurate as the only
> ticked cells; roles×viewports, locales, and the remaining functional-checklist
> rows (drag reorder, keyboard drag, groups strip, placement-bracket-first
> validation, axe-core, screenshots) are genuinely outstanding manual work, not
> silently covered by the unit/e2e counts above.

## Automated coverage that exists today (P8)

| Check | Where |
| ----- | ----- |
| Classic wizard DOM unchanged by the extraction + by the hidden multi-stage path (7 types × 5 steps) | `src/components/tournament/__tests__/wizard-dom-pin.test.tsx` |
| Builder / card / transition-strip / suggestion-banner / preset-picker render matrix + snapshots | `src/components/tournament/__tests__/stage-builder-render.test.tsx` |
| Structural a11y sweep (duplicate `id`, orphan `for`/`aria-labelledby`, unnamed controls, `aria-expanded`/`aria-controls`, ordered list) | same file |
| i18n key existence in `de` + `en` for every builder key, incl. all 12 rationale sentences | same file |
| Canonical suggestion sentence (27 players / 6 rounds) in DE and EN | same file |
| Reorder / add / remove / system-swap / preset / suggestion state transitions | `src/components/tournament/__tests__/stage-builder-model.test.ts` |
| Live validation = the server's `validatePipeline` + authoring-only mirrors | same file |
| Stage API call sequence and error→card mapping | same file |
| Shared config blocks per system + `Stage.config` patch legality | `src/components/tournament/__tests__/stage-config-fields.test.tsx` |
| Flag gate in both directions + "flipping the flag changes ONLY the type step" | `src/components/tournament/__tests__/wizard-multi-stage.test.tsx` |
| 31-locale key parity | `src/i18n/__tests__/translations.test.ts` |

## Automated coverage added in Phase 9 (P9-auto)

| Check | Where |
| ----- | ----- |
| "Mehrstufig" card selects the multi-stage mode and step 3 becomes the builder | `e2e/tests/ui/tournaments/multi-stage.spec.ts` (happy path) |
| Preset "Vorrunde + Endrunde" fills the cards; Top 4 into a 4-slot bracket is clean | same spec |
| Knockout card: Top 1 shows `kTooSmall` inline, Top 8 clears it (Top 6 is valid: the bracket pairs byes) | same spec (validation) |
| "Weiter" refused with a sonner toast while an issue is shown | same spec (validation) |
| Review step lists the pipeline, Create writes it, tournament page opens | same spec (happy path) |

## Roles × viewports (P9 — needs the flag flipped)

The builder lives inside `/tournaments/new`, which is already restricted to
`canManageTournaments` (ARBITER / ADMIN / SUPER_ADMIN). The lower roles are listed
so we confirm they still get redirected rather than a half-rendered builder.

| Role        | 375px | 768px | 1280px |
| ----------- | ----- | ----- | ------ |
| anonymous (redirect to /login) | [ ] | [ ] | [ ] |
| PLAYER (redirect to /tournaments) | [ ] | [ ] | [ ] |
| ARBITER      | [ ] | [ ] | [x] *(P9-auto: ui e2e runs as ARBITER at the default viewport)* |
| ADMIN        | [ ] | [ ] | [ ] |
| SUPER_ADMIN  | [ ] | [ ] | [ ] |

## Locales (P9)

Spot-check DE (default), EN, `ar` (RTL) and `zh` (CJK); the remaining 27 are
covered by the parity test.

| Locale | Cards readable | Transition strip wraps | Suggestion sentence fits |
| ------ | -------------- | ---------------------- | ------------------------ |
| de     | [ ] | [ ] | [ ] |
| en     | [ ] | [ ] | [ ] |
| ar (RTL) | [ ] | [ ] | [ ] |
| zh     | [ ] | [ ] | [ ] |

## Functional checklist (P9, in the browser)

- [x] "Mehrstufig" card selects the multi-stage mode and the stepper's third step becomes "Stufen" *(P9-auto: ui e2e)*
- [ ] Starter pipeline appears with two cards (Vorrunde → Endrunde) and no validation errors
- [ ] Picking a classic type card leaves multi-stage mode again (step 3 is the format step)
- [x] Preset "Vorrunde + Endrunde" fills the cards *(P9-auto: ui e2e)* — "Gruppen + K.o." / "Platzierungsturnier" still eye-checked
- [ ] Suggestion: 27 expected players + 6 available rounds ⇒ first suggestion reads
      "27 Teilnehmer in 6 Runden: 4 Runden Schweizer System, dann K.o. mit Top 4";
      "Übernehmen" fills Swiss(4 rounds, Top 4) → K.o.(2 rounds)
- [ ] Drag a card by its handle: order changes, the new last card shows "Endstand" and loses its transition strip
- [ ] Keyboard drag (Space, arrows, Space) reorders identically — dnd-kit `KeyboardSensor`
- [ ] `motion-reduce`: no transform animation while dragging
- [ ] Round-robin card: setting Gruppen ≥ 2 switches the strip to "pro Gruppe steigen auf" and seeding to "Gruppen kreuzen"
- [ ] Setting Gruppen back to 1 restores a whole-stage cut
- [x] Knockout card: Top 1 into a K.o. shows the `kTooSmall` message; Top 8 clears it; Top 6 is valid (byes) *(P9-auto: ui e2e)*
- [ ] Placement card set to "ablehnen" (REJECT): Top 6 shows `entryNotPowerOfTwo`; `Gleichstand: Alle Gleichstehenden steigen auf` clears it
- [ ] Placement bracket cannot be the first card (message `stages.validation.firstStageSystemNotAllowed`)
- [ ] Team event: only the three team systems are offered, no placement preset
- [x] "Weiter" is refused with a sonner toast (never `alert`) while any message is shown *(P9-auto: ui e2e)*
- [x] Review step lists the pipeline (`Vorrunde (4 Runden) → Endrunde (2 Runden)`) *(P9-auto: ui e2e)*
- [x] Create: tournament page shows type = stage 0's system and rounds = the sum *(P9-auto: ui e2e reaches the tournament page; the two numbers are pinned in `wizard-multi-stage.test.tsx`)*
- [ ] Provoke a stage rejection (e.g. patch `k` to 6 via devtools): wizard returns to the builder,
      the server's sentence is attached to the offending card, the tournament is NOT lost
- [ ] axe-core: zero WCAG 2 A/AA violations on the builder step at all three viewports
- [ ] Screenshots at 375 / 768 / 1280 attached to the PR

## Notes

- The builder never calls the stage API while authoring — the pipeline is written
  only on "Turnier erstellen" (`GET` stages → `PATCH` stage 0 → `POST` the rest).
- Stage names are free text; the presets seed German defaults (`Vorrunde`,
  `K.o.-Runde`, …) via `expandPreset`.
- The arbiter-facing half of the pipeline (stage stepper, transition dialog,
  reopen) has its own matrix: `docs/qa/multi-stage-transition.md`.
