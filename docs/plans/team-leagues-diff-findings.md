# Team leagues: real-season differential testing — findings

> **Status: IMPLEMENTED** (Phase 1 of `docs/plans/team-leagues.md`)
> Tests: `src/lib/tiebreak/__tests__/league-real-seasons.test.ts` (tables),
> `src/lib/tiebreak/__tests__/league-schedule.test.ts` (schedules),
> `src/lib/tiebreak/__tests__/team-berlin.test.ts` (TEAM_BERLIN)
> Replay helper: `src/lib/tiebreak/__tests__/league-fixture.ts`
> Fixtures: `src/lib/tiebreak/__tests__/fixtures/real/{schachbundesliga,nuliga}/`, `crafted/`
> Fetch script: `scripts/fetch-league-fixtures.ts`
>
> **Reading guide.** Sections F1–F7 and "Portal64 oracle" P1–P27 record what
> was found when each comparison was first made; the rule options they call
> missing were built later (Phases 2, 2b, 3, 4). Where a paragraph is no
> longer the current state it says so (**Superseded**). The current state is
> the P table, the status sections at the end ("Phase 2b status", "Phase 3
> status", "Final review fixes") and the `expectations.json` files the tests
> read.

## Question

Does OpenPairing's team standings code reproduce the final tables that real
chess leagues publish, when it is fed the same board results? Where it does
not, which rule explains the difference, and is it an OpenPairing bug, a rule
option we lack, or a ruling of the league?

## Approach

Five finished seasons were fetched from their publishers on 2026-12-19:

| Fixture | League | Teams / boards | Why |
|---|---|---|---|
| `bl-2024-25` | Schachbundesliga 2024/25 | 16 / 8 | a team withdrawn before round 1; a pair level on MP and BP |
| `bl-2025-26` | Schachbundesliga 2025/26 | 16 / 8 | a complete season, no level pair |
| `svw-oberliga-2024-25` | Oberliga Württemberg 2024/25 (nuLiga) | 10 / 8 | a pair level on MP, BP and the Berlin count |
| `svw-c-klasse-stuttgart-west-2024-25` | C-Klasse Stuttgart-West 2024/25 (nuLiga) | 7 / 4 | odd field (byes), empty seats, a level pair |
| `svw-b-klasse-stuttgart-ost-2024-25` | B-Klasse Stuttgart-Ost 2024/25 (nuLiga) | 5 / 4 | a team withdrawn after round 2; a team that did not come; a double forfeit board |

Each board result is replayed as the `BoardPairing` row OpenPairing would
hold (`league-fixture.ts`: a seat left empty is the present player's
`WHITE_WIN_FORFEIT` against no one, as `buildMatchBoards` writes it; a named
player who did not play is a `*_FORFEIT` between two seated players; `-:-`
with both seats empty is no row). OpenPairing then computes every match score
from the boards (`calculateTeamMatchScore`), builds the team context
(`buildTeamContext`, MATCH_POINTS_2_1_0, a bye worth nothing) and ranks the
teams (`rankTeamStandings`, the pure core of `calculateTeamStandings`). Rank,
match points and board points are compared with the published table.

Every fixture is replayed with the common order **MP → BP → Berlin count**
(`TEAM_GAME_POINTS`, `TEAM_BERLIN`), and with the league's own regulation
where it differs. Each difference is listed in the producer's
`expectations.json` (`knownDifferences`, with the finding number and the rule);
an unlisted or vanished difference fails the test.

Starting ranks (OpenPairing's last-resort order) follow the team names, so a
level pair is never put into the published order by accident; level teams
show as a shared rank.

## Result in one line

All 299 published match scores are reproduced exactly. With each league's
own regulation as the chain (SVW: the preset with § 15 (2) and § 8 (2); SBL:
MP, BP, shared place) every table is reproduced in rank, match and board
points, except the Schachbundesliga site's order of one shared place (F3, a
presentation choice). The common order MP → BP → Berlin count differs where
it is not the league's order (F1) or lacks the § 8 (2) strike (F2). The
matches column differs where a match has no result (F2, F6). No OpenPairing
bug was found. (Phase 1 wrote "three of the five tables" and "a rule option
OpenPairing lacks (F1, F2)": **superseded** — F2's strike, F4 and F5 were
built in Phase 2 / 2b.)

## Findings

### F1 — SVW: the direct encounter decides before the Berlin count (rule option exists)

- **Where**: Oberliga Württemberg 2024/25. SF HN-Biberach 1 (T05) and SK
  Wernau 1 (T06) finish on 9 MP / 34.5 BP; their Berlin counts are equal too
  (163.5 each). Published: HN-Biberach 5th, Wernau 6th. MP → BP → Berlin count
  gives both 5th (shared).
- **Rule**: SVW Wettkampf- und Turnierordnung § 15 (2): MP, then BP, then "aus
  den direkten Begegnungen primär die Mannschafts-, sekundär die Brettpunkte
  und dann die Berliner Wertung", then lot. HN-Biberach won the direct match
  7:1.
- **Classification**: rule option, already available. The chain
  `TEAM_GAME_POINTS, TEAM_DIRECT_ENCOUNTER, TEAM_BERLIN` reproduces all three
  SVW tables (except F2). Not a bug: MP → BP → Berlin count is simply not the
  SVW order. Implication for Phase 2: a league season should carry its
  regulation's tiebreak order as a preset (SVW: MP, BP, DE, Berlin count; SBL:
  MP, BP, shared).
- **Also**: in the C-Klasse Stuttgart-West the level pair (6 MP / 12.5 BP) is
  ordered the same way by the direct encounter (3:1) and by the Berlin count
  (35 : 29), so both orders reproduce it.

### F2 — SVW: a team withdrawn with < 50% played has its matches struck (rule option built in Phase 2)

> **Superseded classification**: the option exists now
> (`Tournament.leagueStrikeWithdrawnPercent`, on in the SVW preset); the
> fixture's "SVW preset" chain reproduces the B-Klasse table exactly. The
> two chains without it keep the differences below, and since the final
> review also the matches column of SV Backnang 4 and Sulzbach 3 (3 published,
> 4 in OpenPairing: the struck match still counts).

- **Where**: B-Klasse Stuttgart-Ost 2024/25. SF Oeffingen 3 (T05) lost its
  first two matches without a player coming (4:0 for Schach-Pinguine Sulzbach 3,
  0:4 for SV Backnang 4) and withdrew. The table shows Oeffingen with 0 games
  and strikes both results: Backnang 4 MP / 8 BP (OpenPairing 6 / 12),
  Sulzbach 1 MP / 2 BP (OpenPairing 3 / 6). With the struck 4:0 counted,
  Sulzbach draws level with SV Schwaikheim 3 (3 MP / 6 BP, their match 2:2)
  and passes it on the Berlin count of the forfeit win: ranks 3 and 4 swap.
- **Rule**: SVW WTO § 8 (2): if a team withdraws after the start of a round
  robin, its matches are struck when fewer than 50% were played; otherwise the
  unplayed ones count as lost by forfeit. OpenPairing has one rule for a
  withdrawn team (`tiebreak/withdrawal.ts`): it keeps what it played, and its
  opponents keep their results — the "≥ 50%" branch of § 8 (2), always.
