# `.SWT` byte study

What the SwissChess exporter (`src/lib/export/swt-export.ts`) writes beyond the
fields the decoder reads (`decode.ts`), and the evidence for it. The offsets
the exporter uses are constants in `layout.ts`; the bytes of unproven meaning
come from the templates (`src/lib/export/swt-templates/`).

**Corpus**: 28 individual files of one arbiter (5 Swiss, 23 round-robin WAM
groups; one SwissChess version) and one team file (Swiss, 18 teams of 4
boards, 87 players, 7 rounds). "n / N" = the rule holds in n of N cases. The
real files are not in the repository; the checks run as the opt-in test
`src/lib/export/__tests__/swt-export-originals.test.ts`.

**Classes**: (a) derived — the exporter computes it, proven on the corpus;
(b) constant — the template's value, equal in every file of the kind;
(c) unproven — the template's value, varies in the corpus, meaning unknown;
listed in `SWT_UNPROVEN_FIELDS` and in the opt-in test's allowlist.

Numbers are little endian; "p2" = points × 2.

## Header (13384 bytes)

| Offset | Class | Meaning | Evidence |
| --- | --- | --- | --- |
| u16 @1 / @3 / @5 / @7 | decoded | rounds planned / played / paired, entries | |
| @596 | decoded | 1 = round robin | |
| u16 @586, @1332 | decoded | boards per team, teams | |
| u16 @1330 | a | players not withdrawn (bye entry not counted) | 29 / 29 |
| u16 @1334 | a | team count again | 1 / 1 |
| u16 @3894 + 2·(r − 1) | a | pairings of round r: games + byes, or team matches | 29 / 29; room for 800 rounds (to @5493) |
| @5494-5520 | b | constant block | 29 / 29 equal |
| @568 | b | 2 | 29 / 29 (so the print-line slot @507 is 61 bytes wide) |
| text @376 (61), @507 (61) | b (emptied) | print header lines 2 / 3 | not stored by the app |
| text 100 × 57 bytes from @5536 (+1, 56 wide) | b (emptied) | a table; round-robin files keep group names at +8 | not stored |
| @11236-11292 | b | not text ("8", 255) | 29 / 29 |
| text @11786-12047 | b (emptied) | person / licence names (4 slots of ~61 bytes and a 3-letter field @12030) | names: never copied |
| @11347-11371 | b | rating-class limits "2200" … "1000" | template |
| 18 bytes (`ROUND_ROBIN_PATCH`) | b | round-robin settings: @572, @602, @605, @1328, @5534, @5536, @11420-11452, @11620-11621 | 23 / 23 round-robin files hold them, 0 / 5 Swiss files |
| u16 @609 | c | copied into every player and team record @266 (964 / 1004 / 1002 seen) | copy: all records of 29 files |
| @11, @573, @608, @622, u16 @626, @628-631 (a date: day, month, u16 year), @1328 (1 / 2 Swiss), @11451, @12502 | c | settings / file date | vary |
| @700-789 | c | window geometry | session state |
| @12218-12267 | c | TDateTime timestamps | session state |

## Pairing cards (19 bytes)

