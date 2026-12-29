# Portal64 oracle: lineup rules

Computed outputs of Portal64's result-report observers
(`includes/ergebnis/observer/*.php`, the league portal of the Schachverband
Württemberg before nuLiga), used by `../../../portal64-lineup.test.ts` and
meant for Phase 4 of `docs/plans/team-leagues.md` (lineup rules); finding P15
in `docs/plans/team-leagues-diff-findings.md`, "Portal64 oracle".

- **Source**: a local, read-only checkout of the Portal64 repository
  (`PORTAL64_DIR`, default: `portal64` beside the repository checkout), git commit
  `8559ccc2be5a8c866a1434ce5a928c02fece6e40` (2023-05-07). No Portal64 code is
  copied here: the oracle loads it from the mounted checkout at run time.
- **Recorded**: 2026-12-19, PHP 7.4 (`php:7.4-cli` + mysqli) and MariaDB 10.6,
  by `npx tsx scripts/portal64-oracle/run.ts --only lineup`
  (see `scripts/portal64-oracle/README.md`).
- `lineups.json` — 51 crafted team-match reports (squad lists, boards,
  guest quota, forfeit cap, earlier forfeits; 17 of them with a club's one
  squad list across teams I–III, the fielding team's number and the `kader`
  Portal64 is given for it) and the rules each observer, run alone, finds
  violated: `{ rule, side, board }`, plus the rank a "too high" message names
  and the count a guest-quota or forfeit-cap message names (shape and rule
  meanings in `../../../_portal64-lineup.ts`). Person ids only, no names, no
  message texts.
  Since the league WTO port, phase 8 (re-recorded 2026-12-22): 36 cases of
  guests per match (`guestRows`: Gastspieler rows of another club, of last
  season, stored twice; 30 seeded) and 36 of forfeits per player
  (`earlierForfeits` with other outcomes and against today's opponent; 30
  seeded) — 123 cases in all.
- `expectations.json` — the cases where OpenPairing's lineup rules
  (`src/lib/league/lineup-rules.ts`, `checkMatchLineups`) disagree with
  Portal64, rule by rule, with the finding (P16–P18, P20, P23, P24; P19 fixed); an unlisted or vanished
  difference fails the test.

Re-record with `npx tsx scripts/portal64-oracle/run.ts --only lineup`;
`npm run portal64:check` fails when the recorded file is stale; a plain
`npm test` (`src/lib/tiebreak/__tests__/portal64-golden-inputs.test.ts`)
fails when `generate.ts` no longer produces the recorded inputs
(`meta.inputsSha256`).
