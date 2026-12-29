# Portal64 oracle

Runs code of **Portal64** — the PHP league portal the Schachverband Württemberg
used before nuLiga — as an oracle for OpenPairing's team-league code, and
records its answers as goldens. Findings: `docs/plans/team-leagues-diff-findings.md`,
section "Portal64 oracle" (P1–P27; the league-rule families of the league WTO port,
phase 8: P22–P27).

Portal64 has no licence to redistribute: **no Portal64 file is copied into
this repository, and nothing from Portal64 is reproduced here beyond its
answers to our own generated cases.** The oracle mounts a local checkout
read-only into a PHP container and loads its classes at run time. Its
configuration files hold live credentials and some files personal data; the
oracle reads neither (the `configuration` class is stubbed, see below).
`php/schema.sql`, `php/stubs.php` and `php/oracle.php` are OpenPairing's own
code, written against Portal64's interface (the table and column names its
queries use, the methods its classes call), not copied from it.

A case whose answer would be data Portal64 holds rather than computes is not
generated: the pairing modes that read a table written out in `pairing.php`
(8, the Bundesliga table; 1048576, the Nuber table) and the one that reads a
league's own table from the database (65536) are left out (final review B4; `PAIRING_COMPUTED_BITS` in
`generate.ts`, pinned by `portal64-golden-inputs.test.ts`).

## Running

```bash
# Record (overwrite) every golden
npx tsx scripts/portal64-oracle/run.ts
# One or more oracles
npx tsx scripts/portal64-oracle/run.ts --only pairing,marker
# Fail (exit 1) if a recorded golden differs from what the oracle answers now
npm run portal64:check            # = npx tsx scripts/portal64-oracle/run.ts --check
# The same from vitest (skipped unless RUN_PORTAL64_DIFF=1)
RUN_PORTAL64_DIFF=1 npx vitest run src/lib/tiebreak/__tests__/portal64-oracle-live.test.ts
```

- `PORTAL64_DIR` — the Portal64 checkout (default: `portal64` beside the repository checkout;
  the PHP code is under `portal64/includes`). Recorded from commit
  `8559ccc2be5a8c866a1434ce5a928c02fece6e40`.
- Needs docker only. `run.ts` builds `openpairing-portal64-oracle:php7.4`
  (`Dockerfile`: `php:7.4-cli` + the `mysqli` extension); for every oracle but
  `pairing` / `marker` it starts a throwaway `mariadb:10.6` (tmpfs, `sql_mode` empty as
  the old MySQL default Portal64 was written for) on a private docker network
  and removes both afterwards. A full run takes about 15 s.
- PHP 7.4: the PHP 5-era code runs on it unchanged (PHP 8 was not tried: it
  turns several PHP 5 idioms the code uses into errors). Its notices are
  counted, not fatal (stderr summary; `ORACLE_VERBOSE=1` lists them). A failed SQL query of Portal64's
  code is fatal (exit 5): an answer computed from a broken query is not
  recorded.
- A normal `npm test` never runs the oracle: the tests compare OpenPairing
  with the recorded goldens. It does check that every golden still answers
  the inputs `generate.ts` produces (`meta.inputsSha256`, the SHA-256 of the
  canonical JSON of the generated inputs, written by `run.ts`;
  `src/lib/tiebreak/__tests__/portal64-golden-inputs.test.ts`, final review
  M7): a generator changed without re-recording fails there, docker or not.
  Whether Portal64 still answers the same needs the oracle (`npm run
  portal64:check`, by hand: CI has no Portal64 checkout).

## Layout