| Offset | Class | Meaning | Evidence |
| --- | --- | --- | --- |
| @8, u16 @9, @11, u16 @13, @15 | decoded | colour, opponent, result, board, no game (bit 0x02: 2 in individual files; team files: 2 on a team bye's boards, 0x22 on a forfeited board) | |
| bye dummy's card @11 | a | always 1 (loss), whatever the bye is worth | 597 / 597 scored byes of the club archive (14 half-point, 1 zero-point) |
| i16 @0 | a | minus the rank after the round (the record's ranking, applied to the rounds so far) | last round 28 / 28 files; earlier rounds hold 0 (not ranked) or an older snapshot in 7 files (29 cards differ) — the exporter writes every completed round |
| @17 (Swiss) | a | float: 0x20 down (more points before the round than the opponent, a bye, a forfeit win), 0x10 up, 0 otherwise; 0 in round robins | 767 / 767 |
| team player card @18 | decoded | line-up place; reserves after the boards in roster order | 126 / 126 |
| team player card u16 @13 | a | the match's table, 0 in round 1 | 87 / 87 |
| team player card @0, @17 | b | 0 | 87 · 7 / 87 · 7 |
| team card i16 @0 | a | minus the team's rank after the round: match points (2-1-0), board points, the opponents' match points, team number | 126 / 126 |
| team card @17 | a | 0x01, plus 0x20 / 0x10 by the match points before the round | 126 / 126 |

## Player records (655 bytes)

| Offset | Class | Meaning | Evidence |
| --- | --- | --- | --- |
| text slots of `RECORD_WIDTH`, copy @90 | decoded | | |
| birth slot @128 | a | "YYYY" + 6 blanks + NUL, or 10 blanks | all records |
| attribute slot @184 (17) | a | sex @184, or "*" @184 "X" @186 sex @190 when withdrawn; blanks; the bye entry "     f" | all records |
| u16 @217 | a | entry number | 264 / 264 individual, 87 / 87 team |
| u16 @219 | a | entry number again (0 for the bye entry) | 212 / 212 individual; team file: a creation counter with gaps (c) |
| u16 @221 | a | rank: Swiss by (p2, Buchholz, Sonneborn sum, entry); round robin by (p2, direct encounter, entry); 9999 for the bye entry | every record of the 28 files |
| u16 @223 | a | shared place (equal scores not split) | as @221 |
| u16 @225, @227, @229, @231 | a | rounds with a card; wins, draws, losses | 28 files |
| i16 @251, @256, @262; @254 (Swiss) | a | colour run, whites − blacks, colour preference (±4 / ±3 absolute, ±2 strong, ±1 mild) over the games before the player's last paired round; score group at that pairing | 85 / 85; 80 / 80 |
| u16 @266 | c | copy of header @609 | all records |
| @268 | a | a withdrawn player's last paired round | all withdrawn players |
| u16 @292 | a | p2 | all |
| i32 @296 | a | Swiss: Buchholz × 2 (an opponent's unplayed rounds count as draws, a bye counts the player's own points, a forfeit loss nothing); round robin: direct encounter × 2 among equal scores, −1 without a tie | 80 / 80 |
| i32 @300 | a | Swiss: sum of the opponents' Buchholz (byes and forfeit losses excluded); 0 in round robins | 80 / 80 (the forfeit-loss rule from the one withdrawn player with a forfeit) |
| u16 @308 | a | 2 × rounds with a card − p2 | all |
| @96-104, @109-111, @139-152, @564, category @350 | c | DWZ-list data (index, K-factor-like values 0x14 / 0x28, region letters, status "A") — not stored by the import | |
| team file: i16 @173 | a | rounds paired without a card | 78 / 78 (not the 9 players of the match stored without colours) |
| team file: u16 @205 | a | roster place again | 86 / 87 (one member added late) |
| team file: u16 @209 | a | record i: the entry number at place i of the entries sorted by team and roster place | 87 / 87 |
| team file: u16 @221 / @223 | c (approximated) | board ranking: by p2, percentage, roster place, Buchholz; @223 = the place among players of the same roster place | order of the first three keys holds; the Buchholz differs |
| team file: i32 @296 | c (approximated) | a Buchholz: the plain sum of the opponents' p2 | 46 / 87 (SwissChess adjusts for unplayed rounds by a rule not found) |
| team file: i32 @300 | a | sum of the opponents' @296 | 87 / 87 given @296 |

## Team records (655 bytes)

| Offset | Class | Meaning | Evidence |
| --- | --- | --- | --- |
| name @0, u16 @201, @207, @213 | decoded | | |
| u16 @221 | decoded | final rank (read: the scoring system, below) | |
| u16 @203, @205 | b | 1 | 18 / 18 |
| u16 @215, @219; @217 | a | team number; 2000 + team number | 18 / 18 |
| u16 @223 | a | place | 18 / 18 |
| u16 @225, @227-231 | a | matches; won, drawn, lost | 18 / 18 |
| i16 @251, @256, @262; @258 | a | team colour data as for players; the rounds it covers | 18 / 18 |
| u16 @292 | a | match points × 2 (2-1-0) | 18 / 18 |
| i32 @296 | a | board points × 2 | 18 / 18 |
| i32 @300 | a | the opponents' match points × 4 (sum of their @292 × 2) | 18 / 18 |
| u16 @308 | a | 4 × matches − @292 | 18 / 18 |
| u16 @312 | a | 2 × boards × matches − @296 | 18 / 18 |
| @70-83 | c | digit fields (average ratings) — not written | |
| birth / attribute slots | b | blank padding | 18 / 18 |

## Team scoring

The final team ranks (@221) are ordered by 2-1-0 match points, then board
points, then @300 (18 / 18). Board points first is contradicted (a team with
18 board points and 4 match points ranks below one with 16 and 8); 3-1-0 is
contradicted (a team with 4 wins, 2 draws, 1 loss ranks above teams with
5 wins, 2 losses). The importer reads the scoring from the ranks
(`detectTeamScoring`) and assumes 2-1-0 when they do not tell.

## Byte diff of the export against the originals

`parseSwt → export` against each original, `SWT_DIFF_OUT=<file>` of the
opt-in test: differing bytes / file size, then the stale tails among them
(text after the NUL that SwissChess leaves and the exporter clears) and the
rest by region (all on the allowlist).

| File | Differing / total | Stale tails | Header | Player cards | Player records | Team records |
| --- | --- | --- | --- | --- | --- | --- |
| WJPT U08 | 257 / 23884 | 110 | 46 | 32 (rank snapshots) | 69 | |
| WJPT U10 | 264 / 29884 | 75 | 42 | 63 (rank snapshots) | 84 | |
| WJPT U12 | 200 / 25384 | 107 | 29 | 0 | 64 | |
| SSGT Kl. 1-2 | 216 / 27568 | 47 | 61 | 68 (rank snapshots) | 40 | |
| SSGT Kl. 3-7 | 311 / 25204 | 62 | 72 | 56 (rank snapshots) | 121 | |
| WAM groups (23) | 351-409 / 16232 | 189-266 | 98-103 | 0 (21 files), 10-16 (3 files) | 40-56 | |
| WVMM team | 1975 / 96124 | 1095 | 51 | 17 (colourless match) | 629 | 183 |

The cards are byte-identical apart from the rank snapshot @0-1 in the
individual files and the one match stored without colours in the team file;
the team cards are byte-identical. The rest of the header difference is
text the app does not store (short title, print lines, group names, the
name block) and session state (window, timestamps). The rest of the record
difference is DWZ-list data and categories the import does not keep, and, in
the team file, the board ranking and its Buchholz.

## Other layouts seen (club archive, 2022-2026)

`docs/tournaments/Schachturniere/` holds files of another arbiter and older
SwissChess versions; the opt-in test checks all of them (import, round trip,
game data of the cards). What they showed:

- **No round paired** (`u16 @5` = 0): the file holds no pairing cards at all,
  size = 13384 + (N + T)·655 (3 `.SWT` files, every `.R00` backup).
- **Teams for a team ranking** in an individual tournament (`u16 @1332` > 0):
  team records but no team cards, size = 13384 + N·R·19 + (N + T)·655;
  read as an individual file.
- **Boards per team 0** (`u16 @586`) in team files of 2025: the line-up places
  1-4 are on the cards; the board count is read from them.
- **A "spielfrei" team** with "spielfrei" players (its line-up): the players
  are no roster; the opposing team's players hold colour 2, opponent 0,
  result code 13, no-game flag (a team bye).
- **"unbesetzt" placeholders**: a player record per empty board ("unbesetzt",
  or a label such as "M 7 Br 4"), always losing with the flag 0x22. Imported
  as a player with forfeit losses (not recognized as an unstaffed board).
- **Refused**: a team file without line-up places (2023) and team result
  codes 6 / 7 / 11 / 13 / 14 on boards whose codes do not mirror (meaning
  unknown). See `KNOWN_REFUSALS` in the opt-in test.

## Opponent numbers after a re-sort of the starting list

"5. MJOT 2023 Blitzschach" (individual Swiss, 7 rounds) and its round
backups `.R00`-`.R06`: `.R00`-`.R03` read as they are; `.R04`-`.R06` and the
`.SWT` failed with `OPPONENT_MISMATCH` ("entry 1 is paired against 12, but
12 against 22"). What the backups show (records compared by name between
consecutive backups, names never printed):

- `.R03` → `.R04`: one new player and the late entrant of `.R03` (record 24,
  no card in rounds 1-3) were sorted into the starting list: new places 7
  and 16; old records 7-14 moved to 8-15, 15-23 to 17-25, the bye dummy from
  25 to 26. The records **and their cards** moved (the cards of a player are
  his, at his new place).
- The opponent field (u16 @9) of the game cards of rounds 1-4 still holds
  the opponent's place **before** the sort ("card number"), also in round 4,
  which was paired before the sort; rounds 5-7 (paired after it) hold the
  new places. The cards against the bye dummy are the exception: the
  dummy's own cards and the pointers at it hold the new places in every
  round.
- No field stores the old number: every u16 / byte offset of the 655-byte
  record and every array in the header was checked for the old number or
  the permutation (`.R04`): none matches.
- The board (u16 @13) is the same on both cards of a game and unique per
  game in every round of these files (the bye has its own board).

Recovery (`renumberOpponentsByBoard` in `rounds.ts`, tried only after the
plain reading refused a file with `OPPONENT_MISMATCH`): the two cards of a
board are one game; the opponent fields must still fit one numbering per run
of consecutive rounds (every record one number, no number twice, never the
dummy's place; a round that does not fit the run starts the next run), and
every board must hold exactly two cards. Then `extractRounds` checks colours,
boards and results as for any file; the import warns `OPPONENTS_RENUMBERED`
with the runs. Anything that does not fit keeps the original refusal.

Evidence: the recovered rounds 1-3 of `.R04`, `.R05`, `.R06` and `.SWT` equal
the rounds of the consistent `.R03` game by game (by player name, 12 / 12 per
round), each backup's recovered rounds equal the next backup's, and the
points of every player from the recovered rounds equal the cached points of
the record (u16 @292) for 25 / 25 players in each of the four files. The run
of this file: rounds 1-4 (18 records moved), rounds 5-7 as they are.
