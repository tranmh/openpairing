# Knockout: live match table, entry through the tree, boards, registration mail

Built December 2026. No migration: every column used existed before.

## Decisions

| Topic | Decision |
| --- | --- |
| White of the Armageddon | set by the arbiter in the match dialog; Black has the draw odds |
| A drawn Armageddon | shown as ½ for White and 1 for Black; the stored result stays a draw |
| Rating files | the Armageddon is in none (as every tiebreak sub-round before) |
| Next round | the winner stands in the next box at once; the round is created only when the arbiter confirms it |
| Changing a winner | free while the next match has no result (its seat is swapped); after that only by hand (`KO_RESULT_LATER_ROUND`) |
| Teams | entry per board as before, only the new tree |
| Policy "manual" | stays manual, no automatic tiebreak |
| Registration mail | to the tournament's owner only |
| Clubs | every account, one per month; admins without a limit |

## How it works

- **One view model.** `src/lib/knockout/match-view.ts` turns the rounds into sections → columns → matches with a cell per game (colour, points, Armageddon apart). The arbiter's tree, table and list and the public page all draw it, so they cannot disagree. `diagram-layout.ts` (`treeLayout`) places the boxes and lines. A match of several games stands in its box as the match table itself (a field per game in the colour of the pieces, the Armageddon, the total); a match of one game shows its score.
- **Automatic tiebreak.** `src/lib/pairing/round-generation/ko-tiebreak-auto.ts` (`syncKoTiebreaks`) runs after each result of an individual knockout (round PATCH, approved submission, resolved dispute): a level match gets the next stage of the tournament's policy, a match no longer level loses its unplayed tiebreak game. A corrected winner takes the seat in the next match inside the result's transaction (`src/lib/results/ko-later-round.ts`).
- **Decided early.** The view model leaves out the games a decided match no longer needs.
- **Live.** The public page and the kiosk poll; `components/public/page-refresher.tsx` re-reads the server page. No public write route exists for the tree.
- **Round list.** `components/pairing/ko-match-list.tsx`: a block per match; player A stays on the left, every result reads A : B, a bar in the colour of the pieces beside it. All games of a best of n stand there from the start; a decided match drops the rest, a level one gets its tiebreak. The public pairings page draws the same blocks, read-only (`KoMatchList` without `actions`), and so do Swiss encounters (`EncounterList`). The digit keys work without a start button (`QuickResults`), in one of two orders: match by match, or game 1 of every match first. A knockout has no standings: no tab, `/standings` leads to the pairings, the public address shows the bracket. A round and its tiebreaks are one tab (teams keep a tab per round).
- **Corrections.** `supersededGames` (`match-view.ts`) names the played games a new result makes superfluous; the arbiter confirms before they are cleared, otherwise nothing changes. The API itself never deletes a game with a result.
- **Boards.** `src/lib/pairing/boards.ts` (applied by `round-generation/seat-plan.ts`) numbers a round after pairing: fixed boards (`Player.boardNumberPair`) first, the rest in the old order. The pairing itself (opponents, colours) is not touched. Two fixed boards in one game: the lower number, with a notice. `PATCH …/rounds/[n]/pairings/board` moves a game or, in a knockout, the whole match; a board used twice in a round is refused (`boardUsedTwice`), a swap is offered.
- **Quick entry.** `components/pairing/quick-results.tsx`: 1 = left wins, 0 = right wins, 2 or 5 = draw, then the next open game (from the end back to the first). Swiss, round robin, knockout and team boards.
- **Registration mail.** `src/lib/notify/new-registration.ts`, sent after the registration is stored and never awaited by the answer; a failure is logged.

## Second brief: tree, games, evaluation (2026-12-30)

- **Tree.** `components/knockout/bracket-tree.tsx` is the arbiter's and the public tree. Rounds can be hidden and, from 64 places on (`TWO_SIDED_ROUNDS`), the bracket runs from both sides to the final in the middle; "Seiten tauschen" changes the halves over. The choice is kept in the browser (`openpairing.koTree.<id>`), nothing is written. The match for third place stands under the final, the losers' ways in red. The tree stays on show after the end; the final table stands under it.
- **Final and third place** are one tab and one list (players; a team knockout keeps two tabs). Third place takes the board after the final's (`seatPlannedRounds`).
- **Games per round.** `Tournament.koRoundGames` (`lib/knockout/round-games.ts`, keys counted from the final), changed by `PUT …/knockout-games`. With a result in the round the route answers 409 `KO_GAMES_CONFIRM` first; a game with a result is never dropped; a round the next one was paired from is fixed.
- **Every game played** (`koPlayAllGames`): the round stays open until all regular games are in. Off: a decided match ends.
- **Bidding for Black** (`koArmageddonBidding`, `koArmageddonMaxSeconds`, table `ArmageddonBid`, `lib/knockout/armageddon-bids.ts`): both bid a time up to the maximum, the lower bid has Black with that time and the draw odds, White has the full time, equal bids are drawn by lot. Players bid with their account or portal sign-in (`GET/PUT /api/public/tournaments/[slug]/armageddon`), the arbiter can enter bids or reopen the bidding (`PUT …/armageddon-bids`). An amount is told to nobody, the arbiter included, until both have bid; the audit names none. Refused while the tournament is checked out to the offline app.
- **Player card.** `PlayerCardScope` / `PlayerName` (`components/pairing/player-card.tsx`), `GET …/players/[playerId]/card`.
- **Final table.** `lib/knockout/final-table.ts`, once every match is decided; shared places read "5.–8.".
- **Upsets.** `lib/reports/upsets.ts`: report type `upsets` and the public tab, all formats except league divisions (they have their statistics). Ratings of the start, DWZ against DWZ or Elo against Elo, no forfeits.

Migration `20261231100000_knockout_match_rules`: four columns on `Tournament` (constant defaults or nullable: no table rewrite, a short ACCESS EXCLUSIVE lock) and the new table `ArmageddonBid`. Existing rows keep their behaviour. Rollback: drop the table and the columns; bids and games-per-round settings are lost, games and results are not.

## Tests

`diagram-layout.test.ts`, `match-rules.test.ts`, `bidding-and-round-games.pglite.test.ts` (all in `src/lib/knockout/__tests__/`), `src/lib/reports/__tests__/upsets.test.ts`, `src/components/knockout/__tests__/bracket-tree.dom.test.tsx` cover the second brief.

`src/lib/knockout/__tests__/knockout-flow.pglite.test.ts` (the brief's example through the routes, boards, permissions, clubs, mail), `diagram-layout.test.ts`, `src/lib/pairing/__tests__/boards.test.ts`, `src/components/pairing/__tests__/dom/quick-results.dom.test.tsx`. The round-generation snapshots (`persist-characterization`) are unchanged.
