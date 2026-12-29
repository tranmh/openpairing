# Live game broadcast — PGN polling ingest + DGT LiveChess 2 ingest

Bring the actual chess games into OpenPairing2: ingest live PGN (Part A) or a DGT
LiveChess 2 feed (Part B), match games to pairings, and show live/replayable boards on
the public tournament page and kiosk, with per-round PGN downloads.

**Parallel-work audit (2026-06-12):** no existing plan touches PGN, game records,
broadcasting, or DGT. `docs/plans/kiosk-mode.md` owns the public snapshot + polling
pattern — this plan *reuses* that pattern (see Phase 3) instead of inventing a second
real-time mechanism. `docs/plans/super-admin-panel.md` owns the SSE/EventEmitter job
stream; we deliberately do **not** extend it to public traffic (single-replica caveat).

## Why this shape

- **Ingest is split from transport.** Everything downstream of "a parsed game update"
  is shared between Part A (PGN polling) and Part B (LiveChess WebSocket). Part B is
  purely an additional *source adapter*.
- **PGN polling first.** It is the industry-standard ingestion path (Lichess
  Broadcasts, chess-results): DGT LiveChess, LiveChess Cloud, and Lichess all publish
  continuously-updated PGN. It needs no venue networking and works for manual uploads.
- **No hand-rolled chess logic.** PGN/FEN/SAN/Chess960 handling comes from
  [`chessops`](https://github.com/niklasf/chessops) (Lichess's TS library; supports
  FRC castling, `%clk` comments, multi-game PGN streaming). We do not write a parser.

## Out of scope (explicitly)

- Engine evaluation bars / Stockfish — separate plan if ever.
- Playing moves in the UI — broadcast is read-only.
- Multi-replica fan-out — poller and revision cache are single-replica, same
  documented caveat as `src/lib/jobs/runner.ts`.

---

## Data model (additive migration)

```prisma
enum BroadcastSourceKind { PGN_URL  PGN_UPLOAD  LIVECHESS }   // LIVECHESS = Part B
enum BroadcastSourceStatus { ACTIVE  PAUSED  ERROR }
enum BroadcastGameStatus { LIVE  FINISHED  UNMATCHED }

model BroadcastSource {
  id            String                @id @default(cuid())
  kind          BroadcastSourceKind
  status        BroadcastSourceStatus @default(PAUSED)
  url           String?               // PGN_URL: polled URL · LIVECHESS: ws host
  pollSeconds   Int                   @default(10)   // clamped 5..120 server-side
  // Venue board N ↔ our board mapping: {offset?: int, manual?: {venueBoard: pairingId}}
  boardMapping  Json?
  ingestToken   String?  @unique      // Part B venue-relay auth (hashed at rest)
  lastPolledAt  DateTime?
  lastError     String?
  tournament    Tournament @relation(fields: [tournamentId], references: [id], onDelete: Cascade)
  tournamentId  String
  roundId       String?               // null = source covers whole tournament
  @@index([tournamentId])
}

model BroadcastGame {
  id              String              @id @default(cuid())
  status          BroadcastGameStatus @default(LIVE)
  pgn             String              // full movetext incl. tags, %clk comments
  currentFen      String
  moveCount       Int                 @default(0)
  whiteClockSec   Int?
  blackClockSec   Int?
  resultTag       String?             // "1-0" etc. from PGN; result *suggestion* only
  venueBoard      Int?                // board number as reported by the source
  lastMoveAt      DateTime?
  updatedAt       DateTime            @updatedAt
  source          BroadcastSource @relation(fields: [sourceId], references: [id], onDelete: Cascade)
  sourceId        String
  round           Round   @relation(fields: [roundId], references: [id], onDelete: Cascade)
  roundId         String
  // Exactly one of these is set when matched; both null while UNMATCHED.
  pairing         Pairing?      @relation(fields: [pairingId], references: [id], onDelete: SetNull)
  pairingId       String?       @unique
  boardPairing    BoardPairing? @relation(fields: [boardPairingId], references: [id], onDelete: SetNull)
  boardPairingId  String?       @unique
  @@index([roundId, status])
  @@index([sourceId])
}
```

**Migration impact** (per repo ritual): two new tables + three enums, FK columns on
existing tables are *not* touched (relations are declared from the new side; Prisma
adds back-relation fields only in the client, no SQL on `Pairing`/`BoardPairing`/
`Round`/`Tournament`). Locks: `CREATE TABLE`/`CREATE TYPE` only — no rewrite, no
backfill, effectively instant. Production data: nothing existing changes shape.
Rollback: drop the two tables and three enums; no data outside them.

`Tournament` gains one scalar: `broadcastRevision Int @default(0)` — bumped on every
ingest write; drives client polling 304s (Phase 3). Adding a column with default to
`Tournament` is a metadata-only change in PostgreSQL ≥ 11.

## Seven-types coverage

