# Online play — tournament games played in the browser

## Status

Implemented: the `onlinePlay` settings and their lock, the pure engine (`src/lib/online/`),
start / move / action / flag / arbiter controls (pause, resume, set clocks, adjudicate,
abort, restart), settling into the result entry for all seven types, the sweeper, the SSE
hub, the `BroadcastGame` mirror (public Games tab, kiosk, `games.pgn`), chat, saved games
("My games", arbiter list, PGN) carried in backups, the player page, the portal card, the
arbiter's Online tab, the portal / kiosk submission refusal. Guide: `src/lib/online/CLAUDE.md`;
QA: `docs/qa/online-play.md`; e2e: `e2e/tests/{api,ui}/online-play/`.

Known limitations:
- **Single replica.** The hub (`hub.ts`) and the sweeper (`sweeper.ts`) live in one Node
  process; a second replica would not see the other's SSE subscribers.
- **No premoves, no takebacks** (player actions are `resign`, `offer-draw`, `accept-draw`,
  `decline-draw` only).
- **Threefold repetition and the 50-move rule end the game automatically** as a draw; no
  claim is needed or possible.
- **Spectators see moves with up to 5 s delay**: they follow the mirror through the Games
  tab's 5 s revision polling, not SSE.
- **Test copies (and draft tournaments) are not public**, so players cannot reach the player
  routes of one; online play there can only be checked through the API by the arbiter.
- A game running when a backup is taken is restored ABORTED (the arbiter restarts it); chat
  is not carried in backups.

## Context

OpenPairing pairs players and records results, but the games themselves happen elsewhere.
This adds playing the games of a tournament online: an arbiter marks a tournament as
online, starts a round, and every pairing becomes a playable board with server-run clocks.
A finished game writes its result through the existing result entry, so standings and the
next round work unchanged.

Decisions taken with the user:

| Topic | Decision |
|---|---|
| Purpose | Tournament games only (no casual games, no lobby) |
| Scope switch | Whole tournament (`onlinePlay` setting), all seven tournament types |
| Players | Existing portal identity (magic link, walk-in cookie) or signed-in account owning the Player row |
| Time control | One base + increment per tournament |
| Start | Arbiter starts the round; White's clock runs at once; absent / disconnected players lose on time |
| Result | Written automatically; arbiter overrides with the existing tools; no cheat detection |
| V1 extras | Arbiter controls, public spectating, Chess960 + team boards, chat |
| Chat | Two players + arbiters only, tournament switch to turn it off, deleted with the tournament |

What exists and is reused: `chessops` (already a dependency), the broadcast feature
(`BroadcastGame`, public Games tab, kiosk games view, PGN download), the result-entry
transactions, the portal cookies, the poller's timer pattern, the admin SSE stream.

What does not exist: a WebSocket server (Next standalone `node server.js`, single replica),
an interactive board (`FenDiagram` is a static SVG), single-move validation, and a helper
that answers "which Player rows is this visitor".

## Design

### Transport: SSE down, POST up
No custom server and no new dependency. Players and arbiters hold one `EventSource`;
moves and actions are ordinary POSTs. Fan-out is an in-process `EventEmitter` per game
(`src/lib/online/hub.ts`), single replica like `jobs/runner.ts` and the broadcast poller.
The database is the truth: every event carries the game `version`, and a client that
reconnects or sees a gap re-fetches the state. Unlike the job stream, the new stream sends
a comment heartbeat every 25 s (Cloudflare cuts idle streams) and removes its listener on
`request.signal` abort / `cancel()`. CSP `connect-src 'self'` already allows it.

Spectators do not get SSE. They use the existing 5 s revision polling of the Games tab.

### Data model (additive)
- `Tournament`: `onlinePlay Boolean @default(false)`, `onlineBaseMinutes Int @default(15)`,
  `onlineIncrementSeconds Int @default(10)`, `onlineChatEnabled Boolean @default(true)`.
