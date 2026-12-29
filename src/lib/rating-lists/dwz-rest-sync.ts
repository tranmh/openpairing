import { DwzRestClient } from "./dwz-rest-client";
import { readDwzRestConfig } from "./dwz-rest-config";
import { importDwzZipBuffer, type DwzSyncResult } from "./dwz-zip-import";

export type { DwzSyncResult } from "./dwz-zip-import";

/**
 * DWZ rating-list import via the DSB Wertungsportal REST interface.
 *
 * Contract confirmed against the portal's API documentation
 * (https://schachde-apps.liga.nu/dsbwertungsportal/apidocs/resource_DWZListeREST.html
 *  — the Test/Demo host is schachde-appsdemo.liga.nu):
 *
 *   GET /dwz/dwzliste/download/{fileName}  →  application/zip
 *
 * The archive is the *official DSB format* — identical to the legacy
 * CSV-ZIP download this REST source replaces:
 *   - spieler.csv   ID, ZPS, Mitgliedsnummer, Status, "Name,Vorname",
 *                   Geschlecht, Spielberechtigung, Geburtsjahr,
 *                   WocheLetztesRatingturnier, DWZ, Index, FIDE-Elozahl,
 *                   FIDE-Titel, FIDE-ID, FIDE-Land
 *   - vereine.csv   ZPS-Nummer, Landesverband, UebergeordneterVerband,
 *                   Vereinsname
 *   - verbaende.csv + README.txt
 *
 * Column order, the default windows-1252 charset, and the default ","
 * delimiter all match what `parseDwzZipStream` already handles for the legacy
 * download (column 8 is the validity key, renamed Letzte-Auswertung →
 * WocheLetztesRatingturnier, same YYYYWW semantics). So the import is simply:
 * anonymous download (the DWZ-Liste API is public since the DSB's 2026-06
 * announcement — no OAuth2) → the shared `importDwzZipBuffer` pipeline,
 * which also restores the validity-period skip/resume/force behavior the
 * provisional JSON walk had to disable.
 *
 * The server generates the archive at most once every 15 minutes per
 * fileName/charset/delimiter combination — harmless for the daily sync.
 */

/**
 * Build the download path for the portal's ZIP export.
 *
 * charset and delimiter are pinned explicitly to the values the parser
 * assumes (they equal today's server defaults — pinning guards against the
 * portal ever changing them).
 */
export function buildDwzDownloadPath(fileName: string): string {
  const params = new URLSearchParams({
    charset: "windows-1252",
    delimiter: ",",
  });
  return `/dwz/dwzliste/download/${encodeURIComponent(fileName)}?${params}`;
}

export interface DwzRestSyncDeps {
  /** Injectable transport — for tests. */
  client?: Pick<DwzRestClient, "downloadZip">;
}

/**
 * Import the DWZ rating list from the Wertungsportal REST interface.
 *
 * Does NOT acquire the rating-list sync lock — `syncDwzRatingList` holds it
 * around whichever source it dispatches to.
 */
export async function syncDwzViaRest(
  log: (line: string) => void = (line) => console.log(line),
  force: boolean = false,
  deps: DwzRestSyncDeps = {},
): Promise<DwzSyncResult> {
  const config = readDwzRestConfig();
  const client = deps.client ?? new DwzRestClient(config);
  const path = buildDwzDownloadPath(config.downloadFileName);
  const source = `${config.apiBaseUrl}${path}`;

  log(`[DWZ REST] Downloading ${source} ...`);
  const buffer = await client.downloadZip(path);
  log(`[DWZ REST] Downloaded ${(buffer.length / 1024 / 1024).toFixed(1)} MB.`);

  return importDwzZipBuffer(buffer, { source, log, force });
}