| Type | Game row links to | Notes |
|---|---|---|
| SWISS, ROUND_ROBIN, WAM | `Pairing` | board number = `Pairing.boardNumber` |
| KNOCKOUT (all 3 KO configs) | `Pairing` | KO rounds are `Pairing` rows too; bracket view links to game viewer |
| SWISS_TEAM, RR_TEAM | `BoardPairing` | venue boards are global 1..N; mapping = match order × boards-per-team + board index, with arbiter override |
| KNOCKOUT_TEAM | `BoardPairing` | single-elim only (existing constraint) |

Chess960: `Round.chess960Sp` / `Pairing.chess960Sp` / `BoardPairing.chess960Sp` give
the expected start position; the parser validates the PGN's `FEN`/`Variant` tag
against it and flags mismatches (`lastError` on the game, shown in arbiter UI).
`chessops` handles FRC castling natively.

---

## Part A — PGN polling broadcast

### Phase A0 — pure ingest library (TDD, no DB)

New `src/lib/broadcast/` (+ `CLAUDE.md` stub pointing here):

- `parse.ts` — `parseMultiGamePgn(text): ParsedGame[]` via chessops. Extracts tags,
  SAN moves, final FEN, `%clk` clocks, result tag, board tag. Tolerates truncated
  final game (mid-write fetch) by dropping only the broken tail game.
- `match.ts` — `matchGames(parsed, pairings, mapping): MatchResult[]`. Strategy:
  venue `Board` tag + mapping offset first; fallback fuzzy name match (normalize
  diacritics/casing, "Lastname, Firstname" ↔ "Firstname Lastname"); ambiguous →
  `UNMATCHED`, never guessed silently.
- `diff.ts` — `gameChanged(prev, next)` so unchanged games cause zero writes.
- `fetch-pgn.ts` — fetch with: 2 MB response cap, 10 s timeout, `If-Modified-Since`,
  http(s) only, and SSRF guard (reject credentials-in-URL and link-local/metadata
  ranges; RFC-1918 stays *allowed* because venue-LAN servers are a primary use case —
  documented trade-off, plus `BROADCAST_URL_ALLOWLIST` env override for hardened
  deployments via `env-validation.ts`).

**Fixtures** (`__tests__/fixtures/`): `real/dgt-livechess/`, `real/livechess-cloud/`,
`real/lichess-broadcast/` — each downloaded from the real producer with `README.md`
(source URL + date) and `expectations.json`; one parametrized smoke test per producer.
`crafted/`: truncated mid-game write, `%clk` variants, Chess960 FRC castling, missing
Board tags, duplicate boards, name-mismatch cases, promotion/underpromotion, 0-move
game, result-tag-only update.

Validation schemas in `src/lib/validations/broadcast.ts` (source config + defaults),
matching the one-file-per-entity convention.

### Phase A1 — ingest pipeline + poller + arbiter config

- `ingest.ts` — transactional upsert: parse → match → diff → write `BroadcastGame`
  rows, bump `broadcastRevision`, set `lastPolledAt`/`lastError`.
- **Poller**: in-process loop started from `src/instrumentation.ts` (same lifecycle
  as `backup-purge-cron.ts`): every 5 s, scan ACTIVE `PGN_URL` sources due per their
  `pollSeconds`, run ingest. One `JobRun` row per *activation* (not per poll) for the
  admin job log; per-poll lines go through the runner's `log()`.
- **API** (skill `add-api-route` conventions, `requireTournamentAccess()` on all):
  - `POST/GET/PATCH/DELETE /api/tournaments/[id]/broadcast/sources`
  - `POST /api/tournaments/[id]/broadcast/upload` — manual PGN file upload
    (re-upload replaces; same ingest path), size-capped
  - `POST /api/tournaments/[id]/broadcast/games/[gameId]/match` — manual mapping
  - rate-limited via existing `rate-limit.ts`
- **Arbiter UI**: "Broadcast" tab in the tournament manage area — source form
  (Zod + RHF), per-game match table with UNMATCHED games surfaced first and a
  pairing picker, pause/resume, last-error display. Toasts via sonner.

### Phase A2 — public viewer + downloads

- `src/components/chess960/` grows a sibling `fen-diagram.tsx`: generalizes
  `board-diagram.tsx` (same vendored `PIECE_MARKUP`, server-renderable) to arbitrary
  FEN. `board-diagram.tsx` becomes a thin wrapper (SP → start FEN).
- `game-viewer.tsx` (client): board + move list + keyboard/button navigation +
  clocks; replay derives positions from PGN via chessops in the client.
- Public tab `src/app/public/tournaments/[slugOrId]/games/`: grid of boards for the
  selected round (LIVE first), click-through to single-game view. Bounded by the
  ≤500-in-tournament design — no pagination, but **no silent truncation** either:
  grid renders all games, grouped per round.
- PGN downloads (public, no auth): `GET /api/public/tournaments/[slugOrId]/games.pgn`
  with `?round=` filter — both team and individual shapes.
