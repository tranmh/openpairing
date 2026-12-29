# DWZ import via the DSB Wertungsportal REST interface

> **Status: IMPLEMENTED & LIVE-VERIFIED.** The DWZ-Liste API went **public**
> with the DSB's 2026-06 announcement — no OAuth2, anonymous reads. The former
> token-grant blocker is gone with the auth layer itself. The ZIP export
> contract was verified against the real demo server on 2026-06-11 (OAuth-era
> filename) and re-verified on 2026-06-12 (new `LV-0-dwzliste.zip` name,
> anonymous download); the live archive is committed as the
> `real/wertungsportal/` fixture (8-test smoke suite). The transport is
> covered by an integration test that rejects any Authorization header.
> **2026-06-28:** the DSB released the **Live** Wertungsportal; the production
> target is now `DWZ_API_BASE_URL=https://schachde-apps.liga.nu/dsbwertungsportal/rs`
> with `DWZ_SYNC_SOURCE=rest` (the `demo` host segment drops out for Live).
> The Live list also now carries DSB members **without** a DWZ (imported with
> `rating = 0`).
> **2026-07-27:** the legacy CSV export (`dwz.svw.info`) was shut down with the
> portal go-live (observed 404 on prod). The CSV path, the `DWZ_SYNC_SOURCE`
> env switch, and the Admin → Jobs source toggle (AppSetting override, API
> route, UI) were **removed** — the Wertungsportal REST interface is the only
> DWZ source. `DWZ_API_BASE_URL` now defaults to the Live portal, so the sync
> is zero-config; the env vars remain only for pointing at the demo host or a
> Landesverband-filtered export.

## Context

The DSB replaced DeWIS with the **Wertungsportal**. This is **Stream B** of the
two interface changes (Stream A = tournament export, shipped separately). It
moves the DWZ rating-list import from the legacy CSV-ZIP download
(`https://dwz.svw.info/.../LV-0-csv_v2.zip`) to the portal's
**REST-Schnittstelle**.

We keep the **bulk-import** model (chosen by the maintainer): mirror the full
DSB player list into a fresh `RatingList` row, then swap it in by deleting the
previous DWZ lists.

References:
- https://www.schachbund.de/wertungsportal.html
- https://www.schachbund.de/rest-schnittstelle-des-wertungsportals.html
- **API documentation (public, demo env):**
  https://schachde-appsdemo.liga.nu/dsbwertungsportal/apidocs/resource_DWZListeREST.html

## Contract history

1. **Provisional (PR4, 2026-06-06)** — speculative JSON club-walk over
   `/persons`, OAuth2 assumed. Replaced.
2. **Registration mail (2026-06-11)** — OAuth2 client-credentials
   (`dwz_liste` scope) + ZIP download `LV-{lv}-csv_v2.zip`. Implemented; the
   token grant was never delivered (demo e-mail disabled), so the auth seam
   stayed verified only against a stand-in.
3. **Public-API announcement (2026-06-12, current)** — the DWZ-Liste API
   (persons / clubs / federations / download) is reachable **without
   authentication**; canonical ZIP name is **`LV-{lv}-dwzliste.zip`**. The
   OAuth2 layer was removed from our client; the old `csv_v2` filename still
   answers in the demo env but is no longer the documented contract.

## Confirmed contract (DSB announcement mail + portal API docs, 2026-06)

### Endpoints (demo environment)

- REST base URL: `https://schachde-appsdemo.liga.nu/dsbwertungsportal/rs/`
- **No authentication** — every DWZ-Liste endpoint is public (verifiable in a
  plain browser). The Live (production) base URL was released 2026-06 and is
  the same path on the non-demo host:
  `https://schachde-apps.liga.nu/dsbwertungsportal/rs/`.

| Endpoint | Purpose |
|---|---|
| `GET /dwz/dwzliste/download/{fileName}` | **ZIP export in the official DSB format** — what the import uses (e.g. `LV-0-dwzliste.zip`, `LV-6-dwzliste.zip` for NRW) |
| `GET /dwz/dwzliste/persons` | paginated `DSBPersonDTO` query (limit/offset, filters like `lastname`/`firstname`) |
| `GET /dwz/dwzliste/persons/{nuLigaId}` | single person (e.g. `NU4211295`) |
| `GET /dwz/dwzliste/clubs` | paginated club list |
| `GET /dwz/dwzliste/federations` | paginated federation list |

**Why the ZIP export and not `/persons`:** the JSON `DSBPersonDTO` carries
`firstname/lastname, birthyear, gender (MALE/FEMALE), fideId, rating, index,
memberships[{vkz, memberNo, clubName, licenceState, …}],
weekOfLastTournamentEvaluation` — but **no FIDE title, no FIDE federation/
country, no FIDE Elo**. The ZIP export carries the full legacy column set, is a
single request instead of ~100 paginated ones, and is column-for-column
identical to the legacy `LV-0-csv_v2.zip`, so the existing streaming parser
(`parseDwzZipStream`) consumes it unchanged:

- `spieler.csv` — `ID, ZPS, Mitgliedsnummer, Status, "Name,Vorname",
  Geschlecht, Spielberechtigung, Geburtsjahr, Letzte Auswertung, DWZ,
  Index, FIDE-Elozahl, FIDE-Titel, FIDE-ID, FIDE-Land` (column 8 keeps the
  `YYYYWW` semantics → validity key preserved)
- `vereine.csv` — `ZPS-Nummer, Landesverband, UebergeordneterVerband,
  Vereinsname`
- `verbaende.csv`, `README.txt`
- defaults: charset `windows-1252`, delimiter `,` (we pin both via query
  params — still accepted under the new filename); RFC-4180 quoting; archive
  regenerated server-side at most every 15 min per
  fileName/charset/delimiter combination
