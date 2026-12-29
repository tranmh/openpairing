# @echecs/trf parser fixtures

Real TRF files from the `@echecs/trf` parser's own test suite (the same parser this app uses). Cross-validates that what their parser accepts, our import accepts.

## Source

- Repo: https://github.com/echecsjs/trf (formerly mormubis/trf)
- Path: `src/__tests__/fixtures/`
- License: see upstream
- Downloaded: 2026-04-25

## Files

| File | Players | Rounds | Notes |
|------|---------|--------|-------|
| `dutch_2025_C5.trf` | 6 | 3 | Identical to the bbpPairings copy; useful for parser cross-check. |
| `dutch_2025_C9.trf` | 5 | 3 | Identical to the bbpPairings copy. |
| `grandmommyscup.trf` | 249 | 14 | **Real event** ("Grandmommy's Cup") — large team Swiss. Used as a rejection fixture: confirms the importer correctly refuses team tournaments at validation time. TRF26 with 50 teams. |
| `trf26_team.trf` | 2 | 5 | Minimal TRF26 with team data. Smaller, faster team-rejection test. |

## Notes

- Two files are team tournaments (TRF26 with `310`/`260`/etc. team blocks) — these are kept specifically to test the team-rejection path. They must NOT be imported.
- The dutch fixtures are duplicated here vs. `bbppairings/` intentionally — testing both source paths confirms parser stability across upstream versioning.
