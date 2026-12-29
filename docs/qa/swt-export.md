# QA checklist — "Export SWT" button (`/tournaments/[id]`)

Change under test (docs/plans/swt-team-and-export.md, Phase 5):

- New `SwtExportButton` (`src/components/tournament/swt-export-button.tsx`, requests in `swt-export-api.ts`, note filter in `swt-export-logic.ts`) in the overview toolbar beside the TRF / DWZ buttons, **outside** the read-only gate (a read artifact like TRF; the route guards with `requireTournamentReadAccess`).
- Offered for SWISS, ROUND_ROBIN, SWISS_TEAM, RR_TEAM and WAM (a zip with one `.swt` per group); hidden — not disabled — for KNOCKOUT and KNOCKOUT_TEAM (no `.SWT` bracket layout exists; the sibling TRF button is hidden the same way). A pipeline offers one button per Swiss / round-robin stage, individual or team (`swtExportableStages`, the SWT mirror of `trfExportableStages`), label "Export SWT · <stage>".
- Click → `GET /api/tournaments/{id}/export/swt?check=1` (+ `stageId`) → dialog: title, the **experimental** notice (proven by re-import only, not yet confirmed in SwissChess; stands for the always-present `UNPROVEN_FIELDS` note, which is never listed), the notes that matter (`TEXT_TRUNCATED`, `TEXT_FOLDED`, `NOT_REPRESENTABLE`, `INFERRED_ENCODING`; one translated line per code plus the server's detail text), "nothing to report" otherwise, the zip hint for a WAM, Cancel / Download. Download → `window.location.assign(href)` (as the TRF / DWZ buttons). A failed check (plain-text 400: knockout stage, stage errors) → the server's message as a sonner toast, nothing downloads.
- Keys `tournament.exportSwt*` (13), `arbiterHelp.overview.exportSwt`, `apiError.swtExport*` (7) in all 31 bundles; help section `dwz-trf-export` gained an "SWT export (experimental)" item in all 31 help locales.
- The check notes' detail lines are the route's English text (the per-code line above each is translated).

Automated coverage:

- Vitest: `src/components/tournament/__tests__/swt-export-api.test.ts` (URLs incl. `stageId` / `group`, check request, error results, note filter without `UNPROVEN_FIELDS`), `swt-export-button.test.ts` (wiring by source scan, toasts, keys in all 31 bundles), `src/app/(dashboard)/tournaments/[id]/__tests__/overview-readonly-gating.test.ts` (SWT outside the read-only gate, type condition, per-stage buttons), i18n parity, help parity.
- Playwright UI: `e2e/tests/ui/tournaments/swt-export-button.spec.ts` — the U10 fixture imported, Export SWT → dialog with the experimental notice (axe WCAG 2 A/AA), Download → a `.swt` download whose bytes re-import with 21 players. Run: `E2E_DRIVER=ui BASE_URL=http://localhost:<port> npx playwright test --config e2e/playwright.config.ts swt-export-button`.
- Whether SwissChess accepts the file: `docs/qa/swt-export-swisschess.md` (manual, in SwissChess).

Status: not yet run in a browser beyond the Playwright spec.

## Matrix (role × page × viewport × locale)

- [ ] anonymous, PLAYER (with / without claimed profile), VIEWER — no dashboard overview (redirected to the public view), so no button
- [ ] ARBITER (own) — `/tournaments/[id]` of a Swiss — 375 / 768 / 1280 — DE, EN (toolbar wraps, no horizontal overflow at 375)
- [ ] ARBITER (not owner, READ_ONLY) — button visible, check and download work (read access)
- [ ] ADMIN, SUPER_ADMIN — same as ARBITER own (spot-check DE, 1280)
- [ ] Types: SWISS, ROUND_ROBIN, SWISS_TEAM, RR_TEAM show one button; WAM shows one button and the zip hint in the dialog; KNOCKOUT, KNOCKOUT_TEAM show none
- [ ] Pipeline (Swiss → knockout): one "Export SWT · <stage>" for the Swiss stage, none for the knockout stage
- [ ] `ar` (RTL) and `zh` / `ja` — dialog text, notes list and buttons at 375 / 1280
- [ ] Screenshots of the open dialog at 375 / 768 / 1280 (once with notes, once without)

## Heuristic sweep

- [ ] Button has a tooltip (`arbiterHelp.overview.exportSwt`); disabled and `aria-busy` while the check runs
- [ ] Dialog: focus moves into it, Escape / Cancel close it, Download closes it and starts the download
- [ ] The notes region scrolls (max height) and is keyboard-focusable with an accessible name
- [ ] A tournament with an over-long title / non-cp1252 name (e.g. a Cyrillic or Turkish name) lists "shortened" / "replaced" notes
- [ ] A team tournament with a team bye lists the inferred-encoding note
- [ ] A failed check (e.g. a stage removed meanwhile) shows a toast, no dialog, no download
- [ ] No hardcoded strings outside `t()`; long German labels wrap in the dialog footer at 375
