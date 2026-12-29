# QA checklist — TRF export: missing FIDE data warning (`/tournaments/[id]`)

Change under test:

- "TRF exportieren" (and each per-stage "TRF exportieren · <stage>" button of a pipeline) is now `TrfExportButton` (`src/components/tournament/trf-export-button.tsx`). On click it calls `GET /api/tournaments/[id]/export/trf?check=1[&stageId=…]` first.
- `?check=1` answers JSON `{ playerCount, counts, players[] }` from `findTrfMissingData` (`src/lib/export/trf-missing-data.ts`): every player **of exactly that file** (same type/stage gates, same StageSlot roster, withdrawn-but-paired players included, never-paired withdrawn players excluded) that lacks a birth date, a FIDE ID (blank / `0` / non-numeric count as missing) or a federation code the writer would keep (three letters).
- Nobody missing → download starts straight away (unchanged behaviour). Someone missing → alert dialog: count "X of Y players", per-field counts, scrollable table (No. / player / missing fields), buttons Cancel · Edit players (hidden for read-only viewers) · Export anyway. A failed check (network, 400 gate) falls back to the plain download, which shows the route's error text as before.
- 12 new keys `tournament.trfMissing*` in all 31 bundles. MCP catalogue documents the `check` query.

Automated coverage:

- Vitest: `src/lib/export/__tests__/trf-missing-data.test.ts` (field rules, exported-player set, ordering), `src/app/api/tournaments/[id]/export/__tests__/trf-check-route.test.ts` (JSON shape, stage roster scoping, gates still apply, download unchanged without `check=1`), i18n parity.
- Playwright UI: `e2e/tests/ui/tournaments/trf-missing-data-warning.spec.ts` — dialog content + "Trotzdem exportieren" downloads a `.trf`; complete field downloads without a dialog; at 375 / 768 / 1280 px the dialog fits the viewport, nothing overflows inside it, axe WCAG 2 A/AA clean. Run: `./e2e/run.sh --driver ui -- tests/ui/tournaments/trf-missing-data-warning.spec.ts`.

Status: UI spec green on 2026-11-10 against `next dev` (5 passed); DE / EN / ar / zh screenshots at 375 and 1280 px checked by eye.

## Matrix (role × page × viewport × locale)

The dashboard page needs a session; anonymous users and PLAYERs never see it.

- [x] ARBITER (own) — `/tournaments/[id]` — 375 / 768 / 1280 — DE (automated)
- [x] ARBITER (own) — EN / ar / zh — 375 / 1280 (screenshot spot-check)
- [ ] ARBITER (not owner, read-only) — dialog shows without "Edit players"; check + download work with read access
- [ ] ADMIN, SUPER_ADMIN — same as own arbiter (spot-check DE, 1280)
- [ ] Multi-stage pipeline — each stage button checks only that stage's roster

## Heuristic sweep

- [x] Button disabled + `aria-busy` while the check runs (no double download)
- [x] Long player list scrolls inside the dialog (`max-h-60`), list region is focusable and labelled
- [x] RTL (`ar`): dialog and table mirror correctly
- [ ] Keyboard: Enter on the button opens the dialog, focus lands in the dialog, Escape cancels
- [ ] "Edit players" leads to `/tournaments/[id]/players`