- `OnlineGame`: `pairingId? @unique` / `boardPairingId? @unique` (Cascade), `roundId`,
  `tournamentId`, `status` (`ACTIVE | PAUSED | FINISHED | ABORTED`), `startFen`,
  `moves` (UCI list), `currentFen`, `ply`, `whiteMs`, `blackMs`, `turnStartedAt`,
  `deadlineAt` (indexed, null while paused / finished), `drawOfferBy`, `termination`
  (`CHECKMATE | STALEMATE | INSUFFICIENT | REPETITION | FIFTY_MOVES | AGREED | RESIGN |
  TIMEOUT | NO_SHOW | ADJUDICATED`), `result GameResult?`, `settledAt`, `version`,
  `startedAt`, `finishedAt`.
- `OnlineChatMessage`: `gameId` (Cascade), `sender` (`WHITE | BLACK | ARBITER`), `userId?`,
  `text` (≤ 500 chars), `createdAt`.
- `BroadcastSourceKind` gains `ONLINE` (its own migration: `ALTER TYPE … ADD VALUE`).

Migration impact: every existing row survives unchanged; four `Tournament` columns with
constant defaults (metadata-only in PostgreSQL 16, a brief ACCESS EXCLUSIVE lock, no
rewrite); two new empty tables. Rollback: drop the tables and columns; the enum value
cannot be dropped, so that part is forward-only (an unused value is harmless).

### Game engine — pure, `src/lib/online/`
- `rules.ts`: `applyMove(state, uci)` on `chessops` (`parseFen` → `Chess.fromSetup` →
  `parseUci` → `isLegal` → play). Start FEN from `resolveChess960Sp` + `spToFen`
  (`src/lib/chess960/`), so Chess960 castling comes from the setup. Ends detected:
  checkmate, stalemate, insufficient material, threefold repetition and 50 moves (both
  automatic; history rebuilt by replaying `moves`).
- `clock.ts`: remaining time = stored ms − (now − `turnStartedAt`); increment added after
  a move; `deadlineAt` recomputed. Time out against bare material is a draw.
- `outcome.ts`: termination → `GameResult`. A player who flags without having made a move
  loses by forfeit (`WHITE_WIN_FORFEIT` / `BLACK_WIN_FORFEIT`), every other end is a
  played result.
- `pgn.ts`: moves + clocks → PGN with `%clk`, via `chessops/pgn` as `broadcast/parse.ts` does.
- `seat.ts`: `resolveVisitorPlayerIds(tournamentId, session)` — email cookie
  (`emailEquals`), walk-in cookie, session `Player.userId` — the one helper the portal
  routes lack; `seatOf(game, playerIds)` → `WHITE | BLACK | null`.

### Writes
- **Move / action** (`play.ts`): one short transaction, `SELECT … FOR UPDATE` on the
  `OnlineGame` row only (no round lock, so boards do not serialize each other), checks
  seat, turn, `version`, applies, mirrors into `BroadcastGame`, bumps
  `Tournament.broadcastRevision`, then emits on the hub after commit.
- **Settle** (`settle.ts`): a second transaction for a finished game, in the global lock
  order (round, then game): `enterIndividualResultsTx` / `enterTeamResultsTx`
  (`src/lib/results/entry.ts`) with one result, `logAudit` `RESULT_ENTERED`, stamps
  `settledAt`. After commit: `syncTournamentStatus`, `fireNextRoundPaired` when the round
  completed — the same follow-ups as `_actions/enter-results.ts`. Idempotent; a
  `ROUND_COMPLETED` / already-entered refusal marks the game settled without writing.
- **Sweeper** (`sweeper.ts`, started from `src/instrumentation.ts`, copy of
  `broadcast/poller.ts`: module timer, re-entrancy guard, `unref`): every second, flags
  games with `deadlineAt <= now()` and retries unsettled finished games. Deadlines live in
  the database, so a restart loses nothing.
- **Start round** (`start-round.ts`): under the round lock, creates one `ACTIVE` game per
  non-bye pairing / board pairing that has no result, plus the tournament's `ONLINE`
  broadcast source on first use. Games are created at start, not at generation, so
  pairings stay editable until then.

