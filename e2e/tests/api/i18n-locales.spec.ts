import { test, expect } from "../../fixtures/base";
import { locales, isRtlLocale } from "../../../src/i18n/config";

/**
 * End-to-end coverage for the full chess-results.com language set.
 *
 * Every locale must flow through the whole i18n pipeline:
 *   NEXT_LOCALE cookie → src/i18n/request.ts → next-intl → root layout.
 *
 * We assert the structural, non-brittle signals (no dependency on the exact
 * machine-translated copy):
 *   - the document advertises the requested language (`<html lang="…">`)
 *   - right-to-left locales (Arabic) set `dir="rtl"`, everyone else `dir="ltr"`
 *   - the localized page renders (200) and is not an error page
 */

function attr(html: string, name: "lang" | "dir"): string | null {
  // Inspect the opening <html …> tag only.
  const tag = html.match(/<html\b[^>]*>/i)?.[0] ?? "";
  return tag.match(new RegExp(`${name}="([^"]*)"`, "i"))?.[1] ?? null;
}

test.describe("i18n — full locale set", () => {
  for (const locale of locales) {
    test(`/login renders with lang="${locale}" and correct direction`, async ({
      request,
    }) => {
      const res = await request.get("/login", {
        headers: { Cookie: `NEXT_LOCALE=${locale}` },
      });
      expect(res.status()).toBe(200);
      const html = await res.text();

      expect(attr(html, "lang"), `lang for ${locale}`).toBe(locale);
      expect(attr(html, "dir"), `dir for ${locale}`).toBe(
        isRtlLocale(locale) ? "rtl" : "ltr",
      );
    });
  }

  test("manifest advertises the active locale", async ({ request }) => {
    for (const locale of ["en", "it", "ja", "ar"] as const) {
      const res = await request.get("/manifest.webmanifest", {
        headers: { Cookie: `NEXT_LOCALE=${locale}` },
      });
      expect(res.status()).toBe(200);
      const manifest = JSON.parse(await res.text());
      expect(manifest.lang, `manifest lang for ${locale}`).toBe(locale);
      expect(manifest.dir, `manifest dir for ${locale}`).toBe(
        isRtlLocale(locale) ? "rtl" : "ltr",
      );
    }
  });

  test("an unsupported locale cookie falls back to the German default", async ({
    request,
  }) => {
    const res = await request.get("/login", {
      headers: { Cookie: "NEXT_LOCALE=xx-INVALID" },
    });
    expect(res.status()).toBe(200);
    expect(attr(await res.text(), "lang")).toBe("de");
  });
});
