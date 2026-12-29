# QA checklist — "Import SWT" dialog (`/tournaments`)

Change under test (docs/plans/swt-import.md, Phase 4):

- New `SwtImportDialog` (`src/components/tournament/swt-import-dialog.tsx`, request in `swt-import-api.ts`) beside the TRF / SWI / URL / backup dialogs on `/tournaments`, behind the same `canManage` gate (ARBITER and above).
- Multipart `POST /api/tournaments/swt-import` with the `.SWT` file sent as binary (`File`), `ratedFide`, `ratedNational`, optional `typeOverride`. Success → toast (with the warning count) and navigation to the new tournament; error → the route's message inside the dialog (`apiError.invalidSwtFile` for an unreadable file).
- The description states the limits: individual and team Swiss / round-robin tournaments (a WAM group file imports as a round robin), no knockout files, tiebreaks not taken from the file, team scoring read from the file where it shows it (else 2-1-0 match points). Team files import since docs/plans/swt-team-and-export.md (Phases 1–2).
- Type select: "As in the file" / "Swiss" / "Round robin" choose the pairing system. The route refuses an override across the individual / team line (`TYPE_OVERRIDE_MISMATCH`), so for a team file the request sends `SWISS_TEAM` / `RR_TEAM` instead (`teamTypeOverride` in `swt-import-api.ts`, the file kind read from the header's team count u16 @1332).
- Type select defaults to "As in the file" (no override sent), unlike the SWI / TRF dialogs, whose select shows "Swiss" while sending nothing.
- New namespace `swtImport` (14 keys), `apiError.invalidSwtFile`, `swiImport.fileLabel` (the SWI dialog's file input got the `aria-label` the TRF one already had) in all 31 bundles; help article "Import tournament from TRF file" mentions the `.SWT` import in all 31 help locales.

Automated coverage:

- Vitest: `src/components/tournament/__tests__/swt-import-api.test.ts` (URL, method, multipart fields, binary file intact, 400 / non-JSON 413), `swt-import-dialog.test.ts` (wiring, no text read, toasts, navigation, keys present in all 31 bundles), `src/app/(dashboard)/tournaments/__tests__/tournaments-list-role-gating.test.ts` (SWI / SWT / URL dialogs gated), i18n parity, help parity.
- Playwright UI: `e2e/tests/ui/tournaments/swt-import-dialog.spec.ts` — the U10 fixture imports as a completed 5-round Swiss with 21 players; the team fixture `wvmm-u10.swt` imports as a team Swiss with 18 teams; axe WCAG 2 A/AA on the open dialog; a renamed non-SWT file shows `invalidSwtFile`. Run: `./e2e/run.sh --driver ui -- tests/ui/tournaments/swt-import-dialog.spec.ts`.

Status: not yet run in a browser.

## Matrix (role × page × viewport × locale)

- [ ] anonymous, PLAYER (with / without claimed profile), VIEWER — `/tournaments` shows no import buttons
- [ ] ARBITER (own) — `/tournaments` — 375 / 768 / 1280 — DE, EN (button row wraps, no horizontal overflow at 375)
- [ ] ARBITER — `ar` (RTL) and `zh` / `ja` — dialog text, select and checkboxes at 375 / 1280
- [ ] ADMIN, SUPER_ADMIN — same as ARBITER (spot-check DE, 1280)
- [ ] Screenshots of the open dialog at 375 / 768 / 1280

## Heuristic sweep

- [ ] File input has an accessible name (`fileLabel`); select and checkboxes are labelled
- [ ] Import button disabled until a file is chosen and while the request runs
- [ ] Closing the dialog resets file, type, flags and error
- [ ] Keyboard: trigger opens with Enter, focus stays in the dialog, Escape cancels
- [ ] A WAM group file imports as a round robin with "As in the file"; "Swiss" overrides it
- [ ] A team file (`wvmm-u10.swt`) imports as a team Swiss (18 teams, rosters in board order, 7 rounds) with "As in the file"; "Round robin" on it gives a team round robin, never a type-mismatch error
- [ ] The team import's warnings (assumed scoring, inferred encodings) are counted in the success toast
- [ ] A 3 MB file → 413 message in the dialog, not a crash
