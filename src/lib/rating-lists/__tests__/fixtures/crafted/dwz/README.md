# Crafted DWZ rating-list zips

Hand-built: **every person, club and association is invented** (member numbers,
FIDE ids and ZPS codes too). They stand in for the real DSB exports under
`../../real/`, which are not part of the public repository, and copy their
layout: file names, header rows, column order, delimiter `,`, windows-1252.

| File | Copies | Layout |
|------|--------|--------|
| `LV-Z-csv_v2.zip` | legacy download (`LV-9-csv_v2.zip`) | 15 columns, LF, numeric ids, FIDE title / country filled |
| `LV-Z-dwzliste.zip` | Wertungsportal export (`LV-0-dwzliste.zip`) | 17 columns (split `Vorname` / `Nachname`), CRLF, `NU…` ids, FIDE title / country empty |

Both hold the same 13 rows: 12 persons in three clubs. Änne Musterfrau has a
passive and an active membership; two players have no DWZ; one has no birth
year; `verbaende.csv` repeats the code `Z01` for a district below itself, as
the real export does. Used by `../../../dwz-crafted-fixtures.test.ts`.
