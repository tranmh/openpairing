# Schachbundesliga fixtures

Finished seasons of the German Schachbundesliga (16 teams, 15 rounds, 8 boards),
replayed by the real-season differential harness
(`../../../league-real-seasons.test.ts`, schedule checks in
`../../../league-schedule.test.ts`; findings in
`docs/plans/team-leagues-diff-findings.md`).

| File | Season | Notes |
|------|--------|-------|
| `bl-2024-25.json` | 2024/25 | SK Doppelbauer Turm Kiel (T16) withdrew before round 1: its 15 matches have no result, the table lists it last with 0 games. SV Deggendorf (T10) and SC Heimbach-Weis-Neuwied (T11) are level on 10 MP / 51 BP. One forfeited board. |
| `bl-2025-26.json` | 2025/26 | No team level on MP and BP. Two forfeited boards. |

- **Source**: https://schachbundesliga.de — the schedule `/ansetzungen/<year>/BL`
  (`<year>` = the season's first year), one result page per round
  `/ergebnisse/<year>/BL/<round>/<match>` (each lists every match of its round
  with the boards), and the final table: the crosstable view `tabelle_json`
  of `/node/780`, fetched through Drupal's views AJAX endpoint
  (`POST /views/ajax`, `view_args=<year>/BL`). Every URL used is listed in
  the fixture's `sources`.
- **Downloaded**: 2026-12-19 (17 requests per season).
- **Regulation**: Schachbundesliga e.V. Turnierordnung, Stand 18.04.2026
  (`/sites/default/files/downloads/2026/SchachBLeV Turnierordnung Stand 18042026.pdf`):
  16.2 match points 2/1/0; 17.1 MP, then BP, then a shared place; 17.2 the
  direct encounter only for the title and relegation; 15.3 a withdrawn team is
  last.
- **How**: `npx tsx scripts/fetch-league-fixtures.ts --cache <dir-outside-the-repo> --only bl-2024-25`.
  The script checks every match's board sum against the published match
  score and fails on a board result it does not know.
- **Pseudonymized**: players are "Player 001", … in order of first
  appearance per fixture (keyed by the site's player id, the FIDE id); team
  names stay. Ratings and squad ranks are not kept. The raw pages are not
  committed.

## Format

`teams` (id, name), `rounds[].matches[]` (`home`, `away`, published `score`
`[home, away]` or null, `boards[]` with `board`, `home` / `away` player or null
for an empty seat, `result` from the home side: `1:0`, `0:1`, `½:½`, `+:-`,
`-:+`, `-:-`), and the published `table` (`rank`, `team`, `played`, `mp`,
`bp`). The site does not publish colours; the harness seats the home player
as White (colour enters neither MP, BP nor the Berlin count).

## expectations.json

Per fixture: `withdrawn` teams, the `schedule` structure (pinned, see the
findings), and the tiebreak `chains` replayed — the common order
MP → BP → Berlin count first, then the league's own (TO 17.1) — each with its
explained `knownDifferences`.
