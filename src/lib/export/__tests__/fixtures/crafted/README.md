# Crafted single-stage byte-identity pins

Generated output of the three exporters for ONE hand-built classic (single-stage)
tournament, captured **before** the stage-aware export work of Phase 11
(docs/plans/multi-stage-pipeline.md §Exports) at commit `83c2a0e`, and asserted
verbatim afterwards.

The stage pipeline must not move a single byte of what an arbiter uploads to FIDE
or the DSB Wertungsportal, and Phase 11 touched shared code paths inside all three
exporters (the Excel standings/results table writers were extracted so the
per-stage sheets reuse them). These files are the proof; regenerate them ONLY when
a change to a classic tournament's output is intended and reviewed.

| File | Exporter | Asserted by |
|------|----------|-------------|
| `single-stage-pin.trf` | `buildTrfExport` (TRF16) | `../../trf-stage-export.test.ts` |
| `single-stage-pin.dwz.xml` | `buildDwzExport` (DSB DWZ 2.5) | `../../dwz-stage-continuity.test.ts` |
| `single-stage-pin.excel.json` | `buildStandingsWorkbook` + `buildCrosstableWorkbook` | `../../excel-stage-sheets.test.ts` |

Input data lives in `../single-stage-pins.ts` (4 players, 3 rounds, one forfeit,
one half-point bye, one withdrawn player, umlauts in names/location so the ASCII
folding and UTF-8 paths are exercised).

The Excel pin is a **structural dump** (sheet names, row count, resolved column
widths, every non-empty cell) rather than the `.xlsx` bytes: the zip archive
embeds a creation timestamp, so a byte compare of the archive would fail on every
run while saying nothing about content.

Intended pin updates so far: the TRF `005` producer line gained the
` / FIDE-Mode: NO` stamp (docs/plans/fide-endorsement.md, Workstream A —
mirrors SwissChess; every pre-existing tournament is `fideMode = NONE`).

## Regenerating

There is deliberately no generator script committed — the pins are meant to be
stable. To regenerate after an intended change, build the three outputs from
`../single-stage-pins.ts` in a throwaway test and write them to this directory
(`buildTrfExport`, `buildDwzExport` with `PIN_DWZ_OPTIONS`, and
`dumpWorkbook(wb)` for the Excel dump, `JSON.stringify(..., 2)` plus a trailing
newline).
