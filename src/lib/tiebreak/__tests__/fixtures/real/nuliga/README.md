# nuLiga fixtures (Schachverband Württemberg)

Finished groups ("Staffeln") of the SVW's nuLiga instance, replayed by the
real-season differential harness (`../../../league-real-seasons.test.ts`,
schedule checks in `../../../league-schedule.test.ts`; findings in
`docs/plans/team-leagues-diff-findings.md`).

| File | Group | Teams / boards | Notes |
|------|-------|----------------|-------|
| `svw-oberliga-2024-25.json` | Oberliga Württemberg 2024/25 (championship `WÜ 24/25`, group 721) | 10 / 8 | SF HN-Biberach 1 (T05) and SK Wernau 1 (T06) level on 9 MP / 34.5 BP and on the Berlin count; seven forfeited boards. Round 1 was played last (13.04.2025). |
| `svw-c-klasse-stuttgart-west-2024-25.json` | C-Klasse Stuttgart-West 2024/25 (`Stuttgart 24/25`, group 1228) | 7 / 4 | Odd field: one bye ("spielfrei") per round. SGem Vaihingen/Rohr 5 (T04) and Schach-Kids Bernhausen 2 (T05) level on 6 MP / 12.5 BP. Empty seats and forfeited boards. |
| `svw-b-klasse-stuttgart-ost-2024-25.json` | B-Klasse Stuttgart-Ost 2024/25 (`Stuttgart 24/25`, group 1227) | 5 / 4 | SF Oeffingen 3 (T05) withdrew after two rounds (both lost by forfeit, no player came); the table strikes its matches (0 games) and the round pages leave out its later two matches. Schach-Pinguine Sulzbach 3 did not come in round 4 (0:4). A double forfeit board (`-:-`). |

- **Source**: https://svw-schach.liga.nu/cgi-bin/WebObjects/nuLigaSCHACHDE.woa/wa/
  — the group page `groupPage?championship=…&group=…` (final table) and one
  round page per round `groupPage?displayTyp=vorrunde&displayDetail=round&…&round=N`
  (every match of the round with its boards). Found through the archive
  `championshipArchive?federation=LVC Württemberg`. Every URL used is listed in
  the fixture's `sources`.
- **Downloaded**: 2026-12-19 (one request per group page and per round).
- **Regulation**: SVW Wettkampf- und Turnierordnung, Stand 28.06.2025
  (https://www.svw.info/service-download/ordnungen-und-satzungen): § 15 (1)
  match points 2/1/0; § 15 (2) MP, BP, then from the direct encounters MP, BP
  and the Berlin count, then lot; § 15 (3) / (5) forfeits; § 15 (6) board
  points deducted from 8:0 wins by forfeit for title / promotion / relegation;
  § 8 (2) a team withdrawn after the start: its matches are struck when fewer
  than 50% were played, else the rest count as lost by forfeit.
- **How**: `npx tsx scripts/fetch-league-fixtures.ts --cache <dir-outside-the-repo> --only svw-oberliga-2024-25`.
  The script checks every match's board sum against the published
  "Gesamtergebnis" and fails on a board result it does not know.
- **Pseudonymized**: players are "Player 001", … in order of first
  appearance per fixture (keyed by nuLiga's person id); a seat shown as
  "Spieler/in nicht anwesend" is `null`. Team names stay. The raw pages are not
  committed.

## Format

As in `../schachbundesliga/README.md`. A bye is a match with `away: null`
and no boards. nuLiga's round pages show no colours; the harness seats the
home player as White.

## expectations.json

Per fixture: `withdrawn` teams, the `schedule` structure (pinned; the B-Klasse
pairs its round pages leave out as `missingPairs`), and the tiebreak `chains`
replayed — the common order MP → BP → Berlin count first, then the SVW's own
(§ 15 (2)) — each with its explained `knownDifferences`.
