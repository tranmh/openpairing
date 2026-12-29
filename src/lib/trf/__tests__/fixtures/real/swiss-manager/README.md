# Swiss-Manager fixtures

**Status: gap.** Swiss-Manager (Heinz Herzog, Austria) is the dominant chess-pairing software in continental Europe. Its TRF16 export is the FIDE-standard format that most chess-results.com tournaments use.

## Why this folder is empty

Swiss-Manager's TRF export feature is desktop-only; chess-results.com gates the per-tournament TRF download behind session cookies and form-POST flows that aren't accessible programmatically. We did not commit a real Swiss-Manager export to avoid scraping concerns.

## Coverage

Swiss-Manager TRFs are byte-for-byte indistinguishable from the FIDE TRF16 standard. The following fixtures cover the same format and should not require any Swiss-Manager-specific code paths:

- `../bbppairings/dutch_2025_C5.input` — small TRF16 with bye codes
- `../bbppairings/issue_7.input` — 60-player × 15-round Swiss
- `../javafo/javafo_sample2.trf` — real Spanish open with full FIDE metadata

## To add a real Swiss-Manager fixture

Contributor-side: open Swiss-Manager → Other → FIDE Data Export TRF16 → paste output here. Or contact a tournament organizer with access to chess-results.com's "TRF download" button.
