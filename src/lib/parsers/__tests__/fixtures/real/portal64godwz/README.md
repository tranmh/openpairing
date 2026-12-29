# portal64godwz legacy import fixtures

`portal64godwz` is the Go/Gin/GORM rewrite of the original PHP tournament
system — openpairing2's direct predecessor. Its `ImportService` supported two
bespoke, arbiter-facing file formats: a small XML tournament dialect
(confusingly labelled "SWI" internally, unrelated to Swiss-Manager's binary
`.SWI` format) and a fixed-width player list ("BSB281").

Neither dialect has an independent producer in the wild outside this legacy
codebase — they were invented for/by `portal64godwz` itself. Per the repo's
fixture ritual (see `CLAUDE.md` → "Real-world fixtures"), when no external
producer exists, **the legacy system's own test corpus is the producer of
record**. These two files are copied verbatim from
`internal/services/import_service_test.go`'s `createTestFiles()` fixture
builder.

## Source

- Repo: `portal64godwz` (private/internal Go repository; cloned read-only for
  this port at `internal/services/import_service.go` /
  `internal/services/import_service_test.go`)
- Extracted: 2026-07-28
- Producer: the legacy repo's own xUnit-style test suite
  (`ImportServiceTestSuite.createTestFiles`, `import_service_test.go` lines
  ~110-131)

## Files

| File | Format | Notes |
|------|--------|-------|
| `tournament.swi` | SWI-XML dialect | `<tournament name="Test Tournament" date="2024-01-15" location="Test City">` with 2 `<player>` and 1 `<pairing>` child elements. Matches `TestPreviewSWI` (`TotalRecords == 4` = tournament + 2 players + 1 pairing) and `TestImportSWI` (tournament name "Test Tournament", venue "Test City", 2 players, 1 pairing with result `1-0`). |
| `players.bsb` | BSB281 fixed-width | 3 lines, each exactly 46 characters (`membership[0:8] + name[8:39] + rating[39:43] + country[43:46]`, no padding beyond the fixed columns). Matches `TestPreviewBSB281` (`TotalRecords == 3`, headers `membership_num,name,rating`) and `TestImportBSB281` (3 players created; "Player One" → firstName "Player", lastName "One", rating 1500). |

## Notes

- The Go source's own `previewBSB281` function is internally inconsistent
  with `importBSB281`: preview gates on `len(line) < 50` and slices
  `[8:40]`/`[40:44]`, while import gates on `< 46` and slices
  `[8:39]`/`[39:43]`. Real 46-character BSB281 lines (like `players.bsb`)
  therefore never populate `previewBSB281`'s `SampleData` even though they
  import cleanly — reproduced faithfully in the TypeScript port
  (`src/lib/parsers/bsb281.ts`) rather than silently "fixed".
