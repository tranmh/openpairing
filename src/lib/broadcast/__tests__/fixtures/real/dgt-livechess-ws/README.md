# DGT LiveChess 2 WebSocket session fixtures — GAP

No fixture yet (this folder is intentionally README-only).

DGT LiveChess 2 serves its WebSocket JSON API on the venue LAN
(`ws://<host>:1982/api/v1.0`) and cannot be reached from a development
machine. To add a real fixture, record a session at a club evening:

1. Connect to the LiveChess board feed and capture the raw `response: "feed"`
   JSON frames for a few boards over a game (one frame per move/clock update).
2. Save them as `session-<event>-<date>.jsonl` (one JSON message per line)
   and note the **LiveChess version** (e.g. 2.2.x) + capture date here.
3. Add an `expectations.json` (games, legal-move counts, clocks present,
   final result) and a parametrized smoke test mirroring
   `../lichess-broadcast/` so the normalizer is validated against real frames.

Until then, the protocol normalizer is covered by hand-built fixtures in
`src/lib/broadcast/livechess/__tests__/fixtures/crafted/` (clocks as
string + ms, takeback, Chess960 FRC, illegal move, clock-only update,
0-move, reconnect/duplicate). The protocol is community-documented and
unversioned — the crafted set encodes the field shapes we rely on; a real
recording is what proves the assumptions against a live LiveChess build.
