# Save Paper: Print Confirmation Dialog + Print Quality Audit

## Context

Two related goals:

1. **Discourage printing.** Whenever the user is about to print, show a confirmation dialog that surfaces the live tournament URL (and a QR code), with the option to continue printing or cancel. Goal: nudge people to use openpairing.org on their phone/PC instead of producing paper copies.
2. **Don't ship a discouraged-but-broken print path.** Audit print quality on every printable page so that, when users *do* print, the output is clean (no clipped tables, no upside-down chrome, correct page breaks).

Today the app prints from many surfaces:
- Reports toolbar (`src/components/reports/report-toolbar.tsx:162`) — explicit Print/PDF button.
- Bulk Output dialog (`src/components/reports/bulk-output-dialog.tsx`) — Print mode of the multi-report generator.
- Public tournament pages (`src/app/public/tournaments/[slugOrId]/{page.tsx, pairings/page.tsx, players/page.tsx, crosstable/page.tsx}`) — no explicit button; users hit Ctrl+P. Already styled via `globals.css @media print` and per-page `print:` modifiers.
- Dashboard tables: `/tournaments/[id]/{players, registrations, check-in, standings}` — same pattern, already use `print:hidden` for chrome.
- Standalone print stylesheet `src/app/(dashboard)/tournaments/[id]/reports/print.css`.

The app already has the QR primitive (`QRCode.toString` / `toDataURL` from `src/lib/qr.ts`) and a clipboard-copy pattern (`src/components/tournament/invite-link-panel.tsx:42`). E2E print tests live at `e2e/tests/ui/print-mobile.spec.ts` and the layout uses `print:hidden` for nav / footer / language switcher.

## Approach

### A. Shared "Save paper?" confirmation dialog

New client component `src/components/print/print-confirm-dialog.tsx`:

- Props: `open`, `onOpenChange`, `liveUrl: string`, `onContinue: () => void`.
- Renders an `AlertDialog` (existing primitive at `src/components/ui/alert-dialog.tsx`) with:
  - Title: i18n `print.savePaper` ("Papier sparen?" / "Save paper?")
  - Description: i18n `print.savePaperDescription` ("Use the live page on PC or mobile instead of printing.")
  - The URL in a `<code>` block + Copy button (mirrors `invite-link-panel.tsx`).
  - QR code (~160 px) generated client-side from the URL via the `qrcode` package's `toDataURL`.
  - Two buttons: `[Trotzdem drucken / Continue printing]` (calls `onContinue` then closes) and `[Abbrechen / Cancel]`.
- The dialog itself is `print:hidden` (it only matters on screen).
- A11y: `AlertDialogTitle` + `AlertDialogDescription` provide ARIA wiring; ESC closes; focus trap inherited from primitive; Copy button has `aria-label`.

### B. Reusable PrintButton wrapper

New client component `src/components/print/print-button.tsx`:

- Props: `liveUrl: string`, `label?`, `variant?`, `size?`, `className?`.
- Renders the existing outline Button + Printer icon + label (default i18n `reports.printPdf`).
- onClick opens the confirmation dialog. On `Continue printing` it calls `window.print()`.
- The button is `print:hidden`.

This lets every existing surface drop in `<PrintButton liveUrl={...} />` instead of `onClick={() => window.print()}`.

### C. URL derivation

The dialog needs a per-tournament, environment-correct URL. We already do this elsewhere by reading `window.location.origin` on the client (`invite-link-panel.tsx:34`) — re-use the same pattern via a small helper:

- `src/lib/url/public-url.ts` — `buildPublicTournamentUrl(slugOrId, subPath?)` returns `${origin}/public/tournaments/${slugOrId}${subPath}`. Client-only; uses `window.location.origin`.

Mapping per surface (subPath argument):

| Surface | subPath |
| --- | --- |
| Public Standings (`/public/tournaments/<slug>`) | `""` |
| Public Pairings | `/pairings` |
| Public Players | `/players` |
| Public Crosstable | `/crosstable` |
| Reports / Bulk (any report type) | `""` (lands on standings) |
| Dashboard `/tournaments/<id>/players` | `/players` |
| Dashboard `/tournaments/<id>/standings` | `""` |
| Dashboard `/tournaments/<id>/registrations` | `""` |
| Dashboard `/tournaments/<id>/check-in` | `""` |

Each printable page must therefore know `tournament.publicSlug` (or fall back to id when no slug is set). Servers components fetch it already; the slug is passed to the client `<PrintButton>`.

### D. Wire into existing surfaces

