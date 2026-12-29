# LiveChess Cloud PGN fixtures — GAP

No fixture yet (this folder is intentionally README-only; the smoke test
skips producers without `expectations.json`).

LiveChess Cloud (`view.livechesscloud.com`) serves rounds as JSON, not PGN —
there is no direct public PGN endpoint to download from. Its content reaches
PGN form via relays (e.g. Lichess broadcasts, which we cover in
`../lichess-broadcast/`). If an arbiter-side PGN export from a real LCC event
becomes available, add it here with `expectations.json` + source URL + date.