- **Classification (Phase 1)**: rule option we lack (an "annul the withdrawn
  team's results" switch, or the 50% threshold as a setting); the
  double-forfeit workaround was the answer then. **Superseded**: built in
  Phase 2 as the 50 % threshold setting (see the note above).
- **Also**: nuLiga's round pages leave out the two matches Oeffingen never
  reached (rounds 3 and 5), so the published fixture list breaks "every pair
  meets once" (recorded as `missingPairs`).

### F3 — Schachbundesliga: shared place in the rules, an order on the website (publisher's choice)

- **Where**: Schachbundesliga 2024/25. SV Deggendorf (T10) and SC
  Heimbach-Weis-Neuwied (T11) finish on 10 MP / 51 BP; their match was 4:4.
  The website lists Deggendorf 10th and Heimbach 11th.
- **Rule**: SBL Turnierordnung 17.1: MP, BP, then the place is shared; 17.2
  applies the direct encounter (then a play-off) only to the title and the
  relegation places — 10th is neither. Replayed with the regulation's order
  (MP, BP), OpenPairing shares 10th place; the website's order is the one the
  Berlin count gives (230.5 : 208), so MP → BP → Berlin count reproduces the
  website exactly.
- **Classification**: site-specific presentation (the published order
  carries no meaning under TO 17.1). Not a bug. Recorded as a known difference
  of the TO 17.1 chain only.

### F4 — SVW: board points deducted from wins by forfeit (rule option built in Phase 2b)

> **Superseded classification**: built as `Tournament.leagueForfeitDeduction`
> (with `leagueDeductionTitle`), following the regulation text; compared
> with Portal64's own implementation in P8.

- **Rule**: SVW WTO § 15 (6): for each 8:0 won because the opponent did not
  come (or fielded an ineligible player), up to 3½ BP are deducted in the
  final table "wenn es sich um Titel, Auf- oder Abstieg handelt und
  Mannschaften dadurch nach Brettpunkten gleichziehen können", keeping at least
  the BP actually played; § 15 (7) scales it to fewer boards. The plan's
  "forfeit win counts as BP actually scored, minimum boards/2 + ½" is the same
  idea.
- **Evidence**: B-Klasse Stuttgart-Ost: SV Backnang 4 and SC Winnenden 3 tie on
  4 MP for the title; Backnang's 8 BP include a 4:0 because Sulzbach did not
  come. Deducting all of the 1½ allowed for 4 boards would put Winnenden (7 BP)
  first; the published table has Backnang first on 8 BP. Deducting only until
  the two are level and then applying § 15 (2) (direct encounter 3:1 for
  Backnang) also gives Backnang first. So the table cannot tell whether the
  rule was applied; it is consistent with OpenPairing, which lacks it.
- **Classification (Phase 1)**: rule option we lack; no fixture needs it, so
  it was not built in Phase 1 (**superseded**, see above). The design it
  proposed: a pure option of the BP / Berlin
  tiebreak, applied only between teams it can bring level, with the minimum
  win (boards/2 + ½) and the BP actually played as the floor.

### F5 — SVW: the Berlin count of the direct encounters only (rule option built in Phase 2b)

> **Superseded classification**: built as the `TEAM_BERLIN` parameter
> `directEncounterOnly` (on in the SVW preset); compared with Portal64 in P9.

- **Rule**: SVW WTO § 15 (2) applies the Berlin count to the direct encounters
  of the tied teams; § 17 (4) (women's championship play-offs) sums it over the
  matches of a play-off. TEAM_BERLIN sums it over all of a team's matches
  (the task's definition; the knockout tiebreak uses it per match).
- **Evidence**: in none of the three SVW groups did a tie of the published
  table survive MP, BP and the direct encounter's MP and BP, so the two
  definitions never had to differ there.
- **Classification (Phase 1)**: rule option we lack, to be added as a
  parameter of TEAM_BERLIN (**superseded**: `directEncounterOnly`).

### F6 — Schachbundesliga: a team withdrawn before round 1 (reproduced)

- **Where**: Schachbundesliga 2024/25, SK Doppelbauer Turm Kiel (T16): its 15
  scheduled matches have no result; the table lists it last with 0 games and
  every other team with 14 matches (TO 15.3: "bleibt ihr Platz unbesetzt").
- **Replay**: each Kiel match is a 0–0 without boards (OpenPairing's "neither
  team came"), Kiel is withdrawn. MP, BP and ranks match. In OpenPairing
  itself, a team withdrawn before the schedule is written is left out of it
  (`rr-team.ts` schedules the eligible teams), which gives the other teams a
  bye instead — the same table, since a bye is worth nothing in these leagues
  (`matchPointsForBye` 0, `pointsForBye` 0). A team withdrawn after the
  schedule was written needs the 0:0 entry by hand (see F2's workaround).
- **Classification**: reproduced; no change needed. The "played" column is
  compared since the final review (minor c): OpenPairing's context counts
  the 0–0 rows as matches (15 per team, published 14), listed as known
  differences of F6 in `real/schachbundesliga/expectations.json`. OpenPairing
  shows no matches column, so nothing visible differs.

### F7 — Match scores from the boards (reproduced)

All 299 published match scores (two Bundesliga seasons, three SVW groups)
equal OpenPairing's `calculateTeamMatchScore` of the replayed boards,
including single forfeited boards with both players named, boards with an
empty seat on either side, a whole team not coming, and a double forfeit
(`-:-`) that scores for neither side.

## Schedules (informational)

`league-schedule.test.ts` holds the published fixture lists and OpenPairing's
Berger schedule (`generateRoundRobinSchedule`, as `round-generation/rr-team.ts`
uses it) to the same invariants: every pair meets exactly once per cycle, a
team plays at most once per round, a team's home and away matches differ by at
most one. OpenPairing's schedule keeps them for 3–12, 14 and 16 teams, one and two
cycles;
every published list keeps them (the B-Klasse except its two left-out matches,
F2).

How the published lists relate to a Berger table (pinned in `expectations.json`
→ `schedule`):

| Fixture | Berger table, teams renumbered, same round numbers and home / away | Berger table in some round order |
|---|---|---|
| SVW Oberliga 2024/25 (10 teams) | yes | yes |
| SVW C-Klasse Stuttgart-West (7 teams) | yes | yes |
| SVW B-Klasse Stuttgart-Ost (5 teams) | no (two matches left out) | no |
| Schachbundesliga 2024/25, 2025/26 (16 teams) | no | no |

- **SVW (nuLiga)**: the schedule is OpenPairing's own Berger table once the
  teams are given the right numbers (the league's draw numbers). So the
  existing generator reproduces SVW schedules: `rr-team.ts` numbers the teams
  by starting rank (`rrSortOrder` "rank"), so starting ranks set to the draw
  numbers give the published pairings and home / away. A league season should
  take the draw numbers as an explicit input. Round numbers are not dates: Oberliga round 1 was played last
  (13.04.2025, a central final day) — per-match dates (Phase 3) must be
  independent of the round number.
- **Schachbundesliga**: not a circle-method (Berger) table in any round order.
  The league plays double-round weekends at a host ("Ausrichter"): four teams
  meet at one venue and play two rounds (round 1: A–B, C–D; round 2: B–C, D–A),
  the other two pairs of that block meet another weekend. The host is often not
  the home team. OpenPairing has no such generator; the plan lists "central
  round weekends with a host distinct from the home team" as later work. Such a
  schedule would be entered by hand (a manual round robin) or imported.

## Crafted fixtures

`crafted/` holds two hand-built seasons in the same format whose tables were
worked out by hand: `level-mp-bp-berlin` (two pairs level on MP and BP with a
drawn direct encounter, separated only by the Berlin count) and
`forfeits-byes-withdrawal` (5 teams with a bye per round, a forfeited board, a
team not coming, a double-forfeit board, a team withdrawn after round 3).
OpenPairing reproduces both exactly.

## How to run

```bash
npx vitest run src/lib/tiebreak/__tests__/league-real-seasons.test.ts src/lib/tiebreak/__tests__/league-schedule.test.ts
# Refresh a fixture (raw pages cached outside the repo; they carry real names)
npx tsx scripts/fetch-league-fixtures.ts --cache /tmp/league-cache --only svw-oberliga-2024-25
```

## Future work

- ~~Phase 2: regulation presets per season (F1 order; F3 shared places), the
  withdrawn-team rule of F2 as a season setting, F5 as a TEAM_BERLIN parameter,
  F4 if a league needs it.~~ Done (Phases 2 / 2b).
- More producers once the league model exists: other nuLiga federations
  (Baden, Bayern, NRW), the 2. Bundesliga groups, a double round robin
  (e.g. SVW E-Klasse Stuttgart-Ost 2024/25, 6 teams, 10 rounds).

## Portal64 oracle (P1–P27)

> Harness: `scripts/portal64-oracle/` (README: how to run, PHP 7.4 + MariaDB
> 10.6 in docker, what is stubbed and why). Tests:
> `src/lib/pairing/__tests__/portal64-schedules.test.ts`,
> `src/lib/tiebreak/__tests__/portal64-standings.test.ts`,
> `src/lib/tiebreak/__tests__/portal64-zones.test.ts`,
> `src/lib/team/__tests__/portal64-lineup.test.ts`, live mode
> `src/lib/tiebreak/__tests__/portal64-oracle-live.test.ts`
> (`RUN_PORTAL64_DIFF=1`). Goldens: `fixtures/real/portal64/` next to each test.

**Question.** Portal64, the PHP league portal of the Schachverband Württemberg
before nuLiga (local checkout, commit `8559ccc2`, 2023), computed schedules,
final tables, promotion / relegation marks and lineup checks for SVW leagues
for years. Where does OpenPairing agree with it, and where they differ, who
follows the written rule?

**Approach.** Portal64's own classes run unchanged in a container (the
checkout mounted read-only, nothing copied) and answer generated inputs; the
answers are recorded. Normal `npm test` compares OpenPairing with the
recordings; every difference must be explained by a finding below, pinned per
case — for the standings per cell (season, team, column, both values) — in
`expectations.json`: an unexplained difference fails, and so does a listed
one that vanished. Compared: 230 pairing tables (13 modes, 3–20 teams; the
two hard-coded tables of `pairing.php` were removed in the final review, B4);
247 seasons (240 random — 4–12 teams, 4/6/8 boards, single and double round,
forfeited boards, no-shows, withdrawn teams, byes, penalties — and the seven
Phase 1 fixtures) under 5 sort configurations = 1235 tables, 1960 team rows
each; 849 marker tables; 51 lineup reports. Regulations cited: SVW WTO
(Fassung 28.06.2025), DSB Turnierordnung (Stand 01.06.2025), Schachbundesliga
TO (Stand 05.07.2023), FIDE C.05 / C.07.

**Result in one line.** Where both implement the same rule they agree
exactly (Berger table, match and board points from boards, shared places,
promotion / relegation zones); every difference is a different definition, a
rule option OpenPairing lacks, or a Portal64 bug — no OpenPairing bug. (The
one OpenPairing limitation found, P7, was closed in Phase 2b.)

| Id | Topic | Classification |
|---|---|---|
| P1 | standard round-robin table | reproduced |
| P2 | double round robin: no C.05 reversal in Portal64 | Portal64 deviates from FIDE C.05 (OpenPairing right) |
| P3 | pairing modes | **built in Phase 3** for modes 1, 2, 3, 36, 38, 64, 65 (exact); 16 no option; the hard-coded tables (8, 1048576) are not recorded (final review B4) |
| P4 | match points, board points, wins, shared places, matches | reproduced; matches differ only where a match has no result (160 cells, listed) |
| P5 | MP / BP penalties | **closed in Phase 2b** (`TeamPenalty`) |
| P6 | withdrawn team ranked last | **closed in Phase 2b** (`leagueWithdrawnLast`) |
| P7 | withdrawn team's forfeit win after its last game | **closed in Phase 2b for an explicitly stored round** (`Team.withdrawnAfterRound`, named in the withdraw dialog); a withdrawal without a named round keeps the inference |
| P8 | SVW § 15 (6) board-point deduction | **option built in Phase 2b** (`leagueForfeitDeduction`, `leagueDeductionTitle`); agrees in 14 of Portal64's 20 deducting seasons; 3 seasons where Portal64 deducts with nothing at stake, 3 open questions for the SVW |
| P9 | Berlin count of the direct matches | **closed** (`directEncounterOnly`) except one three-team group not verifiable pairwise |
| P10 | Portal64 "DV" vs C.07 art. 6 | different definition; its one season (random-134) now agrees |
| P11 | Portal64 Buchholz / Sonneborn-Berger | different definition |
| P12 | SVW preset `svw1` mini-table | Portal64 bugs (10 seasons with the mini-table chain) |
| P13 | SVW § 15 (2) mini-table vs C.07 subsets | **closed in Phase 2b** (`TEAM_DIRECT_ENCOUNTER` `miniTable`) |
| P14 | half promotion / relegation counts (play-off places) | **closed in Phase 2b** (PLAYOFF marker, exact in every case) |
| P15 | lineup observers | **wired in Phase 4**: 44 of 51 reports agree exactly (boards, team-list places, counts) |
| P16 | a player outside the squad list | different definition (OpenPairing follows the regulation) |
| P17 | an empty board 1 | Portal64 bug (OpenPairing right) |
| P18 | a regular of a higher club team in a lower one | no Portal64 rule (OpenPairing follows the regulation) |
| P19 | guest quota with a guest on two boards | OpenPairing counted seats, Portal64 players (Portal64 right) — **fixed in the Phase 4 review**: the quota counts distinct guest players |
| P20 | forfeit cap: earlier forfeits for this team, at the cap (SVW WTO § 14 (3) S. 4) | OpenPairing follows the WTO text since the league WTO port, phase 4; Portal64 counts this board too and fires above the cap — named known differences (2 crafted; 10 seeded since phase 8) |
| P21 | a withdrawn team and the relegation places (SVW WTO § 11 (3)) | OpenPairing follows the WTO text since the league WTO port, phase 6: the withdrawn team goes down **in addition** to the places; Portal64 lets it take one — per-cell waivers, verified against the old rule; also 15 leagues of the relegation-count oracle (phase 8) |
| P22 | team list beyond 16 players (SVW WTO § 12 (1) S. 2, § 12 (2) S. 9) | no Portal64 rule (OpenPairing follows the regulation): 87 of 91 Kader agree, 4 named differences (phase 8) |
| P23 | guests per match: Gastspieler rows stored twice, quota 0 | Portal64 counts rows and reads quota 0 as "no limit"; OpenPairing counts players and reads 0 as "none" — 31 of 36 reports agree, 5 named (phase 8) |
| P24 | forfeits against today's opponent (SVW WTO § 14 (3) S. 4) | Portal64 leaves out every game against today's opponent (the first leg too); the text counts every forfeit "innerhalb einer Mannschaft" — 9 named (phase 8; 10 more are P20) |
| P25 | the late-entry window (SVW WTO § 12 (2) S. 6) | different definition: Portal64 counts match days after now, OpenPairing rounds not played — 84 of 96 agree, 12 named (a round completed early, a round without a match day) (phase 8) |
| P26 | relegation counts (SVW WTO § 11) | 237 of 352 leagues agree; 100 differences named by category (the bottom division's places, the ceiling, Portal64's negative counts, withdrawn arrivals, the class below a season, refused seasons) besides 15 of P21 (phase 8) |
| P27 | festgespielt, two lists, a reserve only in a higher team (SVW WTO § 12 (3)) | no Portal64 check runs: hand-derived from the WTO text (17 cases, phase 8) |

### Schedules (`pairing.php`)

Portal64 numbers teams by draw number like OpenPairing; the tables are
compared without relabelling (`_portal64-schedules.ts`), per round as
ordered pairs (home / away) and unordered pairs.

- **P1 — reproduced.** Mode 0 (single round robin) is OpenPairing's Berger
  table (`generateRoundRobinSchedule`, cycles 1) round by round, home and away,
  for every n = 3–20.
- **P2 — Portal64 deviates from FIDE C.05 (OpenPairing right).** Mode 4
  (double round robin) is OpenPairing's two-cycle schedule with the C.05
  Annex 1 reversal of the first cycle's last two rounds undone: Portal64
  plays the return leg straight after the first leg, so for every even n
  (4–20) some team plays three home (or away) matches in a row across the
  turn of the cycle; OpenPairing never does (asserted for 3–20, one and two
  cycles). Portal64's "last two rounds swapped" flag (2) does not help in
  double mode — it swaps the return leg's last two rounds (modes 6, 7, 38 still
  have runs of three for even n ≥ 6). Only the mirrored return leg (32,
  mode 36) avoids it. C.05 Annex 1 asks for the reversal precisely to avoid
  the run; OpenPairing's behaviour is the regulation's.
- **P3 — options (built in Phase 3, see "Phase 3 status").** Swap home (1),
  last two rounds swapped (2), central last round (64), mirrored return leg
  (32) are options of OpenPairing's Berger generator now and agree exactly;
  rounds 6/7 swapped (16, n ≥ 7) is the same rounds in another order and has
  no option. A league needing another fixed table enters it by hand or
  imports it. Exact classes per mode and n in
  `src/lib/pairing/__tests__/fixtures/real/portal64/expectations.json`.
  (Phase 1 also compared `pairing.php`'s two tables written out in its source,
  the Bundesliga table (8) and the Nuber table (1048576): **removed in the
  final review (B4)** — their recorded answer was the table itself, so they
  are neither generated, recorded nor described here any more.)

### Standings (`svw/Tabelle.php` + `tabellensortierung.php`)

The five configurations and OpenPairing's chain for each (`CHAINS`):
`mp-bp` → TEAM_GAME_POINTS; `mp-bp-bw` → + TEAM_BERLIN; `mp-bp-dv-bw` →
+ TEAM_DIRECT_ENCOUNTER, TEAM_BERLIN; `mp-bp-so` → + TEAM_SONNEBORN_BERGER;
`svw1` (the SVW preset) → TEAM_DIRECT_ENCOUNTER, TEAM_BERLIN. For each table,
`compareSeason` first compares match and board points, then emulates the
Portal64 rule a finding names on OpenPairing's side (penalties, withdrawn
last, the § 15 (6) deduction) and finally checks that every remaining
difference is the order inside a group level on MP and BP — and, for each
such group, that Portal64's order follows Portal64's own definition restated
on OpenPairing's numbers (`portal64PairwiseKey`, `directKeys`).

Tables equal in every cell (current, final review): mp-bp 218, mp-bp-bw
217, mp-bp-dv-bw 218, mp-bp-so 208, svw1 211 (of 247 each); leaving out the
matches column (P4): 241, 240, 241, 230, 232. (Phase 1, before the Phase 2b
options and with fewer columns: 175, 157, 168, 168, 165 — **superseded**.)

- **P4 — reproduced.** Match points (2/1/0, a forfeited match 0), board
  points and wins agree for every team of every season once P5, P7
  and P8 are accounted for; the matches column too, except where a match has
  no result (struck, or not played: a 0–0 without boards in the replay, which
  OpenPairing's context counts and Portal64 does not — 160 cells in 23
  seasons, listed in `seasonWaivers`; compared since the final review, before
  it `wins`, `played` and the marks were recorded and not compared), including byes (worth nothing), double forfeits,
  no-shows and double round robins. Shared places agree (Portal64's
  `platzvergabe` = OpenPairing's shared rank). Portal64's tables of the Phase 1
  fixtures differ from the published ones exactly as OpenPairing's did (F1,
  F2, F3; pinned in `phase1FixturesVsPublished`) — in particular Portal64 does
  not strike the matches of the B-Klasse team withdrawn with < 50 % played
  either (F2, SVW WTO § 8 (2) Satz 4).
- **P5 — option OpenPairing lacked (closed in Phase 2b: `TeamPenalty`; the
  emulation below is superseded).** Portal64 deducts match / board point
  penalties (`strafenMP` / `strafenBP` in the team's `Extra`) from the table;
  OpenPairing has no penalty (35 seasons). The DSB TO H-2.7.1 Satz 2 (a team
  that culpably does not come: two further match points deducted) and the
  SBL TO need one. Emulated by subtracting the penalty from OpenPairing's
  totals; the order then agrees.
- **P6 — option OpenPairing lacked (closed in Phase 2b:
  `leagueWithdrawnLast`; the emulation below is superseded).** Portal64 sorts a withdrawn team last
  (sort key `zurueckgezogen` first), whatever its points (20–21 seasons per
  configuration); OpenPairing ranks it by its points and marks it. SBL TO 15.3
  ("Zurückgezogene Mannschaften gelten als Letztplatzierte") and SVW WTO § 8
  (3) (a withdrawn team is relegated) both want it last; Phase 2's
  `divisionZones` already relegates a withdrawn team, but the table order is
  still OpenPairing's. Emulated by ranking active and withdrawn teams apart.
  Portal64's rescoring page for a withdrawal (`htdocs/staffel/zurueckziehen.php`,
  § 8 (2)) cannot run as written (a misspelt table name `Begegenung`, a
  missing comma in its SQL, a wrong loop variable) and was not run.
- **P7 — OpenPairing limitation (closed in Phase 2b for a stored round:
  `Team.withdrawnAfterRound`; "reported, not fixed" and the emulation below
  are superseded).**
  random-201: team 6 withdraws after round 10; its last game at the board is
  in round 9, and in round 10 it wins 4:0 because the opponent did not come
  (its own players were there). OpenPairing's withdrawal rule credits a
  withdrawn team nothing after its last *appearance* and does not count a
  forfeit win against empty seats as one (A14), so it drops those 2 MP / 4 BP;
  Portal64 keeps them. SVW WTO § 8 (2): results before the withdrawal stand
  (Satz 6, ≥ 50 % played: only the matches after it count as lost). The cause
  is that OpenPairing infers the withdrawal round from the results; once
  Phase 2 stores the round a team withdrew in, the cutoff should be that
  round. Emulated by crediting every round (`creditCutoffs`).
- **P8 — option OpenPairing lacks (= F4).** SVW WTO § 15 (6): when title,
  promotion or relegation are at stake and teams can draw level, up to 3½
  board points are deducted from a match won 8:0 by forfeit (scaled by § 15
  (7), never below the points actually played). Portal64 implements it
  (`checkByes` / `subtractPoints`: after the last match day, for a team with
  a promotion / relegation mark, until it is level with the team it would
  otherwise pass among the next four places with equal MP; play-off marks
  do not trigger it) — 20 seasons; in each, Portal64's board points are
  OpenPairing's minus at most the deduction Portal64 reports. **Superseded**:
  "OpenPairing does not deduct, emulated by taking Portal64's board points"
  was Phase 1. The option is built (Phase 2b) and agrees in 14 of the 20;
  only the six residual seasons take Portal64's board points, each such
  cell a listed waiver with both values (final review M6; "Phase 2b status").
- **P9 — different definition (= F5).** Portal64's Berlin count (`BW`) counts
  only the direct matches of the two teams compared (`computeBerliner`,
  pairwise); TEAM_BERLIN counts all of a team's matches (DSB TO H-2.6.3:
  "an allen Brettern", over the season). SVW WTO § 15 (2) puts the Berlin
  count among the criteria "aus den direkten Begegnungen", which is
  Portal64's reading. In Phase 1, 31 seasons (mp-bp-bw), 11 (mp-bp-dv-bw),
  9 (svw1) ordered a level pair differently (**superseded**: with
  `directEncounterOnly` only random-134's three-team group under mp-bp-bw
  is left, not verifiable pairwise — listed with OpenPairing's ranks of the
  whole group, `unverifiedTieGroups`).
- **P10 — different definition.** Portal64's `DV` is pairwise: ±1 per direct
  match won / lost by board points, summed over both legs, applied to the two
  teams being compared; TEAM_DIRECT_ENCOUNTER follows FIDE C.07 art. 6 / 13.3
  over the whole tied group (match points first, then board points, subsets
  restart) and reports the number of tied teams ranked behind. For two teams
  the induced order is the same; they part only in groups of three or more
  (random-134, mp-bp-dv-bw: teams 4, 7, 8; a pairwise comparison need not
  be transitive in a group of three, so this group is not verified against a
  Portal64 definition). Values are not comparable; the order is compared.
- **P11 — different definition.** Portal64's Buchholz = the sum of the
  opponents' board points, its Sonneborn-Berger = Σ opponent's board points ×
  2 / 1 / 0 for a match won / drawn / lost (both exactly as restated, in all
  247 seasons); TEAM_SONNEBORN_BERGER (FIDE C.07, team variant) weights the
  opponents' match points. 13 seasons order a level pair differently, each
  as Portal64's own definition says.
- **P12 — Portal64 bugs (`svw1`, judged against SVW WTO § 15 (2)).** The
  preset ranks a tie by a mini-table of the direct encounters (`SpU`), as
  § 15 (2) asks, but: (a) the group is every team with the same *board
  points* as the pair compared (the previous sort key only), not the same MP
  and BP; (b) the mini-table's match points read `mpSieg` / `mpRemis` from
  `Extra`, which the preset's main table ignores (it uses a fixed 2 / 1 / 0),
  so unless a league also stored them a direct win or draw counts 0 (the
  oracle stores none); (c) the Berlin step reads `BW_SpU`, which is never computed
  (its line is commented out), so when the direct Berlin count differs the
  comparison answers "b first" for either argument order and the order is
  whatever the sort makes of it; (d) after the § 15 (6) deduction the
  mini-table is built from the table *before* the deduction (random-183:
  team 3 won the direct match 2½:1½ yet is placed behind team 1 — and
  relegated). 10 seasons (8 in Phase 1; incl. `fixture-bl-2024-25`,
  `fixture-svw-b-klasse-…`, `fixture-level-mp-bp-berlin`), each verified
  against § 15 (2) restated (`directKeys`). OpenPairing's F1 order (direct encounter, then Berlin) is
  the regulation's.
- **P13 — different definition.** random-134 (svw1): three teams level on MP
  and BP; the direct matches give 3 / 3 / 0 MP and 6 / 5 / 1 BP. § 15 (2) as
  Portal64 reads it ranks the group by direct MP, then direct BP (8, 7, 4);
  C.07 art. 6 / 13.3 splits off team 4 by MP and starts again for {7, 8},
  whose one match was drawn 2:2, so the Berlin count decides (7, 8). Both are
  defensible readings of "aus den direkten Begegnungen … Mannschaftspunkte,
  Brettpunkte"; a league that wants the SVW reading needs a mini-table option
  next to C.07's recursive one (**superseded**: built in Phase 2b,
  `TEAM_DIRECT_ENCOUNTER` `miniTable`; random-134 agrees).

### Promotion / relegation marks (`tabellenmarker::mark`)

- **P14 — closed in Phase 2b (PLAYOFF marker).** 849 tables of 4–16 teams
  with shared ranks at the borders, counts 0–3 in halves. Portal64 marks a
  shared rank across a border as a play-off (`aufstiegStichkampf` /
  `abstiegStichkampf`) and reads a half count ("1.5 relegated") as one
  relegated team plus a play-off place. `portal64-zones.test.ts` compares
  `divisionZones` with every case: whole counts (a border tie = `undecided`)
  and half counts (`promotionPlayoff` / `relegationPlayoff`) agree exactly.
  The module is imported statically since the final review (a missing or
  renamed module fails the file; it used to turn into a green `it.todo`). No
  withdrawn team in these tables (the marker never sees one; P6). The marks
  of the standings tables are compared too (final review): they agree except
  in a tie group ordered differently (P9, P11, P12 cells).

- **P21 — a withdrawn team goes down in addition (SVW WTO § 11 (3), league WTO port, phase 6).** `divisionZones` marks a
  withdrawn row RELEGATION on top of the relegation places (also with none) and gives the places to the last active rows;
  Portal64 (and OpenPairing before phase 6) let the withdrawn team take a place, and marked it only in a division with
  relegation places. The harness explains a differing mark as P21 only when the old rule (places minus withdrawn teams;
  a withdrawn row unmarked without places) gives exactly Portal64's mark. 66–72 mark cells per configuration (svw1:
  one more mark cell moved into a P12 tie group); the § 15 (6) borders move with the relegation border, so five more
  seasons are residual P8 (random-047, -144, -173, -193, -197) and random-203 now deducts 1 from team 5 (the
  `p8OpenPairing` / `p8TitleOption` maps in `expectations.json`).