1. **Reports toolbar** (`src/components/reports/report-toolbar.tsx`): replace the inline Print button. Add `publicSlug: string` prop on `ReportToolbarProps`; the parent page (`src/app/(dashboard)/tournaments/[id]/reports/page.tsx`) already loads the tournament — pass `tournament.publicSlug ?? tournament.id` through.
2. **Bulk Output dialog** (`src/components/reports/bulk-output-dialog.tsx`): when `outputMode === "print"`, show an inline eco-banner inside the dialog with the live URL + Copy button + QR thumbnail, and route the existing Generate click through the new dialog (or, simpler: rename the Generate label to "Print bundle" only when print mode is selected and pop the confirmation dialog before triggering the bundle print). The bundle-print mechanism stays the same — only the user gate changes.
3. **Public tournament layout** (`src/app/public/tournaments/[slugOrId]/layout.tsx`): add a small print-share row between `<PublicNav>` and `<main>` containing `<PrintButton liveUrl={...} />` and a "Share" button (also opens the same dialog without the Continue-print button). Visible on screen, `print:hidden`.
4. **Dashboard tables** (`/tournaments/[id]/{players, registrations, check-in, standings}`): each page header gets `<PrintButton liveUrl={...} />`. Already existing toolbars stay where they are; the print button slots in alongside.
5. **Browser-driven Ctrl+P** is intentionally *not* intercepted — calling `event.preventDefault()` in `beforeprint` does not actually stop browser printing in Chromium/Firefox/Safari, and trying to is a deceptive UX dark pattern. Instead, every print-styled page now also renders a small print-only banner at the top: `♻ Live: openpairing.org/...` derived from the same helper. The banner is `hidden print:block` so it appears only on the printed sheet — making Ctrl+P printouts self-document the canonical URL.

### E. i18n

Add to `messages/de.json` and `messages/en.json` under a new `print` namespace (alphabetical):

```jsonc
"print": {
  "savePaper": "Papier sparen?",                 // EN: "Save paper?"
  "savePaperDescription": "Nutze stattdessen die Live-Seite auf PC oder Handy.",  // EN: "Open the live page on PC or mobile instead."
  "openOnDevice": "Live-Seite öffnen",
  "copyLink": "Link kopieren",
  "linkCopied": "Link kopiert",
  "qrCode": "QR-Code",
  "continuePrint": "Trotzdem drucken",            // EN: "Print anyway"
  "cancel": "Abbrechen",
  "printShortLabel": "Drucken",
  "printBanner": "Live: {url}"                    // EN: same — no translation needed for the URL itself
}
```

The existing `reports.printPdf` key is reused for the button label.

### F. Print-quality audit (in same PR)

Per the UI/UX-QA-must-be-explicit memory rule, the audit gets:

- **Matrix**: roles { anonymous, arbiter } × pages { 4 public + 4 dashboard tables + 9 representative report types } × locales { DE, EN } × media { print emulation only }.
- **Snapshots**: extend `e2e/tests/ui/print-mobile.spec.ts` (or a new `print-quality.spec.ts` next to it) to call `page.emulateMedia({ media: "print" })`, then `await expect(page).toHaveScreenshot("<page>-<locale>.png", { maxDiffPixelRatio: 0.005 })`. Snapshots commit to `e2e/snapshots/print/` (or wherever Playwright places them by default — match the existing convention).
- **Heuristic sweep** (sceptical): walk each page on a manual A4 print preview during dev and check for: (1) any chrome (nav, footer, sidebars, language switcher) leaking into print, (2) tables with clipped right edge, (3) cells wrapping mid-word, (4) `<th>` rows orphaned from `<tbody>` after a page break, (5) pre-existing dark-mode background bleeding, (6) overlapping page-break-after rules, (7) the new ♻ banner being visible on screen by accident. Fix anything found.
- **a11y**: `axe` run on the dialog itself (`@axe-core/playwright`) — focus trap, button labels, role attributes. Already covered by AlertDialog primitive but verify via a single test.
- **Test gate**: `npm run test:e2e:ui` must include the new spec; CI run optional but local pass required before merge.

Anticipated fixes from the audit (based on quick code read — confirm/expand during implementation):

- `globals.css` has print rules that force `font-size: 11pt` and `table { font-size: 9pt }` — fine, but the new ♻ banner needs its own size rule (~9pt) so it doesn't dominate the page.
- `print.css` for reports has `@page { margin: 12mm 15mm; size: A4 }` while `globals.css` repeats the same — confirm there's no override conflict.
- Crosstable already declares `@page { size: A4 landscape }` (`crosstable/page.tsx:94`) — verify the dashboard reports crosstable matches.
- Game-protocol and match-protocol use `print:break-after-page` — verify each protocol fits on one page, no double break.
- Name-cards use `print:min-h-[13cm]` — verify on US Letter as well as A4 (or document A4-only).

### G. Plan-file location

Per memory rule, the finalized plan lives at `docs/plans/save-paper-print-confirmation.md` (this file).

## Files modified / added

