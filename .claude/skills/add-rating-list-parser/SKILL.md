---
name: add-rating-list-parser
description: Use when adding a parser for a new rating-list format (DSB DWZ, FIDE Elo, national federation lists, club exports, etc.). Covers parser file, real+crafted fixtures, smoke test, and ingest wiring. TRIGGER on tasks like "import <federation/list>", "add parser for <format>", "support <CSV/XML/JSON> rating list".
---

# Add a rating-list parser

## Steps

1. **Pick the home.**
   - Federation-specific format (DWZ, FIDE, national lists) → `src/lib/parsers/` for raw format parsing, then wire into `src/lib/rating-lists/`, `src/lib/dwz/`, or `src/lib/fide/` depending on which federation it belongs to
   - Reuse the format-detection helper if it exists in `src/lib/parsers/`

2. **Parser function.** Pure function with signature `(input: Buffer | string) => ParsedRatingList`. Where:
   - `ParsedRatingList` has `players: ParsedPlayer[]` and any metadata the list carries (list ID, publish date, federation)
   - Throw `ApiError` (`src/lib/api-error.ts`) with an i18n key on malformed input — don't return partial results silently
   - For ZIP-wrapped lists, route through `zip-bomb-guard.ts` before extracting

3. **Real fixtures.** `__tests__/fixtures/real/<producer>/`:
   - Download an actual sample from the federation/producer
   - Add `expectations.json` listing expected player count, sample player names + ratings, any warnings the parser should emit
   - Add `README.md` with the source URL and download date (so we can re-pull when the format evolves)

4. **Crafted fixtures.** `__tests__/fixtures/crafted/<scenario>.<ext>`:
   - Empty file
   - Malformed header
   - Encoding edge case (UTF-8 BOM, Latin-1, Windows-1252)
   - Truncated mid-record
   - Player row with missing rating / unrated
   - Zip-bomb guard (if applicable)

5. **Tests.** `<area>/__tests__/parser.test.ts`:
   - **Smoke test (parametrized over every `real/<producer>/`):** parse the file and assert against `expectations.json`. A failing smoke means a real-world file in the wild broke us — surface the producer + version in the failure message.
   - Targeted unit tests for each crafted fixture
   - Error-path tests: malformed input throws the expected `ApiError`

6. **Ingest wiring.**
   - API route under `src/app/api/rating-lists/` accepts the file upload
   - Validate file size + MIME via Zod before parsing
   - Persist via Prisma; surface progress via the existing import-job pattern in `src/lib/jobs/`

7. **UI wiring.**
   - Format picker in the rating-list upload component (`src/components/rating-list/`) — add the new option + i18n labels; author in `messages/de.json` + `messages/en.json`, then propagate to all 31 locale bundles (`messages/*.json`) or the i18n parity test fails
   - Empty/error/loading states for the new flow

8. **Pagination caveat.** Rating-list searches are paginated (per root `CLAUDE.md` — external/large pools require pagination). Don't introduce a higher cap as a "fix" for too many results; pagination is the fix.

9. **Verify.**
    ```bash
    npx vitest run src/lib/parsers
    npx vitest run src/lib/rating-lists
    npm run lint
    ```

## See also

- `src/lib/parsers/` — existing parsers to model after
- `src/lib/dwz/`, `src/lib/fide/`, `src/lib/trf/` — federation-specific wiring
- Root `CLAUDE.md` → "Real-world fixtures" section