| File | What |
|---|---|
| `run.ts` | generates the inputs (`generate.ts`), runs the container(s), writes / checks the goldens |
| `generate.ts` | the inputs: computed pairing modes × team counts, random seasons (Mulberry32, seeded) + the seven Phase 1 fixtures, sort configurations, marker tables, crafted lineups (with guests per match and forfeits per player since the league WTO port), team lists, late-entry windows, relegation chains, § 15 (6) seasons; `goldenInputs` / `inputsHash` (the hash in each golden's `meta`) |
| `php/oracle.php` | the driver: `php oracle.php <pairing\|marker\|standings\|lineup\|squad\|window\|relegation>`, JSON on stdin → JSON on stdout (the `deduction` golden runs through `standings`) |
| `php/stubs.php` | the stub classes (below) |
| `php/schema.sql` | the tables Portal64's queries read, only the columns they use |
| `php/basedir/config/oracle/dbstructure.xml` | an empty field list for `database::readQuotes()` |

## Goldens

| Oracle | Portal64 code | Golden | Test |
|---|---|---|---|
| `pairing` | `includes/pairing.php` (`pairing::getRound`) | `src/lib/pairing/__tests__/fixtures/real/portal64/schedules.json` | `portal64-schedules.test.ts` |
| `marker` | `includes/tabellenmarker.php` (`tabellenmarker::mark`) | `src/lib/tiebreak/__tests__/fixtures/real/portal64/zones.json` | `portal64-zones.test.ts` |
| `standings` | `includes/ergebnis/anzeigeCommand/svw/Tabelle.php` + `includes/tabellensortierung.php` (+ `pairing.php`, `tabellenmarker.php`) | `src/lib/tiebreak/__tests__/fixtures/real/portal64/standings.json` | `portal64-standings.test.ts` |
| `lineup` | `includes/ergebnis/observer/*.php` on an `ergebnis_meldung` | `src/lib/team/__tests__/fixtures/real/portal64/lineups.json` | `portal64-lineup.test.ts` |
| `squad` | `includes/mannschaftFactory.php` (`isKaderKonsistent`) | `src/lib/league/__tests__/fixtures/real/portal64/squads.json` | `portal64-league-rules.test.ts` |
| `window` | `includes/mannschaftFactory.php` (`isNachmeldungInTime`) | `src/lib/league/__tests__/fixtures/real/portal64/windows.json` | `portal64-league-rules.test.ts` |
| `relegation` | `includes/turnier.php` (`turnier::getAnzAbsteiger`, the real class) | `src/lib/league/__tests__/fixtures/real/portal64/relegation.json` | `portal64-league-rules.test.ts` |
| `deduction` | `svw/Tabelle.php` (`checkByes` / `subtractPoints`), through the `standings` command under `mp-bp` | `src/lib/league/__tests__/fixtures/real/portal64/deductions.json` | `portal64-league-rules.test.ts` |

The league-rule families of the league WTO port, phase 8 (the parity families
of the `feat/league-seasons` branch, re-generated in this harness's shape):
team lists, the late-entry window, relegation counts, § 15 (6), guests per
match and forfeits per player (both in the lineup golden). Festgespielt and
"two lists / a regular in one team / a reserve only in a higher one" have no
Portal64 check that runs (Portal64 keeps one Kader per team; its only
lock-in observer, `festgespieltHessen`, is Hessen's and cannot report): they
are hand-derived from the WTO text in
`src/lib/league/__tests__/fixtures/crafted/wto/` (finding P27).

Each golden carries `meta` (Portal64 commit, PHP and database version, the
hash of its inputs; no date, so `--check` compares contents only) and one
line per case: the input and Portal64's answer. Numbers and ids only — no
names, no message texts.

## What is stubbed, and why each stub is faithful

Portal64's classes reach everything through singletons and a `turnier`
(tournament) object read from the production database. The oracle keeps
Portal64's own logic and replaces only the objects that feed it:

- **`database`** — *not* stubbed for `standings` / `lineup`: Portal64's own
  `database.php` runs, connected to the throwaway MariaDB, so every SQL
  aggregate (the table query of `svw/Tabelle.php`, the observers' counts) is
  Portal64's. The case data is written into the tables Portal64 reads
  (`schema.sql`: `Mannschaft`, `Spieltag`, `Begegnung`, `Gegner`, `Spiel`,
  `Einzelergebnis`, `Kader`, `Gastspieler`) the way its result entry
  (`ergebnis_meldung::speichernErgebnis`) stores a match: `Gegner.Punkte` =
  the board-point sum, `Begegnung.isKampflos` from Portal64's own
  `isSpielKampflos()`, one `Einzelergebnis` row per board and side with the
  outcome's board points and DWZ code. `pairing` and `marker` never touch the
  database; they get a class that is never connected.
- **`configuration`** — returns the connection values above, a `basedir`
  with an empty `dbstructure.xml` (so `readQuotes()` reads no production
  schema) and `startMarkierungAufsteiger` = 2000 (marks every season). The
  real class would read `config/<kunde>/configuration.ini`, which holds live
  credentials.
- **`debuggerLog`** — records failed queries (the real one writes a log
  file); the driver fails on any.
- **`turnier`** — for `relegation`, Portal64's own class runs
  (`ORACLE_REAL_TURNIER`; built without its constructor, `id` / `daten` /
  `Extra` set from the case, the team count from its own query on
  `Mannschaft`); `downFromUpper()` — the teams coming down from the league
  above, which Portal64 computes from its organisation tree and the upper
  league's table — is its cached `_downFromUpper`, set to 0..maxDown in turn,
  and the test reads the answer at the number OpenPairing's planner
  relegates from above. Everywhere else the stub answers exactly the getters the code under test calls,
  from the case: team count, pairing mode (`getMID`), boards, guest quota,
  season, up / down counts, the teams, `Extra` (the sort configuration,
  `maxByes`, penalties `strafenMP` / `strafenBP` per team). Fixed answers:
  `getWettbewerb()` = 0 (a league), `isStichkampf()` = 0, no play-off group,
  `getLastMatchday()` in the past (the season is finished, so the end-of-season
  rules run), no stored table (`checkIfTableExists()` false, `saveTabelle()`
  no-op; `execute(…, 99)` = the table after the last round, computed).
- **`ErgebnisAnzeige`** (board outcomes) — the table's rows are not part of
  the repository; they are reconstructed from the ids `meldung.php`'s switch
  statements name: 1 ½:½, 2 1:0, 3 0:1, 4 +:-, 5 -:+, 6 -:- (forfeit = 4–6).
- **`ergebnis_meldung`** (a reported match) — built without its constructor
  (`ReflectionClass::newInstanceWithoutConstructor`), which would read the
  match from the database, and given the boards, both squads and the outcome
  table directly. Each observer runs alone on a fresh report; its findings
  are read from the private `problemFeld` by reflection and reduced to
  `{ rule, side, board }`, plus the rank a "too high" message names and the
  count a guest-quota / forfeit-cap message names.
- **Squads (`Kader`)** — Portal64 keeps one squad per team (`Kader.MFTID`,
  `Brettnr` 1..n: `getKaderMitNamen`, `verbandsspezifisch/svw/mannschaft.php`);
  OpenPairing keeps one list per club with team numbers. A lineup case with
  a club list carries the fielding team's Kader as the generator derives it
  (`portal64Kader` in `generate.ts`): the entries that may play for team N —
  its regulars, lower teams' regulars, substitutes — in club-rank order,
  numbered from 1; a higher team's regular is not in it. A case without a
  club list gives its squad as the Kader (`Brettnr` = rank). Which observers a
  federation ran is set in its `configuration.ini` (not read); the oracle runs
  the eight plain (SVW) observers, not the `…SVS` / `…NRW` / `…Hessen` variants.
- **Sort configurations** — `mp-bp`, `mp-bp-bw`, `mp-bp-dv-bw`, `mp-bp-so`
  are `tabellenberechnung = "andere"` with `sort1..5` (match points 2/1/0,
  `mpVerlustKL` 0); `svw1` is the SVW preset as Portal64 ships it (no
  `mpSieg` / `mpRemis` in `Extra`: the preset's main table uses a fixed
  2 / 1 / 0 and does not read them — its mini-table does, finding P12 (b)).

- **`mannschaftFactory`** (`squad`, `window`) — built without its
  constructor (which reads the team), with `TID` and Portal64's database.
  `isKaderKonsistent` reads `Turnier.AnzStammspieler` by its own query (the
  `Turnier` table of `schema.sql`); `isNachmeldungInTime` counts the league's
  `Spieltag` rows after `NOW()` (the match days are written relative to the
  database's clock) and refuses by `header()` + `exit`, so each window case
  runs in its own PHP process and its answer is read from a shutdown hook;
  `$auth->getRole()` answers a club role (`oracle_auth`).

Not run: `htdocs/staffel/zurueckziehen.php` (withdrawal rescoring) is a page,
not a function, and cannot run as written (P6 in the findings).
