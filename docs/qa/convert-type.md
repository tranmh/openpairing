# QA — convert tournament type (target picker)

Feature: the "Turnierart umwandeln" / "Convert Tournament Type" button on the
tournament overview opens a confirmation dialog in which the arbiter picks the
target type among the other types of the tournament's family (individual:
Swiss, Round-Robin, WAM, Knockout; team: Swiss, Round-Robin, Knockout). The
dialog sends `PUT /api/tournaments/:id {action:"convertType", targetType}`.
Plan: `docs/plans/convert-type-stage-sync.md` (Part B).

Surface: `src/components/tournament/convert-type-button.tsx`, rendered in the
action toolbar of `src/app/(dashboard)/tournaments/[id]/page.tsx`. Shown only to
users who may change the tournament's settings, before any round has started,
and not for a multi-stage pipeline.

## Matrix

Viewports: 375 / 768 / 1280. Locales: DE + EN (hand-authored), AR (RTL), ZH (CJK) —
the other 27 are key-parity translations covered by the parity test.

Visibility (button present / absent), 1280 × DE:

- [ ] anonymous × tournament overview — no access (redirect to login)
- [ ] PLAYER without claimed profile × tournament overview — no access
- [ ] PLAYER with claimed profile × tournament overview — no access
- [ ] ARBITER own tournament, no round yet — button shown
- [ ] ARBITER own tournament, round 1 paired — button hidden
- [ ] ARBITER own tournament, multi-stage pipeline — button hidden
- [ ] ARBITER not owner (read-only view) — button hidden
- [ ] ADMIN, any tournament before round 1 — button shown
- [ ] SUPER_ADMIN, any tournament before round 1 — button shown

Dialog layout, ARBITER own tournament before round 1:

- [ ] 375 × DE — picker full width, no horizontal scroll, footer buttons reachable
- [ ] 768 × DE
- [ ] 1280 × DE
- [ ] 1280 × EN
- [ ] 1280 × AR (RTL: label, chevron and option list mirror correctly)
- [ ] 1280 × ZH
- [ ] 375 × AR

Targets offered per current type (1280 × DE):

- [ ] SWISS → Rundenturnier (preselected), WAM-Turnier, K.O.-System
- [ ] ROUND_ROBIN → Schweizer System (preselected), WAM-Turnier, K.O.-System
- [ ] WAM → Schweizer System (preselected), Rundenturnier, K.O.-System
- [ ] KNOCKOUT → Schweizer System (preselected), Rundenturnier, WAM-Turnier
- [ ] SWISS_TEAM → Rundenturnier (Mannschaft) (preselected), K.O.-System (Mannschaft)
- [ ] RR_TEAM → Schweizer System (Mannschaft) (preselected), K.O.-System (Mannschaft)
- [ ] KNOCKOUT_TEAM → Schweizer System (Mannschaft) (preselected), Rundenturnier (Mannschaft)

## Checks

- [x] axe on the open dialog: zero WCAG 2 A/AA violations
      (`e2e/tests/ui/arbiter-round/settings-ux.spec.ts`, SWISS → K.O., DE)
- [x] keyboard only: Tab to the picker, Enter opens, arrows move, Enter selects,
      "Umwandeln" confirms (same spec)
- [ ] focus-visible ring on the picker trigger and on each option
- [ ] Escape closes the option list first, then the dialog; focus returns to
      the trigger button
- [ ] the picker's accessible name is "Umwandeln in" / "Convert to" (label bound
      via `htmlFor` → trigger `id`)
- [ ] description, tiebreak warning and tiebreak opt-in name the chosen target
      and update when the selection changes
- [ ] K.O. target (individual and team) shows the bracket-defaults note; WAM
      target shows the group-assignment note; other targets show neither
- [ ] refused conversion (e.g. FIDE mode active) shows the API message as a
      sonner toast, dialog state stays consistent
- [ ] after converting, the overview shows the new type and the settings form
      saves without validation errors
- [x] i18n parity — `src/i18n/__tests__/translations.test.ts` green with the new
      keys in all 31 bundles
- [x] no hardcoded strings in the dialog — labels via `t()`, type names via
      `tournamentType`
