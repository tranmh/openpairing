# Crafted edge-case fixtures

Hand-written minimal TRFs that target specific anomalies the importer must handle. Real fixtures may contain none of these — these exist to ensure the transform behaves correctly when they do appear.

| File | Edge case | Expected transform behavior |
|------|-----------|-----------------------------|
| `asymmetric.trf` | P1 vs P2 round 1 — P1 reports `w 1` (won), P2 reports `b =` (drew). The two sides disagree. | Emit ONE pairing using the lower-numbered player's claim (WHITE_WIN). Surface `ASYMMETRIC_RESULT` warning with both views. |
| `unknown-opponent.trf` | P1 round 2 references `opponentId=99` which has no player row. | Skip pairing emission for this side. Surface `UNKNOWN_OPPONENT` warning. |
| `duplicate-names.trf` | Two players named "John Smith". | Keep both as distinct players. Surface `DUPLICATE_NAME` warning (informational — they may genuinely be different humans). |
| `partial-round.trf` | Round 2 has results for 4 of 6 players (P5, P6 sat out without an explicit bye row). | Round 1 status = COMPLETED; round 2 status = IN_PROGRESS. |
| `knockout.trf` | `092` declares `Individual: Knock-out`. | Reject up-front with `KNOCKOUT_TOURNAMENT` — TRF format models Swiss/RR only; KO bracket data isn't representable. |

## Conventions

- Field widths follow the FIDE TRF16 spec exactly (3-char code, 4-char pairing number, 33-char name field, etc.). Don't free-form edit — the parser is strict on column positions.
- Use `092 Individual: Swiss-System` so format detection is deterministic.
- Keep fixtures minimal: 2–6 players, 1–2 rounds, no FIDE IDs / federations. Bigger structural variety belongs in `../real/`.

## Not represented here (handled at test-runtime)

- **Oversize file (>1 MB)**: generated in the test by repeating a small fixture. Saves repo bloat.
- **Empty / whitespace-only file**: generated inline in the test as `""` or `"\n\n"`.
- **Bare-dash withdrawal**: covered by real fixture `../real/lichess/aronian-2020.trf`.
- **Alt-form bye (`U` alone)**: also covered by `../real/lichess/aronian-2020.trf` (player 2, round 3).
- **Team data rejection**: covered by real fixtures `../real/echecs-trf/grandmommyscup.trf` and `../real/echecs-trf/trf26_team.trf`.
