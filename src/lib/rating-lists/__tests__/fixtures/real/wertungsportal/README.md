# Real DSB Wertungsportal ZIP export fixture

Per `CLAUDE.md`, real-world fixtures come straight from the upstream producer
so that a wild-data breakage fails our smoke test instead of silently
regressing.

## LV-0-dwzliste.zip

The zip is not part of the public repository; tests reading it skip when it is
absent (the format stays covered by `../../crafted/`).

- **Source**: `https://schachde-appsdemo.liga.nu/dsbwertungsportal/rs/dwz/dwzliste/download/LV-0-dwzliste.zip`
  (the DSB Wertungsportal **demo** environment's REST ZIP export,
  `GET /dwz/dwzliste/download/{fileName}` — the successor of the legacy
  `dwz.svw.info` CSV-ZIP download)
- **Downloaded**: 2026-06-21 (charset `windows-1252`, delimiter `,`)
- **How**: plain anonymous GET — the DWZ-Liste API is **public** since the
  DSB's 2026-06 announcement (no OAuth2). `LV-{lv}-dwzliste.zip` is the
  filename pattern from that announcement; the older `LV-{lv}-csv_v2.zip`
  name still answers in the demo env but is no longer the documented
  contract. No truncation — committed exactly as served (~2.8 MB, demo
  dataset: 93,292 players in 2,429 clubs, `DWZ-Datenbank vom 21.06.2026`).
- The live (production) URLs will be published with the real migration
  (announced for ~2026-07-20); until then the demo env is the only source.
- **Publication caveat**: the archive README states these demo Spieldaten may
  only be published "nach vorheriger Absprache mit dem zuständigen
  DWZ-Referenten". They are committed solely as a test fixture for the
  format-conformance smoke test, consistent with prior practice for this file.

## NEW (2026-06): split Vorname/Nachname columns

`spieler.csv` now appends **two authoritative name columns on the right** —
**col 15 `Vorname`** (forename), **col 16 `Nachname`** (surname) — so the file
is **17 columns** instead of 15 (documented in the archive's `README.txt`). The
parser (`dwz-parser.ts` `resolveSplitNameColumns`) detects them **by header
label** and rebuilds `name` as `"Nachname,Vorname"` from them, making the
surname/forename boundary authoritative for the DWZ XML export instead of
guessing it from the combined col 4 `"Name,Vorname"`. For this clean dataset
the result is identical to the old comma-split (0 divergences across all
93,292 players); the columns matter for edge cases (ambiguous/multi-comma
combined fields). Legacy 15-column files have no such headers and fall back to
the combined column.

## Notable real-world properties (also asserted in `expectations.json`)

- Header labels differ slightly from both the legacy export and the portal's
  API docs (column 8 is titled `Letzte Auswertung`), but the **column order
  and semantics are identical** — parsing is index-based, so this is cosmetic.
- One row **per club membership**: 96,697 rows for 93,292 distinct persons
  (status `A`/`P`: 89,267 active + 7,430 passive). `nationalId`
  (ZPS-Mitgliedsnummer) stays unique per row.
- The `ID` column carries nuLiga IDs (`NU…`), not numeric IDs.
- `Spielberechtigung`, `FIDE-Elozahl`, `FIDE-Titel`, and `FIDE-Land` are
  documented "(leer)" in the archive's README and are empty in the demo
  export. `FIDE-ID` IS populated (39,811 rows). If production fills the FIDE
  columns again, nothing here breaks — the parser maps them when present.
- Demo data is synthetic-ish (inflated ratings) — do not treat values as real
  DWZ ratings. The dataset is regenerated over time: this 2026-06-21 download
  is a fully regenerated set vs the prior 2026-06-12 one (different top entry,
  counts, validity key) — expectations are recomputed accordingly. The top-DWZ
  entry (row 0) is Carlsen's **passive** 10614 membership; his **active** 40039
  row makes him the multi-club person the smoke test anchors on.