### Interplay with existing features
- `locked-games.ts`: a pairing with a started online game is locked like one with a result.
  Deleting / regenerating a round cascades its games away.
- With `onlinePlay` on, portal and kiosk result submission are refused (new block code)
  and hidden; byes and arbiter entry are untouched.
- Settings lock: `onlinePlay` and the time control cannot change while a game is `ACTIVE`
  or `PAUSED` (`settings-locks.ts`, modelled on the Chess960 lock).
- Knockout: tiebreak rounds use the same time control. Armageddon stages need a check
  against `src/lib/knockout/CLAUDE.md` during phase 1 — if a drawn armageddon cannot be
  expressed as a plain result, that stage is excluded with an explained block.
- Backup / test copy: `OnlineGame` and `OnlineChatMessage` registered as `notCarried`
  (the result and the mirrored PGN are carried already); the four settings classified in
  `tournament-cloneable-fields.ts`.

### API (all through `route()`; Zod in `src/lib/validations/online.ts`)
Player, under `/api/public/tournaments/[slugOrId]/online/games/[gameId]`:
`GET` (state, seat-aware), `GET /stream` (SSE; seat required), `POST /move`,
`POST /action` (`resign`, `offer-draw`, `accept-draw`, `decline-draw`),
`GET|POST /chat`. Also `GET …/online/mine` — the visitor's current game for the portal card.

Arbiter, `requireTournamentAccess` (reads: `requireTournamentReadAccess`):
`GET /api/tournaments/[id]/online` (all boards), `GET …/online/stream`,
`POST …/rounds/[roundNumber]/online/start`,
`PATCH …/online/games/[gameId]` (`pause`, `resume`, `set-clocks`, `adjudicate`, `abort`,
`restart`), `GET|POST …/online/games/[gameId]/chat`.

Moves need no IP rate limit (seat + turn bound them); chat uses `consumeRateLimit` per
player. Register every route in `src/lib/mcp/api-catalog.ts` (catalogue or
`EXCLUDED_ROUTES` with `sse` / `portal-cookie`) and `src/lib/api-token/scope.ts`.

### UI
- `src/components/online/play-board.tsx`: an interactive board built on the existing
  piece set (`chess960/piece-paths.ts`): click-to-move and pointer drag, legal targets
  from `chessops`, orientation flip, promotion picker, last-move highlight, keyboard
  access. Own component rather than `chessground`, which is GPL-3.0.
- Player page `src/app/public/tournaments/[slugOrId]/play/[gameId]/page.tsx`: board,
  ticking clocks, move list, resign / draw, opponent presence, chat with a notice that
  arbiters can read it. Added to `PERSONAL_TOURNAMENT_PAGES` (`src/lib/sw/network-only.ts`).
  Hooks and requests split as `use-online-game.ts`, `online-api.ts`, `online-logic.ts`.
- Portal: a "Your game — play now" card in `src/components/public/portal-*.tsx`.
- Arbiter: new tab `online` in `src/lib/nav/tournament-tabs.ts` (shown when `onlinePlay`),
  page `src/app/(dashboard)/tournaments/[id]/online/` beside `broadcast/`: "Start round",
  grid of live boards with clocks, per-board controls and chat.
- Settings: an "Online play" section in `form/self-service-tab.tsx` (switch, base minutes,
  increment, chat switch), with help texts.
- Spectators: nothing new — the mirror feeds the public Games tab, kiosk view and PGN
  download (`src/lib/broadcast/snapshots.ts`).
- i18n: new `online` namespace in `de` + `en`, propagated to all 31 bundles.

## Phases
0. Worktree; plan committed as `docs/plans/online-play.md`.
1. Schema + migrations, pure engine with tests (rules, clock, outcome, PGN, seat).
2. Writes: play, settle, sweeper, start round, broadcast mirror; player and arbiter routes; hub + SSE.
3. Player page and board; portal card.
4. Arbiter tab and controls; settings section and locks; submission refusal.
5. Chat.
6. Registrations (backup, test copy, cloneable, audit fields, MCP catalogue), 31 locales,
   `docs/qa/online-play.md`, CODEMAP, a nested `src/lib/online/CLAUDE.md`.

