# QA checklist — Progress table (Fortschrittstabelle)

Change under test:

- New report type `progress` on `/tournaments/[id]/reports?type=progress` (single + bulk print via the Bulk Output dialog). Hidden for `KNOCKOUT` / `KNOCKOUT_TEAM` in the toolbar and bulk dialog; a hand-typed URL for a KO tournament shows a notice instead of a table.
- Excel export `?type=progress` (single + bulk). Refused (400) for KO types like the crosstable; a multi-stage pipeline gets the stage workbook (same rule as standings/crosstable).
- Public crosstable page `/public/tournaments/[slugOrId]/crosstable` gains a link-based view toggle "Kreuztabelle | Fortschrittstabelle" (`?view=progress`, `aria-current="page"` on the active link, stage tabs keep the view). No toggle for KO tournaments or bracket stages.
- Cell format (SwissChess style): opponent's row number in this table + localized colour letter + compact result (`12w1`, `5s½`); forfeits omit the colour (`3+`, `3-`); byes have no opponent (`+`, `½`, `-`); a round without pairing is blank. Running score under each cell; total in the last column. Team variant: opponent row + board points (`2 2½`), running match points underneath, `+` for a bye, MP + GP totals.

Automated coverage:

- `src/lib/reports/__tests__/progress.test.ts` — builder: positions, colours, byes, forfeits, absent rounds, off-table opponents, pointsAdd, 2-1-0 / 3-1-0 systems, withdrawn players; cumulative == `buildContext` / `buildTeamContext` (randomized, every round prefix).
- `src/lib/reports/__tests__/progress-data.test.ts` — loader: last cumulative == `calculateStandings` / `calculateTeamStandings` totals; round filter (upToRound + stage) matches the standings.
- `src/lib/export/__tests__/excel-progress.test.ts`, `src/app/api/tournaments/[id]/export/__tests__/excel-progress-route.test.ts` — workbook layout, localized labels, per-type routing (SWISS/RR/WAM individual, SWISS_TEAM/RR_TEAM team, KO + KO_TEAM refused, pipeline → stage workbook, bulk).
- `src/components/reports/__tests__/progress-report.test.tsx` — component renders cells, empty state, team variant.
- `e2e/tests/ui/public/progress-table.spec.ts` — toggle + aria-current, axe at 375/768/1280, no horizontal overflow, dashboard report, Excel 200. (Not yet run in CI by the author — run with `E2E_DRIVER=ui`.)

## Tournament types

- [ ] SWISS — individual table (dashboard, Excel, public)
- [ ] ROUND_ROBIN — individual table
- [ ] WAM — individual table (same whole-tournament scope as the crosstable)
- [ ] SWISS_TEAM — team table
- [ ] RR_TEAM — team table
- [ ] KNOCKOUT (all three configurations) — report hidden in toolbar/bulk; URL shows notice; Excel 400; no public toggle
- [ ] KNOCKOUT_TEAM — same as KNOCKOUT
- [ ] Multi-stage pipeline — public: toggle per score stage, none on bracket stages, stage tabs keep `?view=progress`; Excel → stage workbook

## Matrix (role × page × viewport × locale)

### anonymous

- [ ] Public crosstable → Fortschrittstabelle, 375 px, DE
- [ ] Public crosstable → Fortschrittstabelle, 768 px, DE
- [ ] Public crosstable → Fortschrittstabelle, 1280 px, DE
- [ ] Same three viewports, EN (colour letters `w`/`b`)
- [ ] `ar` (RTL): toggle order mirrors, table scrolls inside its box, name column start-aligned
- [ ] `zh` / `ja`: colour letters 白/黑 (黒), column headers fit

### PLAYER (with and without claimed profile)

- [ ] Public page identical to anonymous (no dashboard access to `/tournaments/[id]/reports`)

### ARBITER (owner)

- [ ] Dashboard `?type=progress` at 375 / 768 / 1280 px, DE + EN
- [ ] Print / PDF (single): table fits A4 landscape for ≤ 9 rounds; legend printed
- [ ] Bulk output (print) incl. progress + standings + crosstable
- [ ] Excel single + bulk: two columns per round (code + Σ), Pts column numeric

### ARBITER (not owner, read-only)

- [ ] Dashboard report readable; Excel download works (`requireTournamentReadAccess`)

### ADMIN / SUPER_ADMIN

- [ ] Same as owner ARBITER on a foreign tournament

## Data cases

- [ ] Running score after the last round equals the Pkt./Pts column for every row (incl. a player with `pointsAdd`)
- [ ] Points system 2-1-0 / 3-1-0: running scores use the tournament scale, result symbols stay 1/½/0
- [ ] Withdrawn player: name muted; bye/forfeit after withdrawal shows its symbol but adds no points
- [ ] Bye (`+`), half-point bye (`½`), zero-point bye (`-`), forfeit win/loss (`3+` / `3-`), double forfeit (`3-` both)
- [ ] Late entrant / player without pairing in a round: blank cell, score carried forward
- [ ] Tied players: each has a unique row number; opponents are referenced by row number
- [ ] No completed rounds: empty state ("Noch keine abgeschlossenen Runden.")

## a11y

- [ ] axe WCAG 2 A/AA zero violations on the public progress table at 3 viewports (automated in the e2e spec)
- [ ] Toggle is a `<nav>` with `aria-label` ("Tabellenansicht"), links carry `aria-current="page"`, visible focus ring (`.bg-chip`)
- [ ] Table headers use `scope="col"`; player/team names are row headers (`scope="row"`)
- [ ] Muted running-score text contrast ≥ 4.5:1 in light + dark

## Heuristic sweep

- [x] No hardcoded strings: 15 new `reports.progress*` keys in all 31 locale bundles (parity vitest green)
- [x] Empty state (dashboard + public)
- [x] Mobile overflow: tables live in `overflow-x-auto` / `overflow: auto` boxes; cells `whitespace-nowrap`
- [x] Toggle hidden in print (`print:hidden`)
- [ ] `motion-reduce` not applicable (no animations)