### Lineup rules (result-report observers)

- **P15 — goldens for Phase 4; one Portal64 bug.** 28 crafted reports (51 since the m11 extension below) →
  the rules each observer finds violated, `{ rule, side, board }`
  (`src/lib/team/__tests__/_portal64-lineup.ts`). Compared today with the two
  pure counterparts: `duplicateLineupPlayer` agrees with Portal64's
  double-use check everywhere; `findBoardOrderViolations` (squad rank as the
  rating) agrees with `isReihenfolgeKorrekt` (SVW WTO § 13 (1) a), DSB TO
  H-2.4.5) except for a player outside the squad, which Portal64 — having no
  eligibility observer — reports as an order and "too high" violation
  (listed). Observations for Phase 4: `isNiemandZuHoch` fires when a player
  sits two or more boards below his squad rank; `isEntfaelltZuletzt` never
  checks board 1 (it walks boards 1..n of a 0-based array) — a Portal64 bug
  against SVW WTO § 14 (3) Satz 2 (empty boards at the end), so an empty
  board 1 passes; it reports one violation per staffed board after the gap;
  `isEntfaelltKampflos` wants an empty seat scored as a forfeit (§ 15 (5));
  the forfeit cap (`anzahlKampflose`, `Extra.maxByes`) counts the player's
  earlier forfeits plus this one against the cap, which the SVW's two-forfeit
  rule (§ 14 (3) Satz 4) would set to 2.
  **Phase 4:** `portal64-lineup.test.ts` runs every case through `checkMatchLineups` (every rule on, the case's guest
  quota, forfeit cap, earlier forfeits, team numbers) and compares rule by rule and side by side.
  **Extension (review finding m11):** 23 more reports — 51 in all — and the comparison by value, not presence:
  - *Club lists with team numbers* (17 reports). A club's one squad list across teams I–III (regulars of I = ranks
    1–8, II = 9–16, III = 17–24, substitutes 25–28; one variant with a substitute at rank 9), fielded by team I, II or
    III, home and away. Portal64 keeps one `Kader` per team (`Brettnr` 1..n, `getKaderMitNamen` in
    `verbandsspezifisch/svw/mannschaft.php`), so the generator gives it the fielding team's Kader as the club would
    register it: the entries that may play for that team — its regulars, lower teams' regulars, substitutes — in
    club-rank order, numbered from 1 (`portal64Kader` in `scripts/portal64-oracle/generate.ts`, written from that rule,
    not from OpenPairing's code). `isNiemandZuHoch` names the Kader rank in its message ("gemeldet an: N"); the test
    compares it per board with OpenPairing's `teamListPosition`. The cases separate the team-list place from the club
    rank (club rank 10 on board 4 of team II is place 2: too high; place 2 on board 3 is not), cover lower teams'
    regulars and substitutes above and below, a substitute ranked between team I and team II, and a higher team's
    regular (P18). Everything but P18 agrees: boards and places.
  - *Empty boards by position* (4 reports, two gaps, gap at board 2, gaps in the middle and at the end, board 1 and
    5). `isEntfaelltZuletzt` names no board but reports one message per staffed board after its first gap, so k
    messages are the side's last k staffed boards; OpenPairing names each empty board above the last staffed one, so
    its first gap is the lowest board named. Compared: the staffed boards after the first gap. Agrees except board 1
    (P17).
  - *Guest quota and forfeit cap by count.* The count each message names ("(N)") is recorded and compared with
    OpenPairing's `params.count` (forfeit cap per board). Agrees (a guest on two boards: P19, fixed).
  45 of the 51 reports agree exactly. The six differences are P16 (1 report), P17 (2), P18 (3), listed in
  `expectations.json`; an unlisted or vanished difference fails. `higherRegular` is compared as "Portal64 silent":
  none of the observers the oracle runs has the rule (below).
- **P16 — a player outside the squad list: different definition, OpenPairing follows the regulation.** Case
  `not-in-squad`. Portal64 has no eligibility observer: the player gets no rank and is reported as a board-order and a
  "too high" violation. OpenPairing reports what is wrong — a player outside the squad list (`notInSquad`, the
  eligibility rule of SVW WTO § 13 / DSB TO H-2.4) — and judges the order of the squad players alone, which is correct
  there (ranks 1, 2, 3, 5, 6, 7, 8).
- **P17 — an empty board 1: Portal64 bug.** Cases `empty-board1`, `empty-board1-and-5`. `isEntfaelltZuletzt` never
  checks board 1, so an empty board 1 above seven staffed boards passes, and with boards 1 and 5 empty its first gap
  is board 5 (it reports boards 6–8; OpenPairing 2–4 and 6–8). SVW WTO § 14 (3) Satz 2 puts the empty boards at the
  end: OpenPairing reports it (`emptyNotLast`).
- **P18 — a regular of a higher club team in a lower one: no Portal64 rule, OpenPairing follows the regulation.**
  Cases `team2-higher-regular-board1`, `team2-higher-regular-board6`, `team3-higher-regular`. None of the observers
  the oracle runs checks it (`stammspielerSVS`, the Saarland variant, does; it is not in the plain set and not run).
  In Portal64 such a player is simply not in the lower team's Kader; he has no rank, and like P16 he is reported
  only by accident of the missing rank — board order and "too high" with no rank named below board 1, nothing at all
  on board 1. OpenPairing reports `higherRegular` (a higher team's regular may not play for a lower one: the club list's
  team numbers, Phase 4) on every board, the same board-order violations (his club rank sits above the team's), and
  "too high" at team-list place 1: `teamListPosition` places a higher team's regular though he is not on the team's
  list, so the place it names has no meaning for him (a `null` place, as for a player outside the squad, would leave
  `higherRegular` alone to name him).
  League WTO port, phase 2: `higherRegular` is gone. A team plays from its own list only (SVW WTO § 12 (1) S. 2,
  § 12 (3) S. 2: regulars, then reserves), the rule `teamList` (LINEUP_NOT_ON_TEAM_LIST); the oracle's Kader is read
  as the team's list (its non-regulars as the team's reserves). The three cases now name `teamList` where they named
  `higherRegular`, and `team2-substitute-above-on-board8` is a new known difference: a reserve placed above the
  regulars is out of the list's order (`boardOrder`, `tooHigh`), which Portal64 does not check (`expectations.json`).
- **P19 — guest quota with a guest on two boards: OpenPairing counts seats, Portal64 players.** Case
  `guest-on-two-boards` (guests at ranks 4 and 8, rank 4 on boards 4 and 6, quota 2). `anzahlGastspieler` counts the
  distinct guest players fielded (2, within the quota); OpenPairing counts the seats held by guests (3) and fires. The
  quota limits guest players, so Portal64's count is the right one. No effect on a saved lineup: a player on two
  boards is a class ii block that cannot be accepted; only the live check in the lineup dialog shows the extra guest.
  **Fixed in the Phase 4 review** (`lineup-rules.ts`: distinct `seat.person` among the guest seats); the case agrees
  now and its entry left `expectations.json`.
- **Open question (Phase 4 review finding m9): the forfeit cap — barred from playing, or flagged afterwards?**
  OpenPairing's `forfeitCap` fires when `earlier forfeits + (this board forfeited ? 1 : 0) > cap`, Portal64's
  result-report observer (`anzahlKampflose`, cap `maxByes`, default 1): checked when a result is reported, counting the
  player's earlier forfeit losses in this team (games against the current opponent left out) plus this board. At
  lineup submission no outcome exists, so the rule fires only for a player already above the cap; the forfeit that
  breaks it is shown afterwards. Whether SVW WTO § 14 (3) Satz 4 bars a player after N forfeits (a submission check
  `earlier >= cap`) is not in the repository: neither the plan's regulation notes nor the Portal64 checkout (its help
  page describes result-entry warnings only; it has no pre-match lineup submission) state it. Kept as Portal64
  behaves; to be asked of the SVW. Portal64's narrower count (same team, current opponent excluded) is a second open
  point of the same question.
  **Answered by the league WTO port, phase 4 (P20)**: the SVW WTO text (§ 14 (3) Satz 4, `league-wto-rules.md`) bars
  the player for that team after the second forfeit despite being named.
