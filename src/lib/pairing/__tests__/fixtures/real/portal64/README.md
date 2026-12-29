# Portal64 oracle: pairing tables

Computed outputs of Portal64's `includes/pairing.php` (the league portal of the
Schachverband Württemberg before nuLiga), used by
`../../../portal64-schedules.test.ts` (findings P1–P3 in
`docs/plans/team-leagues-diff-findings.md`, "Portal64 oracle").

- **Source**: a local, read-only checkout of the Portal64 repository
  (`PORTAL64_DIR`, default: `portal64` beside the repository checkout), git commit
  `8559ccc2be5a8c866a1434ce5a928c02fece6e40` (2023-05-07). No Portal64 code is
  copied here: the oracle loads it from the mounted checkout at run time.
- **Recorded**: 2026-12-19 (re-recorded 2026-12-20 without the hard-coded
  tables), PHP 7.4 (`php:7.4-cli`), by
  `npx tsx scripts/portal64-oracle/run.ts --only pairing`
  (see `scripts/portal64-oracle/README.md`).
- **Content**: `schedules.json` — for 3–20 teams and each pairing mode bit
  flag pairing.php computes (1 swap home, 2 last two rounds swapped, 4 double
  round robin, 16 rounds 6 and 7 swapped, 32 mirrored return leg, 64 central
  last round, and combinations), the pairs of every round as draw numbers
  (`home-away`; a number above the team count is the bye). Numbers only, no
  names. The modes that read a table written out in pairing.php (8, 1048576)
  are not recorded: their answer would be Portal64's table itself (final
  review B4; `PAIRING_COMPUTED_BITS` in `scripts/portal64-oracle/generate.ts`,
  pinned by `src/lib/tiebreak/__tests__/portal64-golden-inputs.test.ts`).
  `meta.inputsSha256` is the hash of the generated inputs the file answers.
- `expectations.json` — per mode and team count, how the table relates to
  OpenPairing's Berger schedule, the invariant violations of Portal64's own
  tables and where a team gets three home / away matches in a row, each with
  its finding id.

Re-record with `npx tsx scripts/portal64-oracle/run.ts --only pairing`;
`npm run portal64:check` (or `RUN_PORTAL64_DIFF=1 npx vitest run src/lib/tiebreak/__tests__/portal64-oracle-live.test.ts`)
fails when the recorded file is stale; a plain `npm test` fails when
`generate.ts` no longer produces the recorded inputs.