## Verification
- Unit (`npx vitest run src/lib/online`): legal / illegal moves, Chess960 castling, every
  termination, clock arithmetic and flag fall with a fake clock, no-show → forfeit,
  settle idempotency, seat resolution for all three identity kinds.
- Route tests: wrong seat, wrong turn, stale `version`, finished game, chat off.
- One settle test per tournament type (all seven, plus a knockout tiebreak round and a
  team board) asserting result, round status and team score.
- Playwright `api`: start a round, play a scholar's mate through the endpoints, assert the
  pairing result, standings and the public games snapshot. Playwright `ui`: two browser
  contexts play a game with drag and click; arbiter pauses and adjudicates; axe run and
  screenshots at 375 / 768 / 1280 in DE, EN, `ar`.
- Manual on `npm run dev`: a test copy with a 1+0 control, let a clock run out, restart
  the server mid-game and confirm clocks and the flag survive.
- `npm run lint`, `npm test`, `npm run build`.

---

## Implementation notes (binding for every part)

Added after approval. Where these differ from the text above, these win.

### Saved games (user request)
A finished game stays stored with its full move list. Players (portal: "My games") and
arbiters (Online tab) can replay it and download its PGN later; the public Games tab shows
it through the mirror. `OnlineGame` is therefore **carried in backups** (keyed by its
pairing / board pairing) and restored with them; `OnlineChatMessage` is not carried.
A restore rebuilds the `BroadcastGame` mirror from the restored games.

### Already written (do not rewrite; extend only when needed)
`src/lib/online/`: `types.ts` (`Seat`, `OnlineGameView`, `splitMoves` …), `rules.ts`
(`startFenFor`, `replay`, `applyMove`, `legalTargets`, `isPromotion`, `sideToMove`,
`canWinOnTime`), `clock.ts`, `outcome.ts`, `pgn.ts` (`buildPgn`), `seat.ts` (`seatOf`),
`decide.ts` (`decideMove`, `decidePlayerAction`, `decideFlag`, `decideControl`,
`liveClocks`, `ONLINE_REFUSALS`, `GameColumns`, `GamePatch`). All pure, client-safe,
tested in `__tests__/`. Schema + migration `20261215202436_online_play` exist; do not
edit the migration. A further schema change is a new migration (ask first).

### Locks
- A move / action / flag / arbiter control takes **only the `OnlineGame` row**
  (`SELECT … FOR UPDATE`), runs a `decide*` function, writes the patch with
  `version: { increment: 1 }`, and upserts the `BroadcastGame` mirror in the same
  transaction. It never locks a Round row and never writes the Tournament row.
- `Tournament.broadcastRevision` is bumped **after commit** in its own statement (a
  restore holds the Tournament row and then cascades into game rows; bumping inside the
  move transaction could deadlock with it).
