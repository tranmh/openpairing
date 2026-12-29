# src/lib/broadcast — live game ingest

Plan + phase breakdown: `docs/plans/live-game-broadcast.md`. QA checklist:
`docs/qa/live-game-broadcast.md`.

## Shape

Ingest is split from transport: every source (PGN URL polling, manual PGN
upload, later DGT LiveChess WebSocket) normalizes to `ParsedGame`
(`types.ts`), then shares match → diff → ingest.

- `parse.ts` — multi-game PGN → `ParsedGame[]` via **chessops** (never
  hand-roll PGN/FEN/SAN/Chess960 logic). Drops a truncated tail game; an
  illegal move truncates that game's move list and sets `error`. Venue board
  from `Board` tag or the Lichess `Round "R.B"` convention.
- `match.ts` — games ↔ pairings: manual mapping > venue Board tag + offset >
  fuzzy names. Ambiguity ⇒ `UNMATCHED`, never silently guessed.
- `candidates.ts` — Pairing/BoardPairing rows → matcher candidates (team
  venue boards = running counter over match order).
- `diff.ts` — `gameChanged()` so unchanged games cause zero writes.
- `fetch-pgn.ts` — guarded fetch (2 MB cap, 10 s timeout, If-Modified-Since,
  SSRF guard; RFC-1918 deliberately allowed — venue LANs; see file header).
- `ingest.ts` — transactional parse → match → diff → write; pure
  `planGameWrites()` keeps arbiter-set links sticky; bumps
  `Tournament.broadcastRevision` only on change; opt-in result suggestions
  via the ResultSubmission queue (pairing-linked games only — team boards
  have no submission queue).
- `poller.ts` — 5 s in-process tick over ACTIVE PGN_URL sources (started in
  `src/instrumentation.ts`); one JobRun per source activation. Single
  replica only.
- `replay.ts` — client-safe per-ply replay for the game viewer.
- `snapshots.ts` — public/kiosk JSON snapshot (kiosk pattern, revision 304s).
- `pgn-tags.ts`, `clock.ts` — tag extraction from stored PGNs, clock format.

## Rules

- Validation schemas live in `src/lib/validations/broadcast.ts`.
- Result tags are *suggestions* routed through the existing ResultSubmission
  queue — never auto-applied to pairings.
- Fixtures: `__tests__/fixtures/real/<producer>/` (README + expectations.json
  per producer) and `crafted/` for anomalies, per repo convention.
