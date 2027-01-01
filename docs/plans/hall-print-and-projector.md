# Hall print-outs and projector view

Both read what the pairings, standings and kiosk pages read; nothing is stored. No migration.

## Print (`/print/[id]?view=pairings|standings&round=&category=`)

- Buttons on the dashboard pages for pairings and standings, opened in a new window outside the dashboard layout, so no menu reaches the paper.
- Pairings by board (board, White, Black, points before the round, an empty result box) or alphabetically with one row per player. Byes come last in both orders.
- Table: rank, name, club, Elo, points and the tournament's tiebreaks. The Elo column falls back to the tournament's rating, labelled as such, when nobody has an Elo.
- A4, portrait or landscape, black on white. The sheets are built in the browser from measured row heights (`src/lib/hall/paginate.ts`). So every sheet has the tournament, round, time and "page x of y", the table head repeats and no row is cut.
- An earlier round prints the points before that round; its result box stays empty.

## Projector (`/projector/[slugOrId]`)

- Every pairing of the current round on one screen. `projectorLayout` picks the column count with the largest font. Names are measured in the page's font; the few much longer than the rest are cut.
- Reads `snapshot/pairings` every 5 seconds. After three failures in a row the screen says it may be out of date.
- Light / dark (kept per browser) and full screen; the two buttons hide when the mouse rests. Nothing can be edited.
- A published tournament is open to anyone. Any other needs the access of the dashboard: login first, 404 without access.

## Tournament types

- `SWISS`, `ROUND_ROBIN`, `KNOCKOUT`: one row per pairing, an encounter in one row with its score so far ("1,5:0,5"). A knockout has no points before the round; its table shows the bracket ranks.
- `WAM` and grouped stages: a heading per group.
- `SWISS_TEAM`, `RR_TEAM`, `KNOCKOUT_TEAM`: one row per match, with match points. A league result held back for approval is not shown.

## Checked

Projector at 1920×1080 and 1280×720 with 5, 20 and 50 pairings; print with 10 and 99 players in both orientations and orders (PDF page count, no cut row). Pure tests: `src/lib/hall/__tests__/`.
