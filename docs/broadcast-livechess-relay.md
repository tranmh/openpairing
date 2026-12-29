# DGT LiveChess broadcast — arbiter runbook

How to get live games from a DGT LiveChess 2 server into OpenPairing2.
Plan: `docs/plans/live-game-broadcast.md` (Part B). QA:
`docs/qa/live-game-broadcast.md`.

There are two topologies. Pick by where OpenPairing2 runs.

## A. PGN URL (simplest — try this first)

If your LiveChess / LiveChess Cloud / Lichess broadcast publishes a
continuously-updated PGN URL, you don't need LiveChess at all:

1. Tournament → **Broadcast** tab → **Source type: PGN URL**.
2. Paste the PGN URL, set the poll interval (5–120 s), pick a round (or
   leave "whole tournament" to let the PGN's `Round` tags decide).
3. **Resume** the source. The server polls it and matches games to pairings.

## B. DGT LiveChess 2 (WebSocket)

LiveChess 2 serves a WebSocket API on the venue LAN
(`ws://<host>:1982/api/v1.0`). How you reach it depends on the deployment.

### B1. Direct — OpenPairing2 is on the venue LAN

(e.g. running on the arbiter laptop)

1. Broadcast tab → **Source type: DGT LiveChess**.
2. Enter the LiveChess address (`192.168.1.50:1982`, or `host:port`).
3. **Test connection** to confirm the server is reachable.
4. **Resume** the source. OpenPairing2 connects out to LiveChess, subscribes
   to the board feeds, and ingests them. The source auto-reconnects if the
   venue Wi-Fi blips; `lastError` shows the most recent problem.

### B2. Venue relay — OpenPairing2 is cloud-hosted

A cloud server cannot reach the venue LAN, so run a small relay at the venue
that connects to LiveChess locally and forwards normalized updates to the
cloud over HTTPS.

1. Broadcast tab → create a **DGT LiveChess** source. On creation, an
   **ingest token** is shown **once** — copy it now (it is stored only as a
   hash and cannot be retrieved later; regenerate by recreating the source).
2. On a venue machine (Node ≥ 22) with the repo checked out:

   ```bash
   npx tsx scripts/broadcast-relay.ts \
     --livechess 192.168.1.50:1982 \
     --ingest https://<your-openpairing2>/api/tournaments/<tournamentId>/broadcast/ingest \
     --token <the-ingest-token>
   ```

   Or set `RELAY_LIVECHESS`, `RELAY_INGEST_URL`, `RELAY_INGEST_TOKEN`.
3. Keep the source **Active** (Resumed). A **Paused** source rejects relay
   traffic (HTTP 409), honouring the arbiter's pause. The relay auto-
   reconnects to LiveChess and retries failed POSTs on the next update.

The ingest endpoint is rate-limited (~120 req/min per token) and accepts a
`{ "pgn": "..." }` body with `Authorization: Bearer <token>`.

## Matching, results, and downloads (all topologies)

- Games match to pairings by **venue board number + offset** first, then by
  **player names**. Unmatched games surface first in the Broadcast tab's
  table with a manual pairing picker.
- For team events, venue boards are global 1..N across matches in published
  order; set a **board-number offset** if the venue numbers differ.
- **Result suggestions** are off by default. When enabled per source, a
  finished game creates a *pending* result submission for arbiter
  confirmation — results are never applied automatically.
- Spectators see the boards on the public **Games** tab and can download
  PGN (all rounds or `?round=`). Kiosk has a rotating `view=games`.

## Notes / limits

- The LiveChess WebSocket protocol is community-documented and unversioned;
  the adapter is isolated and may need tuning against a specific LiveChess
  build. Record a session (see
  `src/lib/broadcast/__tests__/fixtures/real/dgt-livechess-ws/README.md`) to
  harden it.
- The poller and the relay connection are **single-replica** (same caveat as
  `src/lib/jobs/runner.ts`).
- LiveChess takebacks (a shorter move list than stored) are accepted and
  overwrite the game.
