/**
 * Environment configuration for the DSB Wertungsportal REST import — the ONLY
 * DWZ source since the legacy CSV export (dwz.svw.info) was shut down with the
 * Wertungsportal go-live (2026-07).
 *
 * Since the DSB's 2026-06 announcement the DWZ-Liste API is PUBLIC — no
 * OAuth2, no credentials. Everything therefore has a working default; the env
 * vars only exist to point a deployment at the demo host or a filtered list:
 *
 *   Live (default): DWZ_API_BASE_URL = https://schachde-apps.liga.nu/dsbwertungsportal/rs
 *   Test:           DWZ_API_BASE_URL = https://schachde-appsdemo.liga.nu/dsbwertungsportal/rs
 */

export interface DwzRestConfig {
  apiBaseUrl: string;
  /** ZIP export file name passed to GET /dwz/dwzliste/download/{fileName}. */
  downloadFileName: string;
}

type Env = NodeJS.ProcessEnv | Record<string, string | undefined>;

/** The Live Wertungsportal host (released 2026-06, production target). */
export const DWZ_API_DEFAULT_BASE_URL =
  "https://schachde-apps.liga.nu/dsbwertungsportal/rs";

/**
 * Default export file name, per the DSB's 2026-06 announcement
 * (`LV-{lv}-dwzliste.zip`). The portal only interprets the character at index
 * 3 — the Landesverband filter, `0` = full federation-wide list.
 */
export const DWZ_API_DEFAULT_DOWNLOAD_FILENAME = "LV-0-dwzliste.zip";

/** Allowed Landesverband identifiers at fileName index 3 (0 = no filter). */
const FEDERATION_CHAR = /[0-9A-HLM]/i;

function val(env: Env, name: string): string {
  return (env[name] ?? "").trim();
}

/**
 * Read the REST config from the environment. Both vars are optional and
 * default to the live portal's full-list export; an invalid
 * DWZ_API_DOWNLOAD_FILENAME throws up front so a typo fails the sync with a
 * clear message instead of an opaque portal 404.
 */
export function readDwzRestConfig(env: Env = process.env): DwzRestConfig {
  const apiBaseUrl = val(env, "DWZ_API_BASE_URL") || DWZ_API_DEFAULT_BASE_URL;
  const downloadFileName =
    val(env, "DWZ_API_DOWNLOAD_FILENAME") || DWZ_API_DEFAULT_DOWNLOAD_FILENAME;
  // The portal requires ≥4 chars and reads the Landesverband filter from
  // index 3 (0–9, A–H, L, M; 0 = unfiltered).
  if (downloadFileName.length < 4 || !FEDERATION_CHAR.test(downloadFileName[3])) {
    throw new Error(
      `[DWZ REST] Invalid DWZ_API_DOWNLOAD_FILENAME "${downloadFileName}": ` +
        `must be at least 4 characters with a Landesverband identifier ` +
        `(0-9, A-H, L, M) at position 4, e.g. "${DWZ_API_DEFAULT_DOWNLOAD_FILENAME}".`,
    );
  }

  return { apiBaseUrl, downloadFileName };
}
