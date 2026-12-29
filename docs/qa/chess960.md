# QA — Chess960 (Fischer Random)

Feature: tournament-level Chess960 variant with three position modes
(TOURNAMENT / ROUND / GAME), random draw + arbiter override, SP/FEN/diagram
display on arbiter, public, kiosk and print surfaces.

## Surfaces under test

1. Tournament settings form (settings tab): toggle + mode select + preset SP (TOURNAMENT mode), locked once rounds exist.
2. Arbiter pairings views (individual / team / KO): position banner + override dialog; GAME mode SP chips + per-game override + redraw-all.
3. Public pairings page + bracket page: banner / chips, chrome badge.
4. Kiosk pairings + KO bracket views, kiosk header badge.
5. Print pairings report: diagram below header (ROUND/TOURNAMENT) or SP chips (GAME).
6. Excel export: note row / SP column.

## Test matrix

Roles × surface × viewport (≥375 / 768 / 1280) × locale (DE/EN/FR/RO).
Public/kiosk/print surfaces are anonymous-only — role cells collapse to
"anonymous". VIEWER inherits the PLAYER cell.

### Settings form (`/tournaments/[id]/edit`, settings tab)

- [ ] ARBITER (owner) — toggle + mode select + SP preset visible · 375/768/1280 · DE/EN/FR/RO
- [ ] ARBITER (collaborator, FULL) — same as owner
- [ ] ARBITER (not owner) — no access (existing page guard)
- [ ] ADMIN / SUPER_ADMIN — same as owner
- [ ] After round 1 exists: toggle/mode/SP disabled, lock hint shown
- [ ] Disabling Chess960 clears the preset SP (no dead-config Zod error)
- [ ] Mode ≠ TOURNAMENT hides the SP preset input

### Arbiter pairings (individual SWISS / RR / WAM)

- [ ] ROUND mode: banner (SP + FEN + diagram) above table, override dialog opens, SP / FEN / redraw paths all work, toasts shown
- [ ] TOURNAMENT mode: banner shows the single SP; override updates Tournament.chess960Sp
- [ ] GAME mode: per-row SP chips, compact per-game override, redraw-all button
- [ ] COMPLETED round: no override controls, banner still visible
- [ ] 375px: banner wraps without horizontal overflow; chips don't break the board column

### Arbiter team views (SWISS_TEAM / RR_TEAM) and KO views (KNOCKOUT / KNOCKOUT_TEAM)

- [ ] Team: banner above match cards; GAME mode chips per board
- [ ] KO individual: banner above list view for the selected round; GAME mode chips per game; KO tiebreak sub-rounds draw their own SP (ROUND mode)
- [ ] KO team: banner shown via the embedded team result entry view

### Public (`/public/tournaments/[slug]/pairings`, `/bracket`)

- [ ] anonymous — Chess960 badge in chrome head; banner above the table; no override controls anywhere
- [ ] GAME mode: SP chips per row (individual, WAM groups, team boards)
- [ ] Bracket page: per-round SP chips next to round headings; per-match chips in GAME mode
- [ ] Round switcher: banner follows the selected round (ROUND mode)
- [ ] 375/768/1280 · DE/EN/FR/RO

### Kiosk (`/public/kiosk/[slug]`)

- [ ] Header subtitle shows "Chess960"
- [ ] Pairings view: banner; GAME mode chips
- [ ] KO bracket view: per-round SP chips
- [ ] Chrome-less (no PublicNav), full-screen readable at distance

### Print (`/tournaments/[id]/reports?type=pairings`)

- [ ] ROUND/TOURNAMENT: diagram + SP + FEN under the report header, prints on one page with the table
- [ ] GAME mode: SP chips next to board numbers
- [ ] Diagram is vector (no rasterization artifacts) in the print preview

### Excel export

- [ ] Pairings sheet: note row "Chess960 starting position #N — FEN" (ROUND/TOURNAMENT)
- [ ] GAME mode: SP column per row; bye rows empty

## a11y

- [ ] axe (`@axe-core/playwright`): zero WCAG 2 A/AA violations on settings tab, arbiter pairings, public pairings, kiosk pairings
- [ ] Board diagram: `role="img"` + `aria-label` (Chess960 + SP number)
- [ ] Override dialog: labelled inputs, focus trap, Escape closes
- [ ] SP chip contrast ≥ 4.5:1 (muted foreground on bordered chip)
- [ ] Copy-FEN button has `aria-label`/`title`

## i18n

- [x] DE + EN keys hand-written (`chess960` namespace + `tournamentApi` errors + `auditEvents.CHESS960_POSITION_SET`)
- [x] 29 other locales delta-translated; `scripts/i18n/validate.mjs` ALL VALID
- [x] key-parity vitest green
- [ ] No hardcoded strings outside `t()` on the new surfaces (review pass)

## Heuristic sweep

- [ ] Empty states: classical tournaments show no Chess960 UI anywhere
- [ ] Undrawn position (TOURNAMENT mode before R1): no banner rendered
- [ ] `focus-visible` on override trigger + dialog buttons
- [ ] `print:hidden` on all interactive controls (override, copy, redraw)
- [ ] Mobile overflow: FEN string `break-all`, banner `flex-wrap`

## Automated coverage

- `src/lib/chess960/__tests__/` — Scharnagl SP↔FEN (exhaustive 0–959), draw, resolve, stamp
- `src/lib/validations/__tests__/chess960.test.ts` — schema + tournament superRefine
- `src/app/api/.../starting-position/__tests__/route.test.ts` — override endpoint (15 cases)
- `src/lib/export/__tests__/excel.test.ts` — note row + SP column
- `e2e/tests/api/chess960/chess960.spec.ts` — generation, FEN normalization, GAME mode, preset SP, settings lock, kiosk snapshot
- `e2e/tests/ui/chess960/chess960-public.spec.ts` — public badge/card/diagram + screenshot, kiosk banner
