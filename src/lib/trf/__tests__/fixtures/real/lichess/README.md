# Lichess Swiss tournament fixtures

Real TRF exports from Lichess Swiss tournaments — these exhibit several of the dialect quirks documented at https://lichess.org/forum (kleineme's reports against SwissChess).

## Source

- Endpoint: `https://lichess.org/swiss/{id}.trf`
- License: Lichess data is freely accessible; no PII included beyond public usernames.
- Downloaded: 2026-04-25

## Files

| File | Players | Rounds | Notes |
|------|---------|--------|-------|
| `aronian-2020.trf` | 4 | 3 | Tiny tournament from 2020. **Demonstrates the bare-dash withdrawal quirk** (rows like `         -` in the result-line slot for round 2 and round 3, where players didn't show). Also has `U` alt-form full-point bye (player 2, round 3). Lowercased usernames. Date format `MMM d, yyyy`. |
| `hyperbullet-16p-9r.trf` | 16 | 9 | Recent finished tournament — denser pairings. |
| `hyperbullet-22p-11r.trf` | 22 | 11 | Slightly larger; covers 11-round depth. |

## Known Lichess TRF dialect quirks

These quirks are why the importer needs dialect tolerance (the parser handles them; our transform/result-mapping layer normalizes them):

1. **Bare `-` for withdrawal/no-show**: appears as a result code with no opponent. Mapped to `ZERO_POINT_BYE` with a `BARE_DASH_AS_WITHDRAWAL` warning.
2. **Alt-form bye (`U`, `H` alone, no `0000`)**: mapped to `BYE` / `HALF_POINT_BYE`.
3. **Lowercased player names**: preserved verbatim — no canonicalization.
4. **Non-standard date format** (`MMM d, yyyy`): @echecs/trf parses these; we surface as-is.
5. **Missing federations/FIDE IDs**: emitted as 0/empty, surfaces `MISSING_RATING` etc.
