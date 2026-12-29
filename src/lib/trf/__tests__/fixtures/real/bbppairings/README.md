# bbpPairings test fixtures

Real TRF inputs from the bbpPairings test suite — same engine we already use to generate Swiss pairings.

## Source

- Repo: https://github.com/BieremaBoyzProgramming/bbpPairings
- Path: `test/tests/`
- License: Apache-2.0 (see upstream LICENSE)
- Downloaded: 2026-04-25

## Files

| File | Players | Rounds | Notes |
|------|---------|--------|-------|
| `dutch_2025_C5.input` | 6 | 3 | Includes a `0000 - Z` zero-point bye (player 4, round 3). Tests main-form withdrawal encoding. |
| `dutch_2025_C9.input` | 5 | 3 | Includes a `0000 - Z` for player 5 round 1 (odd-player-count bye). |
| `issue_7.input` | 60 | 15 | Larger Swiss test — 60 players × 15 rounds = ~450 pairings. Stress test for transactional throughput. |

## Notes

- These files use bare `\r` line endings in the upstream repo. Converted to `\n` on download for parser compatibility.
- `bbpPairings` is the canonical FIDE Dutch pairing engine — its TRF fixtures are the gold standard for Swiss-system test data.