- Settle and start-round follow the global order: Round row first (`lockRound` /
  the result entry's own lock), then game rows.

### Server modules (`src/lib/online/`, server-only)
- `store.ts` — `GAME_INCLUDE`, `lockGame(tx, id)`, `toView(row, now): OnlineGameView`,
  `loadGameView(id)`.
- `hub.ts` — `globalThis` singleton `EventEmitter`s: per game and per tournament;
  `publishGame(view, tournamentId)`, `publishChat(gameId, message)`, `subscribeGame`,
  `subscribeTournament`, presence counts per seat (`presenceOf(gameId)`), each
  `subscribe*` returns an unsubscribe function.
- `mirror.ts` — `ensureOnlineSource(tx, tournamentId)`, `mirrorGame(tx, row)` (upsert by
  `pairingId` / `boardPairingId`; `LIVE` while ACTIVE / PAUSED, else `FINISHED`),
  `bumpBroadcastRevision(tournamentId)`.
- `play.ts` — `playMove(gameId, seat, uci, now)`, `playAction(gameId, seat, action, now)`,
  `flagGame(gameId, now)`, `controlGame(gameId, control, now)`; each returns
  `{ ok: true, view } | { ok: false, code: OnlineRefusal | "GAME_GONE" }`, and after
  commit bumps the revision, publishes, and calls `settleGame` when the game finished.
- `settle.ts` — `settleGame(gameId)`: idempotent; `enterIndividualResultsTx` /
  `enterTeamResultsTx` with `overridesBefore: 0`; a refusal (round completed, result
  already entered, round gone) rolls the transaction back and marks the game settled
  without writing a result; audit `RESULT_ENTERED` with `systemActor("online-play")`;
  after commit `syncTournamentStatus` and `fireNextRoundPaired`.
- `start-round.ts` — `startOnlineGames({ tournamentId, roundId, only?, now })`: under the
  round lock, for every non-bye pairing / board pairing whose result is `NOT_PLAYED` and
  that has no game, or a game that is `ABORTED` or (`FINISHED` and settled): replace /
  create an `ACTIVE` game. Refuses a `PENDING` or `COMPLETED` round and a tournament
  without `onlinePlay`. `only` restarts one board.
- `sweeper.ts` — `startOnlineSweeper()` / `stopOnlineSweeper()` / `tick()`: 1 s timer,
  flags due games, settles finished unsettled ones; started in `src/instrumentation.ts`.
- `visitor.ts` — `resolveVisitorPlayerIds(tournamentId, sessionUserId)`.
- `chat.ts` — `listChat(gameId)`, `postChat(...)` (500 chars, trimmed, refuses when the
  tournament's chat is off).
- `archive.ts` — the stored games of a player / a tournament for "My games" and the
  arbiter list, and `gamePgn(gameId)`.

### HTTP contract
Player routes, base `/api/public/tournaments/[slugOrId]/online`:

| Route | Answer |
|---|---|
| `GET /mine` | `{ games: { id, roundNumber, boardNumber, white, black, status, result, seat }[] }` — all of the visitor's games, newest round first |
| `GET /games/[gameId]` | `{ game: OnlineGameView, seat: Seat \| null, chatEnabled: boolean }`; a visitor without a seat gets it only once the game is over |
| `GET /games/[gameId]/stream` | SSE, seat required. Events: `game` (`OnlineGameView`), `chat` (message), `presence` (`{ WHITE: boolean, BLACK: boolean }`); comment heartbeat every 25 s |
| `POST /games/[gameId]/move` | body `{ uci }` → `{ game }` or 409 `{ error, code }` |
| `POST /games/[gameId]/action` | body `{ action }` (`resign`, `offer-draw`, `accept-draw`, `decline-draw`) → `{ game }` or 409 |
| `GET /games/[gameId]/chat` | `{ messages: { id, sender, text, createdAt }[] }`, seat required |
| `POST /games/[gameId]/chat` | body `{ text }` → `{ message }` |
| `GET /games/[gameId]/pgn` | the PGN as `application/x-chess-pgn`; seat, or anyone once the game is over |

Arbiter routes, base `/api/tournaments/[id]/online`:

| Route | Answer |
|---|---|
| `GET` | `{ rounds: { roundNumber, status, startable: number }[], games: (OnlineGameView & { settled: boolean })[] }` |
| `GET /stream` | SSE: `game`, `chat` (`{ gameId, message }`) for every game of the tournament |
| `POST /rounds/[roundNumber]/start` | body `{ pairingId? , boardPairingId? }` → `{ started: number }` |
| `PATCH /games/[gameId]` | body `ArbiterControl` → `{ game }` or 409 `{ error, code }` |
| `GET` / `POST /games/[gameId]/chat` | as the player routes, sender `ARBITER` |
| `GET /games/[gameId]/pgn` | the PGN |

Refusals are 409 `{ error: <translated>, code }` with `code` one of `ONLINE_REFUSALS`,
`GAME_GONE`, `NO_SEAT` (403), `ONLINE_PLAY_OFF`, `ROUND_NOT_STARTABLE`, `CHAT_OFF`.
i18n keys live in a new `online` namespace, authored in `de` + `en`.
