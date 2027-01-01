# Double elimination (individual knockout)

Extends the existing double elimination (`koBracketFormat = DOUBLE_ELIMINATION`) with a start setting, one drawing of both brackets and corrections. Teams stay single elimination.

## Settings

- `koAllStartUpper` (default true, migration `20261231120000_double_elimination_split_start`: one column with a constant default, no rewrite of existing rows; rollback: drop the column). Off: the better seeded start in the upper bracket, the others in the lower one, out at their first loss. The director may change the split before round 1 (`PUT …/bracket-starts`, stored in `Player.koBracket`; NULL = by the seeding). `koUpperStartCount` / `koLowerStartCount` (migration `20270101120000_follow_up_stages_wam_boost`, NULL = half and half) say how many start where, e.g. 4 and 8; the byes this gives are shown before round 1. At least two players per bracket.
- `koGrandFinalMode`: `SINGLE_FINAL` = one match, `BRACKET_RESET` = a second match when the player from the lower bracket wins the first.
- Both are locked once a round exists (`settings-locks.ts`).

## Rules

- `planDoubleElimRounds` (`round-dispatch.ts`) plans every step; an upper and a lower round paired in the same step are played at the same time. The arbiter confirms the next step when both are finished (decision 2026-12-30).
- Losers drop so that a rematch comes as late as possible (`dropOrder`). An empty place is a bye of the best seeded.
- In an uneven field the lower bracket may need more rounds than the usual two per upper round.
- Places: 1 and 2 from the grand final, 3 the loser of the last lower round, 4 the loser of the one before, then shared places per lower round. No match for third place.

## Drawing and lists

- `double-elim-view.ts` runs the generator's planner with stand-ins for winners and losers not known yet, so the drawing cannot disagree with the pairing. A player waiting for the next lower round has a bye row in the database and no box.
- `parallel-rounds.ts` finds the round beside a round; the arbiter's tabs, the public list, the kiosk, the projector, the hall print and the board numbers treat the two as one round. Boards are unique over both.

## Corrections

A corrected result that changes a winner after later rounds were paired:

1. No match depending on it was played: winner and loser change places in both brackets, silently.
2. Some were: 409 `KO_RESULT_RECALCULATE` names them. Accepted (`acknowledge`), `recalculateBrackets` swaps the two players up to the first round where one of them played, clears those matches with their tiebreak games, and deletes the rounds after it. Other matches of that round, and the round played beside the corrected one, stay. A backup is taken first.
3. A game with an online or broadcast game attached: the old answer `KO_RESULT_LATER_ROUND` (delete the later rounds first).

Tests: `lib/knockout/__tests__/double-elim-view.test.ts` (drawing = pairing for every size), `double-elimination.pglite.test.ts` (whole tournaments through the routes).
