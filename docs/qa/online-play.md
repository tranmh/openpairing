# QA — Online play (tournament games in the browser)

Feature: an arbiter turns on online play for a tournament, starts a round, and every
pairing / team board becomes a playable game with server-run clocks; a finished game
writes its result through the ordinary result entry, is mirrored to the public Games tab,
and stays saved for replay and PGN download. Plan: `docs/plans/online-play.md`; guide:
`src/lib/online/CLAUDE.md`.

> Legend per cell: `[x]` exercised by an automated test (method noted); `[r]` verified by
> code review; `[ ]` manual pass (a tester performs it, see "Manual checks" below).
> Automated: `e2e/tests/api/online-play/*.spec.ts` (api project) and
> `e2e/tests/ui/online-play/play-game.spec.ts` (ui project), plus the vitest suites under
> `src/lib/online`, `src/components/online` and the two route folders.

## Surfaces under test

1. Settings → self-service tab, section "Online play" (switch, base minutes, increment, chat switch, help texts, lock while games run).
2. Arbiter Online tab (`/tournaments/[id]/online`): round picker, "Start round", board grid with live clocks, board dialog (pause / resume, set clocks, adjudicate, abort, restart, chat, PGN).
3. Player portal (`/public/tournaments/[slugOrId]/portal`): "Your game — play now" card, "My games" list.
4. Player game page (`/public/tournaments/[slugOrId]/play/[gameId]`): board (click, drag, keyboard, promotion picker), clocks, move list and navigation, draw / resign, opponent presence, chat, PGN download, replay of a finished game.
5. Spectators: public Games tab, kiosk `view=games`, `games.pgn` (the mirror).

## Test matrix

Roles × surface × viewport (375 / 768 / 1280) × locale (DE, EN, `ar` for RTL).

### Settings section

- [r] ARBITER (owner / FULL collaborator) — section visible, bounds 1–180 min, 0–60 s; Zod errors inline
- [x] Time control and `onlinePlay` locked while a game is ACTIVE / PAUSED (409 `ONLINE_SETTINGS_LOCKED`), chat switch free, unlocked once all games ended — *api e2e `interplay.spec`*
- [ ] Lock explained in the form (disabled fields + reason) — DE / EN / `ar`, 375 / 1280

### Arbiter Online tab

- [x] Start round (count, second press starts 0), board grid follows moves live — *api e2e `clock-and-arbiter.spec`, ui e2e (card updates after resign)*
- [x] Dialog pause → the players see "paused"; resume — *ui e2e*
- [x] Pause / resume / set clocks / adjudicate / abort / restart contracts, refusal codes — *api e2e*
- [x] Foreign ARBITER: reads the tab (200), every mutation 403 — *api e2e*
- [r] ADMIN / SUPER_ADMIN — same guards (`canManageTournaments`)
- [x] axe WCAG A/AA, tab and dialog, 375 + 1280, DE + EN; no horizontal overflow at 375 — *ui e2e*
- [ ] 768 px and `ar` (RTL): grid wraps, clocks readable, dialog scrolls; board stays LTR
- [ ] Not-settled marker shown when a finished game's result has not reached the pairing (e.g. the arbiter entered another result first)
- [r] loading.tsx / error.tsx present

### Player portal card

- [x] "Play now" card links to the running game, seat and opponent named — *ui e2e*
- [x] `GET …/online/mine` lists every game of the visitor, newest round first, with the seat — *api e2e*
- [x] Result submission hidden / refused with online play (409 `ONLINE_PLAY_RESULTS`, portal and kiosk) — *api e2e*
- [ ] "My games" with finished games: replay link opens the finished game; DE / EN / `ar`, 375

### Player game page

- [x] Click-to-move (White) and pointer drag (Black); both boards and move lists update without reload — *ui e2e*
- [x] Promotion through the picker (b7xa8=Q) — *ui e2e*
- [x] Resign through the confirm dialog; result line on both screens — *ui e2e*
- [x] axe WCAG A/AA at 375 + 1280, DE + EN; no horizontal overflow at 375 — *ui e2e*
- [ ] Keyboard only: focus the board, arrow keys move over the squares, Enter / Space picks and drops, the picker takes focus
- [ ] Draw offer received: banner with accept / decline; a move declines
- [ ] Opponent presence dot goes off when the opponent closes the tab, on again when they return
- [ ] RTL (`ar`): page mirrored, board, move list and clocks LTR
- [ ] Anonymous visitor on a running game: "not available" with a link to the Games tab; after the end: replay + PGN

