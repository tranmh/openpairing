# src/lib/online — tournament games played in the browser

Plan, decisions and the HTTP contract: `docs/plans/online-play.md` (the "Implementation
notes" section is binding). QA checklist: `docs/qa/online-play.md`.

## Shape

- **Pure engine** (client-safe, no DB import; tested in `__tests__/`): `types.ts`
  (`OnlineGameView`, `Seat`, `Termination`, `splitMoves`), `rules.ts` (chessops:
  `startFenFor` incl. Chess960, `replay`, `applyMove`, `legalTargets`, automatic ends —
  mate, stalemate, insufficient material, threefold, 50 moves), `clock.ts` (stored ms as of
  `turnStartedAt`, increment, `deadlineOf`, bounds 1–180 min / 0–60 s), `outcome.ts`
  (termination → `GameResult`; `ADJUDICATION_RESULTS`), `decide.ts` (`decideMove`,
  `decidePlayerAction`, `decideFlag`, `decideControl` → refusal or column patch;
  `ONLINE_REFUSALS`), `pgn.ts` (`buildPgn` with `%clk`), `seat.ts` (`seatOf`),
  `board-view.ts` (what the board draws at a ply), `player-results.ts` (portal / kiosk
  refusal `ONLINE_PLAY_RESULTS`).
- **Server writers / reads** (server-only): `store.ts` (`GAME_INCLUDE`, `lockGame`,
  `toView`, venue board numbering), `play.ts` (move, action, flag, control — one
  transaction each), `settle.ts` (result into the result entry), `start-round.ts`
  (`startOnlineGames`, `countStartable`, `isStartable`), `mirror.ts` (the `BroadcastGame`
  mirror, `rebuildOnlineMirror` after a restore, `deleteOnlineMirror` after a re-pair),
  `sweeper.ts` (1 s tick), `hub.ts` (in-process fan-out + presence), `chat.ts`,
  `visitor.ts` (`resolveVisitorPlayerIds`: portal email cookie, walk-in cookie, access-slip
  session, linked user; `readVisitorIdentity` + `playerIdsOfIdentity` = the same split in a
  read and a re-check), `seat-watch.ts` (`watchVisitorSeat`: an open player stream re-checks
  its seat on every slip revoke / re-issue and every 60 s; lost → SSE event `revoked`, the
  stream closed), `archive.ts` ("My games", the arbiter overview, `gamePgn`).
- **Routes**: player `src/app/api/public/tournaments/[slugOrId]/online/` (shared guards in
  its `_actions/shared.ts`: published + `onlinePlay` or 404, seat or 403 `NO_SEAT`),
  arbiter `src/app/api/tournaments/[id]/online/` (`requireTournamentAccess` for mutations,
  `requireTournamentReadAccess` for reads). Refusal body and PGN download:
  `src/lib/api/online.ts`; SSE plumbing (heartbeat 25 s, one clean-up):
  `src/lib/api/sse.ts`. Bodies: `src/lib/validations/online.ts`.
- **UI**: `src/components/online/` (player page pieces, `play-board.tsx`, hooks, requests,
  logic) and `src/components/online/arbiter/` (Online tab, game card / dialog).

## Rules

- **Locks.** A move / action / flag / arbiter control locks only its `OnlineGame` row
  (`lockGame`, `FOR UPDATE`), runs a `decide*` function, writes the patch with
  `version: { increment: 1 }` and upserts the mirror in the same transaction. It never locks
  a Round row and never writes the Tournament row: `bumpBroadcastRevision` runs after
  commit, in its own statement (a restore holds the Tournament row and cascades into game
  rows). Start and settle follow the global order (`src/lib/CLAUDE.md`): Round row first
  (`lockRound`), then the rows under it.
- **Single replica.** The hub (`globalThis` `EventEmitter`s) and the sweeper live in one
  Node process, like the broadcast poller and the job runner. A second replica would miss
  events and flag twice (harmlessly: the flag is decided under the row lock). The database
  is the truth: every event carries `version`, a client that sees a gap re-fetches;
  deadlines are stored (`deadlineAt`), so a restart loses nothing.
- **Settling a result.** A move / action / control that finishes a game calls
  `settleGame` after commit; the sweeper retries finished games with `settledAt` null
  after 5 s. Settle enters the result through `enterIndividualResultsTx` /
  `enterTeamResultsTx` (`src/lib/results/entry.ts`), audits `RESULT_ENTERED` as
  `systemActor("online-play")`, then `syncTournamentStatus` and `fireNextRoundPaired`. A
  result entered by hand meanwhile, a completed or deleted round, or a result-entry refusal
  marks the game settled without writing. A player who flags without having moved loses
  by forfeit (`NO_SHOW`); a flag against bare material is a draw. The arbiter overrides
  with the ordinary result entry. A running or paused game whose result was decided elsewhere (its pairing / board
  pairing has a result, or its round is COMPLETED: hand entry, force-complete, random fill)
  is aborted by the sweeper through `controlGame` abort and marked settled
  (`DECIDED_ELSEWHERE_WHERE`, `sweeper.ts`). A type conversion after rounds refuses while
  any game runs or is paused (`ONLINE_GAMES_RUNNING`, `runningOnlineGamesBlock`).
- **Identities end at once.** A walk-in cookie carries its slip (`slipId`); a revoked or
  re-issued slip ends the portal identity, every request's seat (403 `NO_SEAT`) and an open
  stream (seat watch) at once — never "until the cookie expires" (finding 91).
- **Spectating = the mirror.** Spectators get no SSE and no seat routes for a running game.
  Every game is mirrored into a `BroadcastGame` of the tournament's one `ONLINE` source, so
  the public Games tab, the kiosk games view and `games.pgn` show it through their 5 s
  revision polling. Team boards use the broadcast venue numbering (`venueBoardOf`).
- **Interplay.** A started, not aborted game locks its pairing like a result
  (`isLockingOnlineGame`, `src/lib/pairing/locked-games.ts`). Portal and kiosk result
  submission answer 409 `ONLINE_PLAY_RESULTS`. `onlinePlay` and the time control are frozen
  while a game is ACTIVE / PAUSED (`ONLINE_SETTINGS_LOCKED`, `settings-locks.ts`); the chat
  switch is not.
- **What is saved.** A game keeps its full move list, clocks per move, termination and
  result after it ended ("Saved games"): players replay it from "My games", arbiters from
  the Online tab, anyone downloads its PGN once it is over. A backup carries
  `OnlineGame` inside its pairing / board pairing (`ONLINE_GAME_BACKUP_FIELDS`); a game
  running at backup time is restored ABORTED (`restoredOnlineGameState`), and the mirror is
  rebuilt (`rebuildOnlineMirror`). Chat is not carried. Duplicates / test copies take the
  four settings (`tournament-cloneable-fields.ts`), never the games.

## How to add …

- **A termination**: add it to `Termination` (`types.ts`) and the Prisma enum (a new
  migration — ask first), detect it in `rules.ts` or decide it in `decide.ts`, map it in
  `outcome.ts`, add its label key under `online.play.termination` (`TERMINATION_KEYS` in `components/online/online-logic.ts`) in `de` + `en` and the
  other 29 bundles, and cover it in `__tests__/rules.test.ts` / `decide.test.ts`.
- **An arbiter control**: a variant of `ArbiterControl` + a `case` in `decideControl`, the
  Zod branch in `arbiterControlSchema`, its audit meta in the PATCH route's `controlMeta`,
  the button in `components/online/arbiter/game-dialog.tsx`, the e2e case in
  `e2e/tests/api/online-play/clock-and-arbiter.spec.ts`.
- **A player action**: `PLAYER_ACTIONS` + a `case` in `decidePlayerAction`
  (`onlineActionSchema` follows), the button in `components/online/game-room.tsx`, keys
  in the `online` namespace, tests in `decide.test.ts` and the e2e play spec.
- New refusal codes go into `ONLINE_REFUSALS` and `online.errors.<CODE>` (every bundle).
- New routes: MCP catalogue or `EXCLUDED_ROUTES` (`sse` / `portal-cookie`) and
  `src/lib/api-token/scope.ts` (`src/app/api/CLAUDE.md`, item 8).

## Commands

```bash
npx vitest run src/lib/online src/components/online "src/app/api/public/tournaments/[slugOrId]/online" "src/app/api/tournaments/[id]/online"
./e2e/run.sh --driver api -- tests/api/online-play/     # needs a dev server; see e2e/CLAUDE.md
./e2e/run.sh --driver ui  -- tests/ui/online-play/
```
