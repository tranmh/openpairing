# JaVaFo sample fixtures

JaVaFo is the second canonical FIDE Dutch pairing engine (alongside bbpPairings).

## Source

- Sourced via `@echecs/trf` test fixtures: https://github.com/echecsjs/trf/blob/main/src/__tests__/fixtures/javafo_sample2.trf
- Original tournament: **XX Open Internacional de Gros** (Donostia/San Sebastián, Spain, 2010)
- Downloaded: 2026-04-25

## Files

| File | Players | Rounds | Notes |
|------|---------|--------|-------|
| `javafo_sample2.trf` | 52 | 9 | Real 9-round Spanish open. Includes title field (g/m/f for GM/IM/FM), federation, FIDE IDs, birth years. Type explicitly tagged `Individual: Swiss-System`. |

## Notes

- Date format is `dd/mm/yyyy` (European), unlike Lichess's `MMM d, yyyy`. Tests parser robustness to date variants.
- Uses TRF16 (no `###` header marker).
