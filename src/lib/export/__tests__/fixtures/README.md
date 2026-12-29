# DWZ export fixtures

## `dsb-dwz-tournament-2.5.1.xsd`

The official DSB Wertungsportal tournament-file schema.

- **Producer:** Deutscher Schachbund e. V. (Andreas Filmann)
- **Source:** https://www.schachbund.de/files/wertungsportal/XMLSchema/2026/DSB_DWZ_Tounament_2_5.xsd
  (linked from https://www.schachbund.de/wertungsportal.html)
- **Schema version:** 2.5.1 (format/`version` attribute `2.5`), dated 2026-05-30
- **Downloaded:** 2026-06-06

Root element `DSB_DWZ_TournamentReport`. `buildDwzExport` emits documents that
validate against this schema; the export test validates its output against this
file with `xmllint` when that binary is available.
