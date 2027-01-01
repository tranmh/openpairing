# Score sheets, DWZ calculator, surveys, readability

## What there was

- Games are replayed on `/public/tournaments/[slug]/games` (broadcast and online games, PGN); photos go through
  `src/lib/storage` (metadata stripped).
- A DWZ preview after completed rounds (`src/lib/dwz/calculator.ts`) with the formula of the former regulation (E, J).
- A mail and a portal card after the end. No survey.
- Fixed pixel sizes, one colour scheme.

## 1. Score sheets

- `ScoreSheet` (one per player, game and game number) and `ScoreSheetPhoto`. What is written stays as written
  (`text`); the move it stands for (`san`) is separate.
- `src/lib/score-sheets/notation.ts` (pure): German and English piece letters, every move checked against the
  position. States: `ok`, `unsure` (read badly, or more than one move fits), `illegal`, `unreadable`, `waiting` (behind
  a move that is not settled). Suggestions are legal moves, the most similar first. Nothing is ever put in for the player.
- Public only after the player confirmed a game in which every move is settled; the server checks again. A change takes
  it back until it is confirmed again. The official result is never written; a difference is shown.
- Photos: the player and the arbiter only, both may delete them. Stored under the tournament's prefix, so deleting the
  tournament deletes them.
- Reading a photo is a server interface (`src/lib/score-sheets/reader.ts`) that no service fills yet: which one is the
  owner's decision. Without one the game is entered by hand (typed, pasted or on the board).

## 2. DWZ calculator

- `src/lib/dwz/wo2026.ts`: the regulation in force (Wertungsordnung of the DSB, edition 2026), tested with the example
  tournament of its Anhang 3.1. The older preview stays as it is.
- Page `/public/tournaments/[slug]/dwz`, only where the tournament is rated for the DWZ: the next game won, drawn and
  lost on top of the results so far, further rounds with assumed opponents.
- Opponents without a DWZ do not count (Anhang 3.3 a 1). A player without one: the first DWZ from five such games on.
- The year of birth is filled in for one's own player only; for anyone else it is asked for.

## 3. Survey

- `Survey` (questions), `SurveyParticipant` (who took part, no time), `SurveyAnswer` (what was answered: random id, no
  time, no player). Nothing joins the last two. The arbiter sees numbers from five answers on, never who took part.
- The questions are fixed from the first answer on.
- After the end: a mail with a personal link per player, and a card in the portal and on the tournament's page.

## 4. Readability

- Two switches in the footer and in the header of every page: larger text (the whole page is enlarged, fixed sizes too), and
  high contrast (another set of colour tokens). Kept in two cookies, so the server renders the page right at once; before
  the first choice the system settings count (`prefers-contrast`, the browser's font size).