- **P20 — the forfeit cap follows SVW WTO § 14 (3) Satz 4.** Since the league WTO port, phase 4, `forfeitCap` counts the
  player's forfeits (seat named, board lost by forfeit by his side) **for this team** in earlier matches of the
  season and fires **at** the cap (2), at the next nomination; this board's forfeit is not counted. Portal64 counts
  the earlier forfeits plus this board's and fires above the cap. Cases `forfeits-below-cap` (two earlier, none here:
  Portal64 silent, OpenPairing fires with count 2) and `forfeits-at-cap` (both fire, count 3 vs 2) are known
  differences in `expectations.json`; `forfeits-over-cap` agrees. The current opponent is not left out (the text does
  not leave him out).

### League-rule families (league WTO port, phase 8, 2026-12-22)

The parity families of the `feat/league-seasons` branch (`scripts/portal64-parity` there), re-generated in this
harness's shape: four new oracles (`squad`, `window`, `relegation`, `deduction`) and two lineup families (guests per
match, forfeits per player) in the existing `lineup` golden. Goldens in
`src/lib/league/__tests__/fixtures/real/portal64/` (and the lineup golden), compared by
`src/lib/league/__tests__/portal64-league-rules.test.ts` and `portal64-lineup.test.ts`; every difference is listed with
its category in `expectations.json`, and each category names its finding and WTO sentence. OpenPairing follows the
WTO text (`docs/plans/league-wto-rules.md`); no OpenPairing bug was found. The comparison runs the production
functions (`team-lists.ts`, `squad-window.ts`, `planSeasonRollover`, the § 15 (6) deduction of the team ranking) —
no emulation of Portal64.