### Spectators

- [x] Broadcast snapshot shows the finished game (`FINISHED`, `1-0`), `games.pgn` contains the moves — *api e2e `play.spec`*
- [ ] Games tab during a game: board advances within ~5 s of a move; LIVE badge; kiosk `view=games` the same

### Tournament types

- [x] SWISS — full game, draws, resignations, refusals — *api e2e*
- [x] SWISS_TEAM (2 boards) — checkmate + agreed draw; board results and match score — *api e2e `systems-and-backup.spec`*
- [x] KNOCKOUT single elimination — winners of the online games advance to round 2 — *api e2e*
- [r] ROUND_ROBIN, WAM — Pairing rows, same path as SWISS (settle unit tests per type)
- [r] RR_TEAM, KNOCKOUT_TEAM — BoardPairing path as SWISS_TEAM (settle unit tests)
- [ ] KNOCKOUT with a tiebreak round (two games per match, level) — see manual checks
- [ ] Chess960 — see manual checks

### Saved games / backup

- [x] Backup export + import: the game is listed for the player with its moves and in the public snapshot — *api e2e*
- [r] A game running at backup time is restored ABORTED (`restoredOnlineGameState`, unit tests)

## Manual checks

Use `npm run dev`, a tournament with online play on, a short time control (e.g. 3+2), and
two devices (or two browsers) signed into the portal as the two players (magic link).

1. **Two devices play a game.** Arbiter starts the round; both players open "Play now".
   Play 10+ moves mixing click and drag (touch on a phone). Clocks tick on the side to move
   only; the increment is added after each move; both move lists match.
2. **Disconnect and reconnect.** Turn the phone's network off for 20 s during the
   opponent's turn: "Reconnecting…" shows, the opponent's presence dot goes off. Network
   back on: the board catches up without reload, moves made meanwhile appear.
3. **Clock at zero.** Let one side's clock run out (or set it to 0:05 in the arbiter
   dialog). Within ~1 s the game ends: no move made → forfeit win (`NO_SHOW`), otherwise
   loss on time; king alone against a lone king → draw. The pairing shows the result.
4. **Server restart mid-game.** Stop `npm run dev` for ~30 s while a clock runs, start it
   again. The clock has kept running (deadline in the database); a clock that ran out during
   the restart is flagged on the first sweep; open pages reconnect.
5. **Arbiter controls.** Pause (players see "paused", moves refused), set clocks, resume,
   adjudicate a second board, abort a third (no result) and restart it (new game, full
   clocks, chat gone). Every control appears in the tournament's activity log.
6. **Chat off.** Turn the chat switch off in the settings during a game: the chat box
   disappears / refuses; turning it on again shows the earlier messages. The notice "the
   arbiters can read this chat" is visible.
7. **RTL locale.** Switch to `ar`: portal card, play page, arbiter tab mirrored; board,
   notation and clocks stay left-to-right; no clipped labels at 375 px.
8. **Chess960.** Tournament with Chess960 (mode GAME): each board starts from its own
   position (the arbiter's dialog and the player board match); castle both sides by moving
   the king onto its rook and by the king's target square; the PGN carries `SetUp` / `FEN`
   / `Variant` and replays in an external viewer.
9. **Team match.** Swiss team, 4 boards: start the round; all boards of a match play in
   parallel; the venue board numbers in the public Games tab run 1..N across matches; the
   match score updates per finished board.
10. **Knockout tiebreak.** Knockout with two games per match: draw both online; the
    tiebreak round is generated and its games are started online with the same time
    control; the winner advances.
11. **Pairing lock.** While a game runs, the pairing editor refuses to change that board
    and explains why; after an abort the board is editable again.

## Verification log

- api: `./e2e/run.sh --driver api -- tests/api/online-play/` — 19 tests.
- ui: `./e2e/run.sh --driver ui -- tests/ui/online-play/` — 2 tests (game flow; axe +
  overflow at 375 / 1280 in DE + EN). No screenshot baselines: the clocks tick, so a pixel
  snapshot is not deterministic.
