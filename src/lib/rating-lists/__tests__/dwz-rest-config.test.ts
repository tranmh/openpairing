import { describe, it, expect } from "vitest";
import {
  readDwzRestConfig,
  DWZ_API_DEFAULT_BASE_URL,
  DWZ_API_DEFAULT_DOWNLOAD_FILENAME,
} from "../dwz-rest-config";

// The Wertungsportal is the ONLY DWZ source (the legacy CSV export died with
// the portal go-live, 2026-07), so the config must always resolve: everything
// defaults to the live portal's full-list export and env vars only override.

describe("readDwzRestConfig", () => {
  it("defaults to the live portal + full-list export with no env at all", () => {
    expect(readDwzRestConfig({})).toEqual({
      apiBaseUrl: DWZ_API_DEFAULT_BASE_URL,
      downloadFileName: DWZ_API_DEFAULT_DOWNLOAD_FILENAME,
    });
    expect(DWZ_API_DEFAULT_BASE_URL).toBe(
      "https://schachde-apps.liga.nu/dsbwertungsportal/rs",
    );
    expect(DWZ_API_DEFAULT_DOWNLOAD_FILENAME).toBe("LV-0-dwzliste.zip");
  });

  it("honours a base-URL override (e.g. the demo host)", () => {
    const cfg = readDwzRestConfig({
      DWZ_API_BASE_URL: "https://schachde-appsdemo.liga.nu/dsbwertungsportal/rs",
    });
    expect(cfg.apiBaseUrl).toBe(
      "https://schachde-appsdemo.liga.nu/dsbwertungsportal/rs",
    );
    expect(cfg.downloadFileName).toBe(DWZ_API_DEFAULT_DOWNLOAD_FILENAME);
  });

  it("honours an explicit download file name override", () => {
    const cfg = readDwzRestConfig({
      DWZ_API_DOWNLOAD_FILENAME: "LV-C-dwzliste.zip",
    });
    expect(cfg.downloadFileName).toBe("LV-C-dwzliste.zip");
  });

  it("rejects a download file name without a valid Landesverband char", () => {
    expect(() =>
      readDwzRestConfig({ DWZ_API_DOWNLOAD_FILENAME: "ab" }),
    ).toThrow(/DWZ_API_DOWNLOAD_FILENAME/);
    expect(() =>
      readDwzRestConfig({ DWZ_API_DOWNLOAD_FILENAME: "LV-Z.zip" }),
    ).toThrow(/DWZ_API_DOWNLOAD_FILENAME/);
  });

  it("accepts every documented Landesverband identifier", () => {
    for (const fed of ["0", "9", "A", "H", "L", "M", "c"]) {
      const cfg = readDwzRestConfig({
        DWZ_API_DOWNLOAD_FILENAME: `LV-${fed}.zip`,
      });
      expect(cfg.downloadFileName).toBe(`LV-${fed}.zip`);
    }
  });

  it("treats whitespace-only values as unset (defaults apply)", () => {
    expect(readDwzRestConfig({ DWZ_API_BASE_URL: "   " })).toEqual({
      apiBaseUrl: DWZ_API_DEFAULT_BASE_URL,
      downloadFileName: DWZ_API_DEFAULT_DOWNLOAD_FILENAME,
    });
  });

  it("ignores the retired OAuth2 and source-toggle vars entirely", () => {
    // DWZ_SYNC_SOURCE / the OAuth2 credentials predate the public API and the
    // CSV shutdown; a stale environment must not break or alter the sync.
    expect(
      readDwzRestConfig({
        DWZ_SYNC_SOURCE: "csv",
        DWZ_API_TOKEN_URL: "https://wp.example.de/rs/auth/token",
        DWZ_API_CLIENT_ID: "cid",
        DWZ_API_CLIENT_SECRET: "secret",
        DWZ_API_SCOPE: "dwz_liste",
      }),
    ).toEqual({
      apiBaseUrl: DWZ_API_DEFAULT_BASE_URL,
      downloadFileName: DWZ_API_DEFAULT_DOWNLOAD_FILENAME,
    });
  });
});