| Family | Portal64 code | Cases | Agree | Named differences |
|---|---|---|---|---|
| team lists | `mannschaftFactory::isKaderKonsistent` | 91 Kader | 87 | 4 `squad-too-long` (P22) |
| late-entry window | `mannschaftFactory::isNachmeldungInTime` | 96 leagues | 84 | 10 `completed-early`, 2 `undated` (P25) |
| relegation counts | `turnier::getAnzAbsteiger` (the real class) | 120 chains, 352 leagues | 237 leagues | 115 leagues: 15 P21, 100 P26 (categories below) |
| § 15 (6) deduction | `svw/Tabelle.php` `checkByes` / `subtractPoints` | 140 seasons (1,162 team rows, 50 with a deduction on either side) | 1,140 rows | 22 rows, P8: 8 `title`, 5 `nothing-at-stake`, 4 `past-level`, 5 `no-mark` |
| guests per match | `anzahlGastspieler` | 36 reports | 31 | 4 rows stored twice, 1 quota 0 (P23) |
| forfeits per player | `anzahlKampflose` | 36 reports | 17 | 10 P20, 9 P24 |
| festgespielt, two lists, reserve only higher | — (no check runs) | 17 hand-derived | — | — (P27) |

- **P22 — a team list beyond 16.** § 12 (1) S. 2: "Der Kader einer Mannschaft besteht aus bis zu 16 Spielern";
  § 12 (2) S. 9: no more than 16 nominated at any time. OpenPairing reports SQUAD_LIST_TOO_LONG for the 17th entry
  (the youth places 17 / 18 of S. 5 aside); Portal64's `isKaderKonsistent` checks only a person named twice
  ("gleicher Spieler mehrfach aufgestellt" ↔ OpenPairing's squad writer refusing a second entry of one person,
  `samePersonOnList`) and too few regulars ("zu wenig Stammspieler" ↔ `tooFewRegulars`, judged at the participation
  confirmation) — both agree in all 91 cases.
