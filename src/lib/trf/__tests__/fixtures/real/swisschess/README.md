# SwissChess fixtures

Real TRF exports from SWISS-CHESS (swiss-chess.de), the dominant German tournament-management software, used heavily for DWZ-rated events. Wired into `real-fixtures-smoke.test.ts` via `expectations.json`.

## Pseudonymized

The files are real exports, but they name no real person. `npx tsx scripts/pseudonymize-trf.ts <this directory>` rewrote them in place (all files in one call, so the same person carries the same pseudonym in every file; nothing is derived from the original value):

- **Replaced**: player names (`Player 0001,Test`), FIDE ids and national ids (same digit count, `99…` or, for 7 digits, `00…`), month and day of a birth date (01/01), tournament name (`Youth tournament 01`), town, organiser, arbiters and their ids, the FIDE event code, the SwissChess licence number.
- **Kept**: line layout and line endings, birth year, sex, title, rating, federation, points, rank, every round result, event dates, time controls, the software version line, the file names.

Run the script on any new export before the first commit.

## Fixtures

| File | 092 type | Players | Rounds | Notes |
|------|----------|---------|--------|-------|
| `1. Altbacher Sommerschach Turnier Blitz.TRF` | Individual: Swiss-System (FIDE) | 22 | 11 | FIDE-Mode: YES |
| `1. Altbacher Sommerschach Turnier Rapid.TRF` | Individual: Swiss-System (FIDE) | 23 | 7  | FIDE-Mode: YES |
| `Rapid Göppingen 2025.TRF` | Individual: Swiss-System (Standard) | 62 | 9 | German tournament name with umlaut |
| `SVA-Masters_2025-02-07_Blitz.TRF` | Individual: Swiss-System (Standard) | 36 | 13 | |
| `SVA-Masters_2025-07-12_Rapid.TRF` | Individual: Swiss-System (Standard) | 42 | 9 | |
| `SVA-Masters-Finale-2526_KO-Platzierung Blitz.TRF` | FIDE_DUTCH | 7 | 6 | Knockout placement bracket |
| `SVA-Masters-Finale-2526_KO-Platzierung Rapid.TRF` | FIDE_DUTCH | 7 | 6 | Knockout placement bracket |
| `SVA-Masters-Finale-2526_KO-Winner Blitz.TRF` | FIDE_DUTCH | 8 | 6 | Knockout winner bracket |
| `SVA-Masters-Finale-2526_KO-Winner Rapid.TRF` | FIDE_DUTCH | 8 | 6 | Knockout winner bracket |
| `SVA-Masters-Finale-2526_Vorgruppen Blitz.TRF` | FIDE_DUTCH | 16 | 3 | Pre-qualification groups |
| `SVA-Masters-Finale-2526_Vorgruppen Rapid.TRF` | FIDE_DUTCH | 16 | 3 | Pre-qualification groups |

## Parser quirks observed

- **`@echecs/trf` reports all SwissChess output as `TRF26`**, even though the files contain no `###` team blocks.
- **`trf.rounds` is `0`** for the five `Individual: Swiss-System (...)` files — the library doesn't infer round count from those headers. The transformer recovers the count from player result data, so `tournament.rounds` and `rounds.length` are correct after import. Round count for the FIDE_DUTCH files is reported correctly by the parser.
- **`092 FIDE_DUTCH` (knockout) files import as `SWISS`** because `detect-format.ts` falls back to its heuristic; the literal `"FIDE_DUTCH"` does not match `swiss`/`round-robin`/`berger`. Pairings are still 1v1 game data, so the import is structurally faithful — only the tournament-type label differs from a hypothetical "KNOCKOUT" type that doesn't yet exist in the schema.
- **`MISSING_RATING` warning** appears on every Swiss-System file because the German amateur scene has many unrated players in FIDE/DWZ; this is expected, not a defect.

## Dialect notes (still relevant)

The known SwissChess quirks (alt-form vs. main-form byes, bare `-` for withdrawal) are not exercised by these particular files but are covered by:
- `../lichess/aronian-2020.trf` (bare `-` withdrawal)
- `../../crafted/bare-dash-bye.trf`
- `../../crafted/alt-form-mixed.trf`
