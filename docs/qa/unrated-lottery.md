# QA checklist — Round-1 draw without ratings (unrated lottery)

Change under test (`docs/plans/unrated-lottery-round-one.md`):

- "Generate round 1" on a SWISS / SWISS_TEAM tournament whose preflight fails
  with `NO_RATING_FOR_DISPLAY` opens `UnratedLotteryDialog` instead of the
  dead-end error toast.
- Confirming posts `POST /rounds?unratedLottery=1`: starting list drawn by lot,
  `unratedHandling` → `SORT_TO_END`, audit row, round 1 paired normally.
- Server guards: non-Swiss / round ≠ 1 / policy ≠ ESTIMATE_REQUIRED / no
  unrated participant → 400; FIDE mode ACTIVE → 409.

Automated coverage: route + helper unit tests (`unrated-lottery.test.ts` ×2),
`preflight-validation.test.ts` (structured 400), dialog + no-toast component
tests, `e2e/tests/api/arbiter-round/unrated-lottery.spec.ts` (api project), and
the i18n parity vitest for the 31 bundles. The cells below are the manual /
visual pass still owed (axe + screenshots per `src/components/CLAUDE.md`).

## Matrix (role × page × viewport × locale)

Pages: `/tournaments/[id]/pairings` for a SWISS and for a SWISS_TEAM tournament
in SETUP with at least one unrated participant. Viewports 375 / 768 / 1280.
Locales DE + EN spot-check, `ar` (RTL) and `zh` (CJK); the other 27 rely on the
parity vitest.

### ARBITER (owner) — SWISS

- [ ] Click "Runde 1 erzeugen" → amber dialog opens, no toast alongside it (DE, 1280)
- [ ] Dialog lists the count ("3 Spieler haben keine Wertungszahl…"), the affected names line, the four consequence bullets, Cancel + "Trotzdem auslosen"
- [ ] Cancel → no round created, player order and settings unchanged
- [ ] Confirm → round 1 appears with N/2 boards, at most one bye; success toast "Startrangliste ausgelost…"
- [ ] Players tab: starting ranks are a permutation, unrated players are not all at the bottom
- [ ] Settings tab (after reload): "Spieler ohne Wertungszahl" shows "Am Ende einsortieren"
- [ ] Activity / audit tab: a "Startrangliste neu vergeben" entry
- [ ] Enter results → "Runde 2 erzeugen" works without any dialog
- [ ] EN: same flow, English copy, plural `=1` form with exactly one unrated player
- [ ] `ar`: dialog renders RTL, bullets and buttons mirrored, no clipped text
- [ ] `zh`: count line reads naturally ("3 名棋手没有等级分")
- [ ] 375 px: dialog fits, buttons wrap, no horizontal scroll
- [ ] 768 px: same
- [ ] axe: zero WCAG 2 A/AA violations with the dialog open (role="alert" box, focus trapped in the dialog)
- [ ] Keyboard: Esc closes (cancel), Tab reaches both buttons, Enter on the focused confirm triggers the draw

### ARBITER (owner) — SWISS_TEAM

- [ ] One team with all boards unrated → dialog uses the teams copy ("1 Mannschaft hat keine Wertungszahl")
- [ ] Confirm → round 1 team pairings appear; Teams tab shows redrawn team order
- [ ] A rated team that merely contains an unrated board does NOT trigger the dialog (average > 0)

### ARBITER (not owner, read-only view)

- [ ] No generate button, therefore no dialog reachable

### ADMIN / SUPER_ADMIN

- [ ] Same as owner on a foreign tournament (dialog + draw work)

### Negative paths

- [ ] FIDE mode ACTIVE: confirm → FIDE-mode locked toast, no round, no shuffle
- [ ] Mid-tournament (round 2+) with a newly added unrated player under ESTIMATE_REQUIRED: plain error toast, no lottery dialog
- [ ] ROUND_ROBIN / WAM / KO tournaments: never show the dialog (their own random options are unaffected)
- [ ] Tournament whose policy is already SORT_TO_END or BLANKET_DEFAULT: no dialog (BLANKET_DEFAULT without a value keeps its own toast)

### Print / public

- [ ] Public pairings page after the draw: boards listed normally, no "unrated" artefacts
