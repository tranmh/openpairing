# Portal64 oracle: standings and promotion / relegation marks

Computed outputs of Portal64 (the league portal of the Schachverband
Württemberg before nuLiga), used by `../../../portal64-standings.test.ts`
(P4–P13; `portal64-standings-waivers.test.ts` checks that the per-cell
waivers catch a regression) and `../../../portal64-zones.test.ts` (P14); findings in
`docs/plans/team-leagues-diff-findings.md`, "Portal64 oracle".

- **Source**: a local, read-only checkout of the Portal64 repository
  (`PORTAL64_DIR`, default: `portal64` beside the repository checkout), git commit
  `8559ccc2be5a8c866a1434ce5a928c02fece6e40` (2023-05-07). No Portal64 code is
  copied here: the oracle loads it from the mounted checkout at run time.
- **Recorded**: 2026-12-19, PHP 7.4 (`php:7.4-cli` + mysqli) and MariaDB 10.6,
  by `npx tsx scripts/portal64-oracle/run.ts --only standings,marker`
  (see `scripts/portal64-oracle/README.md`).
- `standings.json` — 240 random seasons (seeded Mulberry32: 4–12 teams, 4 / 6
  / 8 boards, single and double round robin, forfeited boards and matches,
  no-shows, a withdrawn team, byes, match / board point penalties,
  promotion / relegation counts) and the seven Phase 1 fixtures
  (`../schachbundesliga`, `../nuliga`, `../../crafted`), each as its input
  (team numbers, board results as codes) and Portal64's final table
  (`ergebnis/anzeigeCommand/svw/Tabelle.php` + `tabellensortierung.php`)
  under five sort configurations: `mp-bp`, `mp-bp-bw`, `mp-bp-dv-bw`,
  `mp-bp-so` and the SVW preset `svw1`. Per team: match points, Buchholz,
  Sonneborn-Berger, wins, matches, the SVW § 15 (6) deduction, withdrawn; per
  configuration: rank, board points, marks. Team numbers only, no names.
- `zones.json` — `tabellenmarker::mark` for tables of 4–16 teams with shared
  ranks at the zone borders, promotion / relegation counts 0–3 in halves.
- `expectations.json` — every cell where OpenPairing differs from Portal64
  (season, team, column — match points, board points, wins, matches, rank,
  mark —, both values and the finding; final review M6): `seasonWaivers`
  for the per-season columns, `waivers` per configuration,
  `unverifiedTieGroups` with OpenPairing's ranks of a tie group Portal64's
  pairwise key cannot be checked on; OpenPairing's own § 15 (6) deductions
  in the residual P8 seasons; and how Portal64's tables of the Phase 1
  fixtures differ from the published ones.
- Each golden's `meta.inputsSha256` is the hash of the generated inputs it
  answers (final review M7).

Re-record with `npx tsx scripts/portal64-oracle/run.ts`; `npm run portal64:check` (or
`RUN_PORTAL64_DIFF=1 npx vitest run src/lib/tiebreak/__tests__/portal64-oracle-live.test.ts`)
fails when a recorded file is stale; a plain `npm test`
(`portal64-golden-inputs.test.ts`) fails when `generate.ts` no longer
produces the recorded inputs.