### New
- `src/components/print/print-confirm-dialog.tsx` — the dialog (client component).
- `src/components/print/print-button.tsx` — Button + dialog wrapper.
- `src/components/print/print-banner.tsx` — `hidden print:block` banner used at the top of each print-styled page.
- `src/lib/url/public-url.ts` — URL helper.
- `src/components/print/__tests__/print-confirm-dialog.test.tsx` — Vitest unit tests (rendering, copy, continue, cancel, ESC).
- `e2e/tests/ui/print-quality.spec.ts` — Playwright snapshot + chrome-leak tests.

### Modified
- `src/components/reports/report-toolbar.tsx` — accept `publicSlug`, swap `window.print()` for `<PrintButton>`.
- `src/components/reports/bulk-output-dialog.tsx` — accept `publicSlug`, gate Print bundle generation behind the dialog (or inline the eco section when print is selected).
- `src/app/(dashboard)/tournaments/[id]/reports/page.tsx` — pass `tournament.publicSlug ?? tournament.id` to `<ReportToolbar>` and `<BulkOutputDialog>`.
- `src/app/public/tournaments/[slugOrId]/layout.tsx` — render `<PrintButton>` and `<PrintBanner>`.
- `src/app/(dashboard)/tournaments/[id]/players/page.tsx`, `…/standings/page.tsx`, `…/registrations/page.tsx`, `…/check-in/page.tsx` — render `<PrintButton>` + `<PrintBanner>`.
- `messages/de.json`, `messages/en.json` — add `print.*` namespace.
- `src/app/help/content.ts` — extend the player section "Mobile & druckfreundlich / Mobile & Print-Friendly" item to mention the new dialog and the live URL.

### Existing utilities to reuse
- `src/components/ui/alert-dialog.tsx` — wraps the Save-Paper dialog.
- `src/lib/qr.ts:55` — `generateQRCodeDataURL` (currently server-only? It's a thin wrapper — can be invoked client-side too since `qrcode` is isomorphic; if not, inline `QRCode.toDataURL` directly in the client component).
- `src/components/tournament/invite-link-panel.tsx:42` — copy-to-clipboard pattern.
- `sonner` `toast` — feedback on copy.

## Verification (test everything)

Per the UI/UX-QA-must-be-explicit memory rule, verification is explicit and broad:

### Automated
1. `npx tsc --noEmit` clean.
2. `npm run lint` — no new warnings in changed files.
3. `npm test` (Vitest):
   - `print-confirm-dialog.test.tsx` — dialog opens, renders URL + copy + QR data URI + continue/cancel; ESC closes; Copy writes to `navigator.clipboard` (mocked); Continue calls the passed-in callback.
   - `print-button.test.tsx` — clicking the button opens the dialog; default label uses i18n.
   - `public-url.test.ts` — slug & subPath composition; falls back to id when slug is null; uses `window.location.origin`.
4. `npm run test:e2e:ui` (Playwright):
   - Existing `print-mobile.spec.ts` continues to pass.
   - New `print-quality.spec.ts`:
     - For each page in the matrix, emulate print and snapshot. Baseline images committed.
     - Assert chrome (nav, footer, language switcher, toolbars) is hidden in print on every page.
     - Assert the new ♻ banner is `display: block` in print and `display: none` on screen.
     - On the Reports page, click `<PrintButton>` and assert: dialog opens, URL is correct, QR image present (non-empty `<img src="data:image/png…">`), Cancel does not call `window.print`, Continue does call it (spy on `window.print`).
     - axe scan on the open dialog reports zero serious violations.
5. `npm run build` — no regressions in route compilation.

### Manual heuristic sweep (sceptical)
6. Dev server, log in as arbiter, run `npm run seed` to get test tournaments.
7. For each surface { Reports, Bulk, Public Standings, Public Pairings, Public Players, Public Crosstable, Dashboard Players, Dashboard Standings, Dashboard Registrations, Dashboard Check-in } × locale { DE, EN }:
   - Click `PrintButton` (or Ctrl+P for public-direct path) → Save-paper dialog appears with the correct URL → QR scans on a phone → resolves to the same URL → Cancel works → Continue triggers print preview → preview is clean (no chrome leak, no clipped table, page breaks at table rows).
   - Resize: 375 px, 768 px, 1280 px — `PrintButton` stays usable; on mobile it doesn't push the toolbar offscreen.
8. Print to PDF on each surface and eyeball the PDF in macOS Preview / Chrome PDF viewer:
   - Tournament name visible at the top.
   - ♻ banner with live URL appears at the very top, ~9pt, single line.
   - Tables fit A4 width (or A4 landscape for crosstable).
   - No black solid fills (dark mode bleed).
9. a11y manual: tab through the dialog with keyboard only, screen-reader announces title + description + URL + button labels, ESC closes.

## Out of scope

- Intercepting browser-driven Ctrl+P (cannot be reliably blocked; we use the print-only banner instead).
- Restyling the existing reports — only fixes for issues exposed by the audit.
- New report types or new content. The audit changes layout/typography only.
- Admin pages, login/register pages, help page itself — not user-printable workflows.
- Disabling print outright. The user wants discouragement, not removal.
