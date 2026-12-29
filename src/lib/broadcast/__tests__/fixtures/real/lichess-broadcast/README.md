# Lichess broadcast round PGN fixtures

Real round exports from the Lichess Broadcasts API — the reference shape for
PGN-polling ingest (Lichess itself relays DGT LiveChess / LiveChess Cloud
sources, so these files also reflect what venue relays produce upstream).

## Source

- Endpoint: `https://lichess.org/api/broadcast/round/{roundId}.pgn`
- License: Lichess data is freely accessible; no PII beyond public player names.
- Downloaded: 2026-06-12

## Files

| File | Round id | Games | Notes |
|------|----------|-------|-------|
| `uzchess-cup-2026-r6.pgn` | `LaeDNGlV` | 5 | 3rd UzChess Cup 2026 Masters, round 6 (individual round-robin, finished). |
| `ffe-clubs-2026-poule-haute-r1.pgn` | `Da8KEMYk` | 32 | Championnat de France des Clubs 2026, Poule Haute round 1 (team event; `WhiteTeam`/`BlackTeam` tags; embedded human annotation comments alongside `%clk`). |

## Dialect notes

1. **No `Board` tag** — the venue board number is the `Round` tag sub-number
   (`[Round "6.1"]` = round 6, board 1). The parser falls back to this
   convention.
2. **`%clk` comments on every move**, sometimes sharing a comment block with
   free-text annotations ("h3 was best.").
3. **Name formats vary within one file**: "Nepomniachtchi, Ian" but
   "Erigaisi Arjun" (no comma) — covered by the fuzzy name matcher.
4. Finished rounds keep `%clk` history; ongoing rounds end games with `*`.
