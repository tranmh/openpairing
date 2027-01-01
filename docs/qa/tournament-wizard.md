# QA checklist — create-tournament wizard (arbiter guided flow)

Change under test:

- New step-by-step wizard at `/tournaments/new` (default create entry for ARBITER/ADMIN/SUPER_ADMIN). Five steps: **Basics → Mode and stages → Formats and weights → Registration → Summary** (the order since docs/plans/one-tournament-stages-weights-profile.md, 3; "Step 3" below is now part of "Mode and stages"). Entries stay in the browser tab; "Save as draft" creates it unpublished from any step.
- Collects only the must-have fields; on Create it POSTs to the unchanged `POST /api/tournaments` and redirects to `/tournaments/{id}` for the rest (tiebreaks, categories, schedule, prizes — unchanged).
- Type-adaptive Step 3: Swiss/Swiss-Team/WAM show rounds (+ board count + an expected-participants → suggested-rounds helper); Round-Robin shows mode/sort/cycles and an auto-rounds note; Knockout shows bracket/seeding/games/3rd-place (+ grand-final mode for double-elim, hidden for `KNOCKOUT_TEAM`).
- Classic 9-tab form preserved at `/tournaments/new/expert`; wizard ⇄ expert links both ways.
- New reusable `Stepper` UI component (`src/components/ui/stepper.tsx`).

Automated coverage:

- `src/lib/wizard/__tests__/round-suggestion.test.ts` — round-suggestion table + boundaries (pure).
- `src/lib/wizard/__tests__/wizard-payload.test.ts` — the wizard's `defaults + type + must-haves` payload validates against `tournamentFormSchema` for all 7 types, incl. KO cross-field rule and `KNOCKOUT_TEAM` single-elim.
- i18n parity vitest (`src/i18n/__tests__/translations.test.ts`) — new `wizard` namespace (40 keys) present in all 31 locales, non-empty, placeholder-parity for `{rounds}`/`{players}`.

## Matrix (role × page × viewport × locale)

Viewports 375 / 768 / 1280 px. Locales DE (default) + EN + FR + RO.

### Access / role gate

- [x] ARBITER / ADMIN / SUPER_ADMIN reach `/tournaments/new` (wizard) and `/tournaments/new/expert` — same `canManageTournaments` guard as before (page-level `auth()` + `redirect`).
- [x] anonymous → `/login`; PLAYER / VIEWER → `/tournaments` (guard unchanged from prior `new/page.tsx`).
- [ ] Visual walkthrough each viewport × locale (manual — see note).

### Per-type Step 3 rendering (1280 px, DE + EN spot-check)

- [ ] SWISS / SWISS_TEAM / WAM: rounds editable; expected-participants suggestion chip sets rounds; SWISS_TEAM/WAM show board count.
- [ ] ROUND_ROBIN / RR_TEAM: mode/sort/cycles shown; rounds replaced by auto-note; RR_TEAM shows board count.
- [ ] KNOCKOUT: bracket (single/double), seeding, games, 3rd-place; double-elim reveals grand-final mode + help.
- [ ] KNOCKOUT_TEAM: single-elim only (no double-elim option, no grand-final), board count shown.

### Review + create

- [ ] Review summarizes name/type/dates/boards-or-rounds/bracket/time-control/rated; "Create" creates and lands on the tournament page.
- [ ] Default tiebreaks seeded by type (existing API behavior) — surfaced in the review note.

## a11y

- [x] Stepper: ordered list, `aria-current="step"` on active, completed steps keyboard-reachable with visible focus ring; connectors `aria-hidden`.
- [ ] axe WCAG 2 A/AA: zero violations on the wizard at each step (to run via `e2e/tests/ui/...`).
- [ ] Keyboard-only walkthrough: Tab to step controls, type cards (`aria-pressed`), Next/Back, Create.

## Heuristic sweep

- [x] No hardcoded user-facing strings in the wizard (labels reuse `tournament`/enum namespaces; new copy via the `wizard` namespace).
- [x] Round suggestion is advisory and never persisted (local state, not a form field).
- [x] Mobile: type cards use `auto-fill, minmax(240px, 1fr)`; stepper wraps (`flex-wrap`).
- [ ] `motion-reduce` / reduced-motion: no animations introduced (n/a).

## Notes

- FR / RO copy is machine-translated and kept at key-parity by the i18n vitest; their cells are visual-only spot checks left open pending a manual pass.
- Playwright UI spec + screenshots per matrix cell to be added under `e2e/tests/ui/tournament/`.