- **P23 — guests per match.** Portal64's `anzahlGastspieler` counts Gastspieler rows (a guest whose row is stored
  twice counts twice: 4 seeded cases and `guests-row-twice`) and returns at once for a quota of 0 (no limit there);
  OpenPairing counts guest players (P19) and reads an explicit 0 as "no guest" (null = off; the SVW WTO sets no
  per-match guest quota, § 12 (1) / § 6 limit guests per list). Rows of another club or of last season agree (both
  ignore them).
- **P24 — forfeits against today's opponent.** Portal64's `anzahlKampflose` leaves out every game against today's
  opponent (`ee2.MFTID != gegner`: meant for this match's rows, it also drops the first leg). § 14 (3) S. 4 counts
  every forfeit "innerhalb einer Mannschaft"; OpenPairing counts them (and P20 decides the cap). Other outcomes
  (forfeit wins, played games) agree: both count forfeit losses only. This closes the "second open point" of P20.
- **P25 — the late-entry window.** § 12 (2) S. 6: "Nachmeldungen sind nur bis zur drittletzten Runde der jeweiligen
  Klasse zulässig." OpenPairing counts the rounds not yet played (`squad-window.ts`: a round is played once COMPLETED
  or its match day has come) and stays open while three are left; Portal64 counts the league's `Spieltag` rows after
  `NOW()` (refuses with two or fewer). They differ for a round completed before its match day (`completed-early`: a
  match day still to come for Portal64) and for a round without a match day (`undated`: no Spieltag row). Before
  round 1 OpenPairing applies the season's squad deadline instead (not compared); only the WTO's three rounds are
  recorded (Portal64 hard-codes them).
