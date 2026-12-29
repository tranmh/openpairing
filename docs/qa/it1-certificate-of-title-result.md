# QA matrix — IT1 Certificate of Title Result

Tracks manual verification for the new **IT1 (Certificate of Title Result)**
report. Brings swiss-manager in line with SwissChess's "Turnierauswertung →
FIDE Report: Certificate of Title Result (IT1)" export.

The report is generated from the same FIDE norm logic as the Norm List / IT3
reports (`src/lib/fide/title-certificate.ts`). One certificate is produced per
player who achieved at least one title norm, listing every rated game, the
average opponent rating (Ra), the rating performance (Rp) and the norm(s)
achieved with their required performance.

## Surfaces

- **S1** Reports page — report-type selector lists **Certificate of Title
  Result (IT1)** (`/tournaments/<id>/reports`), only for individual,
  FIDE-rated tournaments
- **S2** Reports page — IT1 rendered HTML/print view (selector → `?type=it1`)
- **S3** Excel export — toolbar **Excel** button with IT1 selected
  (`/api/tournaments/<id>/export/excel?type=it1`), one worksheet per achiever
- **S4** Bulk output dialog — IT1 checkbox present; included in both **Print**
  and **Excel** bulk output
- **S5** Empty state — tournament with no norm achievers shows the "no title
  results" message (HTML) / single "No title results" sheet (Excel)

## Availability rules (same as Norm List)

- Visible only when `tournamentType ∈ {SWISS, ROUND_ROBIN, WAM}` **and**
  `ratedFide === true`.
- Hidden for team and knockout tournaments, and for non-FIDE-rated events.

## Roles

- **anon** — no access to dashboard reports (redirect to login)
- **ARBITER-own** — tournament owner
- **ARBITER-other** — non-owner arbiter (access governed by
  `requireTournamentAccess`)
- **ADMIN** / **SUPER_ADMIN**

## Viewports

- 375 px (mobile) — games table scrolls horizontally (`overflow-x-auto`)
- 768 px (tablet)
- 1280 px (desktop)

## Locales

- `de` (default) · `en` · `fr` · `ro` — all `it1.*` keys present (parity test
  green)

## Matrix

For each `(surface × role × viewport × locale)` cell, confirm:

1. The IT1 option appears/hides correctly per the availability rules above.
2. The HTML view renders one certificate per achiever; page breaks separate
   certificates when printing.
3. Each certificate shows: player block (name+title, FIDE ID, federation, DOB,
   rating, norm achieved), tournament block, games table (Rd / Opponent / FIDE
   ID / Fed / Title / Rating / Color / Result), summary (games, score, Ra, Rp,
   per-norm required performance), and a signature/date certification block.
4. Excel single export downloads one sheet per achiever; bulk export merges IT1
   sheets alongside other selected reports.
5. Empty-state copy is localized and the Excel file still opens (one sheet).
6. Numbers match the Norm List / IT3 reports for the same tournament.

## Automated coverage

- `src/lib/fide/__tests__/title-certificate.test.ts` — norm achiever produces a
  certificate; per-game details + round order; non-achievers excluded; forfeits
  and byes ignored; empty input.
- i18n parity + key-usage tests cover the new `it1` namespace and
  `reports.it1Report` across all four locales.
