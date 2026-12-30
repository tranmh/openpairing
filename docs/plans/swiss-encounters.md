# Several games per round in the individual Swiss (encounters)

Two opponents of a Swiss round play several games against each other. With one game per round (`encounterGames` 1, the default) nothing changes.

## Settings

| Column (`Tournament`) | Values | Meaning |
|---|---|---|
| `encounterGames` | 1 to 9, default 1 | games per encounter, the same in every round |
| `encounterMode` | `FIXED_GAMES`, `BEST_OF` | every game is played / over once nobody can catch up |
| `encounterDrawsAllowed` | default true | false: the number of games must be odd, every game needs a winner |
| `encounterPointsWin` / `Draw` / `Loss` | default 1 / 0.5 / 0 | half points, win > loss, win ≥ draw ≥ loss |
| `encounterScoring` | `GAMES`, `MATCH`, `MATCH_THEN_GAME_DIFFERENCE` | every game scores / the outcome scores / the outcome scores and level points are split by the game difference first |

The combination rules are `encounterIssues` (`src/lib/encounter/settings.ts`), used by the schema and the form. FIDE mode, accelerated pairings and online play need one game per round and are refused. The settings are fixed once a round exists (block `ENCOUNTER_SETTINGS_LOCKED`).

## Data

One `Pairing` row per encounter. `Pairing.encounterResults` (JSON) lists the single games from the side of the row's white player. `Pairing.result` stays `NOT_PLAYED` until the encounter is over and then holds the outcome, so everything that asks for open games (round status, next round, tournament status) works unchanged. Colours alternate: odd games as paired, even games reversed.

A round has encounters when `encounterGames` > 1 and the round itself is paired by the individual Swiss system (`encounterConfigOfRound`).

## Rules

- **Pairing.** The engines get the table points of every earlier round (`PairingInput.scoreHistory`, TRF code 250) and pair once per round. Pairs that met by forfeit are forbidden too, so a pairing never comes twice. With the game difference, score groups are still formed by points only. A round made by hand can repeat a pairing after the existing warning.
- **Entry.** One request entry per single game (`{ pairingId, game, result }`), planned under the round lock (`results/encounter-entry.ts`). A best-of is entered in order. A game after the decision is refused, and so is a correction that would end the encounter before a game already entered: the later game is cleared first.
- **Bye.** A won encounter. With `GAMES` it counts `floor(N/2) + 1` won games, and the same number as game difference. `pointsForBye` and `pairingsAccordingTo` do not apply. A requested half-point bye is a drawn encounter, a zero-point bye 0.
- **Double forfeit.** Lost by both.
- **Tiebreaks.** Buchholz, Sonneborn-Berger, Koya, progressive score and direct encounter read the encounter's table points (`tiebreak/round-points.ts`). Victories count encounters. Games with black, performance, DWZ, Elo and title norms count single games (`expandEncounter`).
- **Force complete.** Every game still needed gets the forced result. Without draws a double forfeit cannot be forced; the arbiter enters forfeit wins.

## Not available with encounters

- Results submitted by players (portal, kiosk), a result set by a dispute decision, and result suggestions from a broadcast: each names one result per pairing and cannot say which game it means. The routes answer 409.
- TRF and SWT export: one game per player and round, the file would be wrong. DWZ and Excel exports work.

## The other six tournament types

- `KNOCKOUT`, `KNOCKOUT_TEAM`: have `koGamesPerMatch`, with one round per game.
- `SWISS_TEAM`, `RR_TEAM`: a match already consists of several games (boards) with match and board points.
- `ROUND_ROBIN`, `WAM`: the request is about the Swiss system. A double round robin exists; the schedule is written in one go and scored by other calculators.

They ignore the columns; the form shows the section for `SWISS` only.

## Migration impact

`20261230120000_swiss_encounters` only adds: two enums, one `TiebreakType` value, seven `Tournament` columns with constant defaults, one nullable `Pairing` column.

- **Survives:** everything. Existing tournaments get `encounterGames` 1.
- **Lock:** `ACCESS EXCLUSIVE` on `Tournament` and `Pairing` for the catalogue change only; constant defaults do not rewrite the table (PostgreSQL 11 and later).
- **Rollback:** deploy the previous code; it ignores the columns. Dropping them loses the single games of tournaments that use encounters. The enum value cannot be dropped, which does no harm.

## Tests

Rules `src/lib/encounter/__tests__/encounter.test.ts`; entry, round status, force complete, random fill `src/lib/results/__tests__/encounter-entry.test.ts`; standings `src/lib/tiebreak/__tests__/encounter-standings.test.ts`; cell `src/components/pairing/__tests__/dom/encounter-list.dom.test.tsx`; routes, engine, copy and restore on PGlite `src/lib/encounter/__tests__/encounter-flow.pglite.test.ts`.
