# 1-against-1 matches and matches in several time formats

Two additions that share one piece of data, the *section*: some games of a match in one format, with their own time control and factor.

## Sections

`src/lib/match-format/sections.ts` (`MatchSection`): `format` (STANDARD, RAPID, BLITZ), `timeControl`, `games`, `weight` (above 0, up to 100, three decimals). One to six sections, 30 games at most. They are played in their order and the colours alternate over the whole match.

| Column | Where | Meaning |
|---|---|---|
| `Tournament.isMatch` | boolean, default false | a 1-against-1 match |
| `Tournament.matchFirstWhite` | `FIRST` / `SECOND` / `DRAW` | who has White in game 1 (places of the starting list; DRAW = by lot when paired) |
| `Tournament.matchSections` | JSON text | the sections of every knockout match |
| `Tournament.koRoundSections` | JSON text | round key (as in `koRoundGames`) → the sections of that round |
| `Tournament.encounterSections` | JSON text | the sections of a Swiss encounter; their games add up to `encounterGames` |
| `Pairing` / `TeamPairing`: `gameFormat`, `gameTimeControl`, `gameWeight` | nullable | the section the game was paired in; null = the tournament's format, factor 1 |
| `KoTiebreakPolicy.DRAW` | enum value | a level match stays level (only with `isMatch`) |

The round's own setting beats the tournament's. Every game row keeps a snapshot of its section, so a later change of the settings never moves a played game to another format by itself. An encounter keeps its games in one row; with sections an entry of `encounterResults` is `{ r, f, t, w }` in place of the plain result.

A time that does not fit its format is a warning in the editor, never a refusal. The limits are those of the FIDE rapid and blitz regulations (base time plus 60 increments: rapid more than 10 and less than 60 minutes, blitz more than 3 and up to 10).

## Score

- The result of a game is entered as always (1, ½, 0). Its points count times the weight, in the match score only (`weightOf`, `roundPoints`).
- A match is decided once one side leads by more than the **weighted** points still to be won. With "play all games" off, the games after that are hidden and cannot be entered; the row of such a game exists because a round is paired with all its games.
- An Armageddon game names the winner. In a match with sections it is not part of the score.
- Rapid and blitz tiebreak games count with weight 1, as before.
- Without sections nothing is different: null weight is 1.

Changing sections after a result exists goes through `PUT /api/tournaments/[id]/knockout-games` and asks first (409 `KO_GAMES_CONFIRM`); a game with a result is never dropped. In the settings form the fields are locked once a round exists.

## The 1-against-1 match

Stored as type `KNOCKOUT` with `isMatch`, one round. A new `TournamentType` value would have needed a branch in every place that asks for the type; a match is a bracket of two in all of them. In the interface it is a type of its own (`tournamentType.MATCH`): wizard, expert form, lists, hero, public page, and the club's new tournament, where the two players are picked from the members.

`MatchScore` (`src/components/match-format/match-score.tsx`) replaces bracket and standings: both players, the large score, and the games as the existing match table. It is used on the pairings page, the public page, the kiosk, the projector, the print-out and the club's page.

A third player is refused wherever a player can be added (`nextStartingRank` → `MatchFull` → 409 `MATCH_FULL`).

## One rating file per format

`src/lib/export/format-files.ts`, route `GET /api/tournaments/[id]/export/formats` (`?format=…`, `ALL` = zip, `?check=1` = what the files hold and what is missing).

Decided with the user:

1. Format: TRF only. The DWZ export stays as it was and holds the classical games.
2. Every game is its own round of the file. TRF has exactly one opponent per player and round.
3. Games played after the match was decided are left out; a switch includes them when a FIDE waiver was requested.
4. Forfeits, unplayed games, Armageddon and rapid or blitz tiebreak games are left out.

Results are never weighted. The rating is that of the file's format: the player's own where the tournament uses that list, else the imported FIDE list.

Sources: FIDE Rating Regulations 6.2 and Rapid and Blitz Rating Regulations 5.1 (games after a fixed-length match is won are not rated, unless waived beforehand), 1.1 and 1.2 (time limits, equal times), FIDE Handbook C.04 Annex 2 (TRF16).

The other reports count by the same rule: the Elo report takes only games of the tournament's own format, title norms, certificates and DWZ take no rapid or blitz section game, and the club rating puts each game into the list of its own format.

## Tournament types

- `KNOCKOUT` (single and double elimination, both grand finals), `KNOCKOUT_TEAM`: sections for the whole tournament and per round. A team match has one format; its board points count times the weight.
- `WAM` with a knockout per group: as `KNOCKOUT`.
- `SWISS`: the encounters (several games per round).
- `ROUND_ROBIN`, `WAM` with a round robin, `SWISS_TEAM`, `RR_TEAM`: one game per pairing or board, so there is no match that could change its format. Left out.

## Migration

`20270124120000_match_formats`. Only adds: one enum value, nullable columns and columns with a constant default. Existing rows keep their values and read as before. `ALTER TABLE … ADD COLUMN` takes a short ACCESS EXCLUSIVE lock per table without rewriting it. Rollback: the older version runs on the new schema as long as no match with `DRAW` exists; the columns can be dropped, the enum value stays.