- `{fileName}`: ≥4 chars; the character at index 3 is the Landesverband filter
  (`0-9`, `A-H`, `L`, `M`; `0` = full list)

This also settles the old open questions: the rating list keys clubs by
**ZPS/VKZ** (not the Mitglieder-API `club-nr`), and the validity key is the max
`Letzte Auswertung`.

## Implementation

- **`dwz-rest-client.ts`** — `DwzRestClient`: anonymous `fetch` wrapper
  contributing base-URL resolution, per-request timeouts (300s for the
  tens-of-MB binary `downloadZip` — generous for the larger Live full-list —
  30s for JSON), and uniform error handling. The OAuth2
  client-credentials flow (token cache, refresh grants, 401 re-auth retry)
  was removed when the API went public. Fully unit-tested with an injected
  `fetch`, including that **no Authorization header is sent**.
- **`dwz-rest-config.ts`** — reads `DWZ_API_*` env vars. Required:
  `DWZ_API_BASE_URL` only. Optional: `DWZ_API_DOWNLOAD_FILENAME`
  (`LV-0-dwzliste.zip`, validated against the Landesverband rule). The
  retired OAuth2 vars (`TOKEN_URL`, `CLIENT_ID`, `CLIENT_SECRET`, `SCOPE`)
  are no longer read but still count as "operator intended REST", so a
  stale pre-public-API environment fails loudly instead of silently falling
  back to CSV. `getDwzSyncSource()` auto-selects `rest` when configured.
- **`dwz-zip-import.ts`** — `importDwzZipBuffer()`: the shared pipeline both
  sources feed (extracted from the old `runCsvSync`): validity sniff →
  skip / resume(playerCount=0 sentinel) / force → streamed batch COPY inserts
  → empty-import guard → count update → old-list swap. When a buffer has no
  validity key, a freshly-created row is removed on failure instead of
  leaking orphans.
- **`dwz-rest-sync.ts`** — `syncDwzViaRest()`: anonymous
  `GET /dwz/dwzliste/download/{fileName}?charset=windows-1252&delimiter=,` →
  `importDwzZipBuffer`. Because the validity key survives in the export, the
  REST path has the same weekly skip/dedup behavior as the CSV path.
- **`dwz-sync.ts`** — `syncDwzRatingList()` dispatches to REST or CSV under
  `withRatingListSyncLock`. **Default is unchanged (CSV)** until an operator
  sets `DWZ_API_BASE_URL` / `DWZ_SYNC_SOURCE=rest`.
- **Tests** — unit suites for client/config/sync (incl. a crafted
  portal-format ZIP via `__tests__/helpers/wertungsportal-zip.ts`, windows-1252
  encoded) plus `dwz-rest-sync.integration.test.ts`: real `DwzRestClient`
  against an in-process portal stand-in that **rejects any Authorization
  header** (pins the anonymous contract), parsed and COPY-inserted into real
  Postgres, read back. DB-gated (`RUN_INTEGRATION`), isolated to its own list.
- `.env.example` documents `DWZ_SYNC_SOURCE` + the two remaining `DWZ_API_*`
  vars incl. the demo base URL.

## Live verification

### 2026-06-12 (public API, demo environment)

- `GET /dwz/dwzliste/download/LV-0-dwzliste.zip` served the real 1.8 MB
  archive **anonymously** (no headers at all needed; we still send
  `Accept: application/zip`). Same inner structure (`spieler.csv`,
  `vereine.csv`, `verbaende.csv`, `README.txt`), same 15 columns, same
  windows-1252/comma defaults, demo set: 69,527 players / 72,876 membership
  rows / 4,490 clubs, validity key `202623`.
- The `charset`/`delimiter` query params are still accepted under the new
  filename (HTTP 200), and the old `LV-0-csv_v2.zip` name still answers —
  but the announced `LV-{lv}-dwzliste.zip` is now the canonical name and our
  default.
- The fresh archive is committed as
  `__tests__/fixtures/real/wertungsportal/LV-0-dwzliste.zip` with updated
  `expectations.json` + `README.md` (the demo dataset had been regenerated
  since 2026-06-11: only the top entry's rating/index changed).

### 2026-06-11 (OAuth era, superseded)

- Data contract fully verified against the then-current `LV-0-csv_v2.zip`
  (parsed cleanly with the unchanged production parser); `/clubs` +
  `/persons` DTOs confirmed against the apidocs.
- The OAuth2 token grant was never exercised live (403 `access_denied`,
  secret undelivered) — moot since the API is now public and the auth layer
  is removed.
- Real-world findings that still hold: column 8 is titled `Letzte Auswertung`
  (cosmetic — parsing is index-based); the `ID` column carries nuLiga IDs
  (`NU…`); `Spielberechtigung`, `FIDE-Elozahl`, `FIDE-Titel`, `FIDE-Land`
  are empty in the demo export ("(leer)" per its README) while `FIDE-ID` is
  populated.

## Remaining

1. **Done (2026-06-28):** the DSB released the Live Wertungsportal. The
   production target is
   `DWZ_API_BASE_URL=https://schachde-apps.liga.nu/dsbwertungsportal/rs` with
   `DWZ_SYNC_SOURCE=rest` (repo refs + `.env.example` updated; operator sets
   the env var on the deployment server and flips Admin → Jobs to REST).
   Repo-committed fixtures stay on the demo dataset — Live data are real
   member records, not for committing.
2. Verify row counts/fields against the current CSV import (the Live list now
   also includes members **without** a DWZ, imported with `rating = 0`), then
   retire `DWZ_CSV_URL` once parity is confirmed.
