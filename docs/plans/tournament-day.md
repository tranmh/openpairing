# The tournament day: name badges, round clock, hall plan, players' reports

## What there was

- Print-outs (`/print/[id]`), table slips and the projector (`/projector/[slugOrId]`, polls the pairings snapshot).
- A start time per round (`RoundSchedule`), no default time (grace period), no clock.
- The portal's "withdraw" button; no other word from a player to the arbiter during a round.

## 1. Name badges and table cards

`src/lib/hall/cards.ts` lays cards of a chosen size (millimetres) and number on A4 sheets, `cards-pdf.ts` draws them with
cut lines (`src/lib/pdf`). A name takes one or two lines, whichever is larger; it is made smaller, never cut off.
Page `/tournaments/[id]/cards`, route `POST /api/tournaments/[id]/cards`. Chosen players limit both kinds (for table
cards: the tables they sit at). The neutral cards carry only the table number.

**Table number** (`src/lib/hall/tables.ts`): the board number. Where boards start again at 1 inside a round (team matches,
groups), the tables are counted on through the round: match 3, board 2 of 4 = table 10.

## 2. Round clock

- `RoundSchedule` gets `graceMinutes` and `pausedAt`. The start of a round stays one fact: `dateTime`. "Move by 5
  minutes", "start now" and "continue" (the pause is added) write it.
- A round without a value of its own takes the grace period of the round before it, the first one 30 minutes.
- `src/lib/hall/clock.ts` (pure): phase (before the start / grace period / expired / paused) and seconds left.
- Devices read the clock with the server's time and show the difference, whatever their own clock says.
- Nothing is scored when the time is over.

## 3. Hall plan

- `HallPlan` (one per tournament) and `HallPlanTemplate` (per account). Layout: rooms with tables, entrance, stage, labels.
- Editor on `/tournaments/[id]/hall`: drag, arrow keys, turn, rows of tables. Warnings: a number given twice, a board
  of the round without a table.
- Public page `/public/tournaments/[slug]/hall`: own table, search by table or name.

## 4. Players' reports

- `PlayerReport`: `LATE` (minutes after the start), `CANCEL` (this game), `WITHDRAW` (at once out of the coming rounds).
- `GET / POST /api/public/tournaments/[slug]/my-round`: only for the visitor's own player rows. An access slip may
  report a delay or a cancelled game, not a withdrawal.
- The arbiter's marks stand beside the name in every pairing list and at the table in the hall plan, over a stream
  (`…/player-reports/stream`, one process as online play). The arbiter confirms with a result, or undoes.
- The opponent is told the minutes only.

## Offline and backups

The reports and the hall plan stay on the server they were made on (`serverOnly`, not in a backup). Grace period and
pause travel with the round's schedule row.