- Kiosk: new `view=games` rotating live boards in `kiosk-shell.tsx`, wired through
  `src/lib/kiosk/url-builder.ts` + `parse-config.ts` like existing views.
- Pairing/standings/bracket views get a small "live" badge + link when a matched
  `BroadcastGame` exists (sweep: individual pairings, team pairings, KO bracket,
  public + kiosk variants).

### Phase A3 — live updates + result suggestions

- **Transport: snapshot polling, not SSE.** Public clients poll
  `GET /api/public/tournaments/[slugOrId]/broadcast/snapshot?rev=N` every ~5 s; the
  route compares `rev` against `broadcastRevision` and returns `304` or a kiosk-style
  JSON snapshot (built in `src/lib/broadcast/snapshots.ts`, mirroring
  `src/lib/kiosk/snapshots.ts`). Rationale: matches the kiosk pattern, CDN/proxy
  friendly, no held connections; the jobs SSE stream stays admin-only. SSE can be
  layered later without schema changes.
- Result suggestions: when a game's `resultTag` arrives and the linked pairing is
  `NOT_PLAYED`, create a `ResultSubmission` (status PENDING, clearly attributed to
  the broadcast source) so it flows through the *existing* arbiter confirmation
  queue. Never auto-apply. Off by default; per-source opt-in flag.

### Phase A4 — QA + e2e (gates merge)

- Full UI/UX QA harness per `src/components/CLAUDE.md`: role × page × viewport ×
  locale matrix, axe zero-violation gate, screenshot snapshots, i18n key-parity test,
  heuristic sweep (empty states — "no broadcast configured", "no live games yet" —
  loading/error files, mobile overflow of the board grid, `motion-reduce` for board
  animation). Checklist artifact: `docs/qa/live-game-broadcast.md`.
- e2e: `api` project — source CRUD, upload→snapshot round-trip, PGN download,
  auth/role denials; `ui` project — arbiter config flow, public games tab, kiosk
  rotation, manual match flow.
- i18n: new `broadcast` namespace in `messages/{de,en}.json` first, delta
  translations for the remaining locales per the chess960 precedent.

---

## Part B — DGT LiveChess 2 ingest (separate follow-up phase)

LiveChess 2 exposes a WebSocket JSON API on the venue LAN (used by Lichess's official
DGT integration). **It is community-documented, not formally specified** — so this
part is isolated behind the same `ParsedGame` interface as Part A, and protocol quirks
stay in one adapter.

The real obstacle is network direction: a cloud-hosted OpenPairing2 cannot reach the
venue LAN. Two supported topologies, one code path:

1. **Direct** (server on venue LAN — common for arbiter laptops): the poller connects
   out to `ws://<host>:1982/api/v1.0` for ACTIVE `LIVECHESS` sources, subscribes to
   the board feed, normalizes messages → `ParsedGame` → existing `ingest.ts`.
2. **Venue relay** (cloud deployments): a small standalone script
   `scripts/broadcast-relay.ts` (run at the venue) connects to LiveChess locally and
   `POST`s normalized updates to
   `POST /api/tournaments/[id]/broadcast/ingest` authenticated by the source's
   `ingestToken` (hashed at rest like other tokens, rate-limited, Zod-validated).
   The endpoint feeds the same `ingest.ts`.

Phases:

- **B0** — `src/lib/broadcast/livechess/protocol.ts`: message types + normalizer,
  TDD against `fixtures/real/dgt-livechess-ws/` (recorded JSON sessions from a real
  LiveChess 2.2.x instance — record once at a club evening; README documents
  LiveChess version + date) and `crafted/` anomalies (out-of-order moves, takeback,
  clock-only updates, board reconnect).
- **B1** — direct WS client (`ws` dependency, reconnect with backoff, per-source
  status/lastError) wired into the poller lifecycle; arbiter UI gains the LIVECHESS
  source kind with host:port field + connection test button.
- **B2** — ingest endpoint + venue relay script + docs page for arbiters
  (`docs/qa` checklist row + help-page section).
- **B3** — takeback/correction semantics: LiveChess can rewind moves; ingest must
  accept a *shorter* movetext than stored when the source is LIVECHESS (overwrite,
  bump revision) — explicitly tested.

Part B risks (named, accepted): unversioned third-party protocol may shift with
LiveChess releases → adapter isolation + recorded-fixture smoke tests make breakage
visible; venue relay adds an operational step → documented runbook; WS client adds
the only long-lived outbound connection in the app → poller supervises it like a
polling source (status, lastError, auto-reconnect).

## Dependencies

- `chessops` (new, runtime) — PGN/FEN/SAN/FRC. MIT, zero-dep, maintained by Lichess.
- `ws` (new, runtime, Part B only).

## Phase order & independence

A0 → A1 → A2 → A3 → A4 ship as one arc (each phase is independently mergeable;
A2 is already useful with upload-only ingest from A1). Part B starts only after A4
and touches no Part A files except registering the source kind.
