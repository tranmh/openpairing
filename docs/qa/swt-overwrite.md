# QA checklist — "Update from SWT" (overwrite a tournament from its `.SWT` file)

Change under test (docs/plans/jonas-swt-overwrite-remarks-age-class.md, Phase A;
summary in docs/plans/swt-import.md, "Update an existing tournament from its file"):

- `SwtOverwriteDialog` (`src/components/tournament/swt-overwrite-dialog.tsx`;
  `swt-overwrite-api.ts`, `swt-overwrite-logic.ts`, `swt-overwrite-report.tsx`,
  `swt-refusal.tsx`, `swt-file-help.tsx`) on the tournament overview, beside
  "Restore backup", for config permission and the types SWISS, ROUND_ROBIN,
  SWISS_TEAM, RR_TEAM. `swt-mirror-bar.tsx` above the pairing views of a
  tournament whose `externalSource` is `MANUAL_UPLOAD` (the time of the last update).
- Choosing the file sends `?preview=1`: the change report (counts, then names
  under disclosures; possible renames; the confirmations "Update" accepts).
  "Update" sends the file with those acknowledgements; a change in between
  comes back as a block dialog. An unreadable file or a refused mapping is
  explained in place (what, where, rows, the file expected, what to do).
- The create dialog ("Import SWT") shows the same explained refusal and the
  "Which file?" help. Help page: section "Import and update from a SwissChess file".

Automated coverage:

- Vitest: `src/components/tournament/__tests__/swt-overwrite-{api,logic,dialog}.test.ts`,
  `swt-import-dialog.test.ts`, the planner / sink / route tests under
  `src/lib/ingest/__tests__/` and `src/app/api/tournaments/[id]/swt-import/__tests__/`.
- Playwright api: `e2e/tests/api/import/swt-overwrite.spec.ts`.
- Browser smoke (2026-12-13, DE, 1280, ARBITER own, dev server): create from
  round 1 → preview of round 2 (1 added, 1 withdrawn, 1 round added) →
  "Update" → toast → pairings page shows the mirror bar → an ambiguous file
  shows the explained refusal with its three rows. Not a committed spec.

## Matrix (role × page × viewport × locale)

- [ ] anonymous, PLAYER, VIEWER — the overview and pairings show no update button (pages are dashboard-only)
- [ ] ARBITER (own, FULL collaborator) — overview + pairings — 375 / 768 / 1280 — DE, EN
- [ ] ARBITER (READ_ONLY / RESULTS_ONLY collaborator, foreign arbiter) — no button
- [ ] ARBITER — `ar` (RTL), `zh` / `ja` — report and refusal panel at 375 / 1280
- [ ] ADMIN, SUPER_ADMIN — same as ARBITER (spot-check DE, 1280)
- [ ] KNOCKOUT, KNOCKOUT_TEAM, WAM, a multi-stage tournament — no button on the overview
- [ ] Screenshots: preview, refusal, block dialog at 375 / 768 / 1280

## Heuristic sweep

- [ ] File input has an accessible name (`fileLabel`); "Update" disabled until the preview arrived and while it runs; disabled when the file brings nothing new
- [ ] Long reports scroll inside the dialog at 375 (no horizontal overflow; names wrap)
- [ ] Closing the dialog resets file, preview and refusal
- [ ] Keyboard: Enter opens, focus trapped, Escape cancels; the block dialog over it returns focus
- [ ] "Import as a new tournament instead" (kind / type refusals) creates a new tournament and navigates to it
- [ ] After an update: the backups list shows "Before SWT update"; restoring it brings the previous state back
- [ ] The same file twice: "nothing new", nothing written (the last-updated time stays)