- **P26 — relegation counts.** OpenPairing's `relegationCounts` (`rollover.ts`, phase 6) against Portal64's
  `getAnzAbsteiger`, configured the way an SVW league is (cntUp = promotions; cntDown = the promotions of the league
  below or, with `cntDownFirm`, a fixed count; cntSize = the target size), read at the number of teams OpenPairing's
  planner relegates from above. The test retraces each difference from Portal64's count through the planner's rule
  (`compareRelegation` in `_portal64-league-compare.ts`); a difference no step explains fails. Categories (leagues):
  `below-season` 21 (Portal64's bottom league counts the class below it; a season holds no division below its bottom
  one — new teams are the director's placements), `withdrawn-arrival` 18 (§ 11 (3) S. 2: a withdrawn team relegated
  into a league makes it one larger, not counted toward the target; Portal64's `downFromUpper` counts it),
  `withdrawn-own` 14 + 1 combined (P21), `refused` 12 (PROMOTION_EXCEEDS_RELEGATION: the planner refuses the season,
  the director places the teams), `ceiling` 9 (§ 11 (2) S. 7–8 `relegationMax`; Portal64 has none), `bottom` 8 (the
  bottom division relegates at most its places; § 11 (2) S. 5), `negative` 5 (Portal64 answers below 0), and the
  combinations of these (`below-season+negative` 11, `+bottom` 5, `+withdrawn-arrival` 4, `+withdrawn-arrival+negative`
  4, `+withdrawn-arrival+bottom` 2, `withdrawn-arrival+bottom` 1).
- **P8, the § 15 (6) family (phase 8).** Under the SVW preset since the WTO port (`leagueDeductionTitle` on), 1,140 of
  1,162 team rows agree (Portal64's deduction = its raw board points less its table's). The 22 differences are the P8
  categories: `title` 8 (§ 15 (6) "Titel": OpenPairing deducts at the first place without a promotion mark, Portal64
  never), `nothing-at-stake` 5 (Portal64 deducts between two relegated teams), `past-level` 4 (Portal64 deducts beyond
  level, "bis zu" as a cap; OpenPairing only "gleichziehen"), `no-mark` 5 (Portal64 looks only at a team with a
  promotion / relegation mark; OpenPairing also at an unmarked team above a relegation border or play-off tie that
  could draw level). The 20 "far" seasons (built with the rival more than four places below) differ in 7 rows, each under
  one of these categories: Portal64's four-places window is never the only reason.
- **P27 — hand-derived (no Portal64 check).** Festgespielt (§ 12 (3) S. 3): Portal64's only such check,
  `ergebnis/observer/festgespieltHessen.php`, is Hessen's observer (the SVW configuration does not run it); it reads
  `$meldung->tunier` (a typo: null, so `getSaison()` is a fatal error) and tests `is_array()` on the
  `mysqli_result` that `database::executeQuery` returns, so it can never report (verified by reading the checkout;
  not run). Two lists, a regular in one team, a reserve only in a higher one (§ 12 (3) S. 1–2): Portal64 keeps one
  Kader per team and checks no person across teams. The cases are derived from the WTO text
  (`src/lib/league/__tests__/fixtures/crafted/wto/`, 9 lock-in + 8 team-list cases, each naming its sentence) and
  run through `checkLineupSide` / `squadListViolations` (`wto-hand-derived.test.ts`).

### How to run

```bash
npx vitest run src/lib/pairing/__tests__/portal64-schedules.test.ts src/lib/tiebreak/__tests__/portal64-*.test.ts src/lib/team/__tests__/portal64-lineup.test.ts src/lib/league/__tests__/portal64-league-rules.test.ts src/lib/league/__tests__/wto-hand-derived.test.ts
# Re-run Portal64 (docker) and fail on a stale golden
npm run portal64:check
RUN_PORTAL64_DIFF=1 npx vitest run src/lib/tiebreak/__tests__/portal64-oracle-live.test.ts
# Re-record after changing scripts/portal64-oracle/generate.ts
npx tsx scripts/portal64-oracle/run.ts
```

### After the merge with Phase 2

> **Superseded** — done: the zones comparison runs, Phase 4 consumes the
> lineup goldens, and every option listed below landed in Phase 2b (see
> "Phase 2b status").

- `portal64-zones.test.ts` runs as soon as `src/lib/league/zones.ts` exists
  (the `it.todo` turns into two comparisons; both pass against the Phase 2
  file as of 2026-12-19).
- Phase 4 lineup rules: consume `lineups.json` (shape in `_portal64-lineup.ts`).
- Phase 2 / later options the oracle measures: penalties (P5), withdrawn last
  (P6), the stored withdrawal round (P7), § 15 (6) (P8), the Berlin count of
  the direct matches (P9), an SVW mini-table (P13), half zone counts (P14).
  When one lands, its emulation in `_portal64-standings.ts` becomes the real
  setting and the finding's seasons in `expectations.json` turn into exact
  agreements (the test fails until the list is updated).

### Phase 2b status (2026-12-19)

The options landed; `compareSeason` now ranks every season under the real
division settings a league director would set (`SVW_SETTINGS` in
`_portal64-standings.ts`: `TeamPenalty` rows, `leagueWithdrawnLast`, the stored
`Team.withdrawnAfterRound` = the team's last round with a result,
`leagueForfeitDeduction` at the season's deciding borders) and the chains a
director would pick (`TEAM_BERLIN` `directEncounterOnly` for Portal64's `BW`,
`TEAM_DIRECT_ENCOUNTER` `miniTable` for `svw1`). The only emulation left is
Portal64's board points in the residual P8 seasons. Result
(`expectations.json`, every configuration):

- **Closed**: P5, P6, P7 (no season left — for the round stored as the
  team's last round with a result; the production default stores nothing,
  so a withdrawal without a named round keeps the inference, Phase 2b review
  finding 2); P13 (random-134 agrees); P10 (its
  one season agrees); P9 except random-134's three-team group under `mp-bp-bw`
  (Portal64's pairwise `BW` in a group of three, not verifiable pairwise);
  P14: `portal64-zones.test.ts` compares half counts exactly (PLAYOFF marker
  = Portal64's `…Stichkampf`), every case agrees.
- **P8 (as of the Phase 2b review fixes)**: Portal64 deducts in 20 of the
  247 seasons. OpenPairing follows the text: at a deciding border (promotion,
  relegation and their play-off places, counted over the active teams; the
  first place only with `leagueDeductionTitle`) a team above loses forfeit
  board points beyond boards / 2 + ½ only when that brings it level with the
  team of the most board points below ("gleichziehen können"), and only so
  far. With the SVW preset (`leagueDeductionTitle` off) it agrees with
  Portal64 in 14 of the 20 and deducts in no other season; OpenPairing's own
  deduction in each residual season is pinned in `expectations.json`
  (`p8OpenPairing`, and `p8TitleOption` with the option on). Left:
  - *Portal64 deducts where nothing is at stake*: 183 / 203 / 211 (between
    two relegated teams, against a withdrawn team, from the lower team of a
    pair).
  - *Open questions for the SVW — the regulation text does not settle them;
    Portal64 reflects the SVW's former practice*: random-051 (Portal64
    deducts past level, down to the last team of the MP group: "bis zu 3½
    … gleichziehen können" read as a cap, not as "only to level"); 185 / 207
    (Portal64 deducts between two promoted teams, the first place as a
    title) against 135 / 182 / 221 (no team goes up: Portal64 never deducts
    at the first place). § 15 (6) names "Titel" but not which first place
    is one. With `leagueDeductionTitle` on, 185 / 207 agree and 135 / 182 /
    221 differ (16 of 20 agree); off (the preset's default until the SVW
    answers), the other way round.
  The earlier count "13 of 20" was wrong: 135 / 182 / 221 are not among
  Portal64's deducting seasons; with the title border always deciding (the
  Phase 2b code) it agreed in 16 of the 20. Finding while wiring it: a no-show opponent's seat is
  stored as the present player's forfeit win against no one, which proves no
  appearance; the deduction asks only that the opponent did not come.
- **P12, 10 seasons (svw1)**: random-067 and random-217 are new — with the
  mini-table OpenPairing orders those tie groups by § 15 (2), Portal64's
  preset does not (verified against `directKeys`).
- **P11**: unchanged (definition).

### Phase 3 status (2026-12-19)

P3's options that are a clean parameter of the Berger generator landed
(`RoundRobinScheduleOptions` in `src/lib/pairing/round-robin.ts`, set per
division: `scheduleSwapHomeAway`, `scheduleLastRounds` standard / swapped /
central, `scheduleReturnLeg` fide / mirrored; the defaults are FIDE C.05 and
leave every existing schedule unchanged). `portal64-schedules.test.ts` now
compares these Portal64 modes **exactly** (class `identical` for 3–20
teams, with the option that reproduces them in `expectations.json`): 1 (swap
home), 2 (last two swapped), 3 (both), 36 (double, mirrored return leg), 38
(mirrored + last two swapped), 64 (central last round), 65 (central + swap
home). Still different, unchanged: modes 4–7 (P2: OpenPairing keeps the
C.05 reversal) and 16 (rounds 6 / 7 swapped: a fixed swap that is no option of
the generator). (This section also named modes 8 and 1048576, the tables
written out in `pairing.php`: removed from the oracle in the final review,
B4.) The live oracle check
(`RUN_PORTAL64_DIFF=1`, `portal64-oracle-live.test.ts`) passes against the
recorded goldens.

### Final review fixes (2026-12-20)

- **B4 — no Portal64 data in the goldens.** Modes 8 (Bundesliga table) and
  1048576 (Nuber table) read a pairing table written out in `pairing.php`,
  so their recorded answer was that table. They are gone from `generate.ts`
  (`PAIRING_MODES`; `PAIRING_COMPUTED_BITS` = the bits `pairing.php`
  computes), `schedules.json`, `expectations.json` and this document;
  `portal64-golden-inputs.test.ts` pins it. The rule: nothing from Portal64
  is in the repository beyond its answers to our own generated cases. The
  other goldens were checked for the same problem: the marker, standings and
  lineup goldens hold Portal64's answers to generated or Phase 1 inputs
  (marks as Portal64's CSS class names, tables as numbers, violations as
  `{ rule, side, board }` — no message text, no lookup table). The PHP side
  (`schema.sql`, `stubs.php`, `oracle.php`) is our own code against
  Portal64's interface: Portal64 ships no schema for these tables, and the
  stubs and the `ErgebnisAnzeige` rows are written from the queries and
  switch statements, not copied. The removed cases stay in the git history
  of this branch.
- **M6 — the standings waivers are per cell.** `compareSeason` reports each
  differing cell (season, team, column: mp, bp, wins, played, rank, marks)
  with both values and the finding; `expectations.json` lists them
  (`seasonWaivers`: 160 P4 matches cells; `waivers`: mp-bp 7, mp-bp-bw 10,
  mp-bp-dv-bw 7, mp-bp-so 38, svw1 33). An unlisted cell fails, and so does
  a listed one that no longer differs or differs otherwise — so inside a
  waived season every other cell must agree, and OpenPairing's own order of
  a waived tie group is pinned. The P8 substitution of Portal64's board
  points is the listed bp cell (7 per configuration, 6 seasons).
  random-134's three-team group (mp-bp-bw, P9, not verifiable pairwise) is
  listed in `unverifiedTieGroups` with OpenPairing's ranks of all three
  teams. `portal64-standings-waivers.test.ts` breaks OpenPairing's ranking on
  purpose (a shared rank in random-016's P11 group; random-134's group
  reordered) and asserts the comparison fails; both passed the former
  per-season check. `wins`, `played` and the marks, recorded but never
  compared before, are compared (P4, P14 above).
- **M7 — stale goldens without the oracle.** `run.ts` writes
  `meta.inputsSha256` (SHA-256 of the canonical JSON of the generated inputs)
  into every golden and refuses to record inputs other than `generate.ts`'s;
  `portal64-golden-inputs.test.ts` runs in a plain `npm test` and fails when
  the generator no longer produces a golden's inputs, or the golden's own
  inputs were edited. `npm run portal64:check` = `run.ts --check` (docker and
  the Portal64 checkout, by hand; not in CI). All four goldens were
  re-recorded: only `meta` and the removed pairing cases changed, and
  `--check` passes.
- **Minor.** `portal64-zones.test.ts` imports `divisionZones` statically;
  `player-stats-real-seasons.test.ts` lists the teams whose published score
  is not their boards' (none, F7) instead of skipping them silently; the
  real-season harness compares the matches column (F2, F6 known
  differences); this document marks its superseded Phase 1 text.
