import { describe, it, expect } from "vitest";
import { locales, defaultLocale } from "../config";
// `getRequestConfig` (next-intl/server) is an identity function in the
// resolved build (`function t(t){return t}` in
// node_modules/next-intl/dist/esm/production/server/react-server/getRequestConfig.js),
// so this default export IS the async callback passed to it in
// src/i18n/request.ts — calling it directly exercises the real fallback
// logic, not a re-implementation.
import getRequestConfigFn from "../request";

type RequestConfigResult = { locale: string; messages: Record<string, unknown> };

async function resolve(requestLocale: string | undefined): Promise<RequestConfigResult> {
  return getRequestConfigFn({
    requestLocale: Promise.resolve(requestLocale),
  } as never) as unknown as Promise<RequestConfigResult>;
}

/**
 * No prior test called src/i18n/request.ts at all — translations.test.ts and
 * proxy.test.ts only ever assert against the static `locales`/`defaultLocale`
 * exports, never against the actual per-request locale-resolution + message
 * loading path next-intl invokes on every server render. This is exactly the
 * H1 "locale not in the 31 set (fallback to DE)" / "missing message key"
 * checklist item.
 */
describe("i18n/request.ts getRequestConfig (real fallback behavior)", () => {
  it("passes through a valid, configured locale unchanged", async () => {
    const result = await resolve("fr");
    expect(result.locale).toBe("fr");
    expect(result.messages).toBeTruthy();
  });

  it("falls back to defaultLocale for an unconfigured/malformed locale string", async () => {
    const result = await resolve("not-a-real-locale");
    expect(result.locale).toBe(defaultLocale);
  });

  it("falls back to defaultLocale when requestLocale resolves to undefined", async () => {
    const result = await resolve(undefined);
    expect(result.locale).toBe(defaultLocale);
  });

  it("falls back to defaultLocale for an empty string locale", async () => {
    const result = await resolve("");
    expect(result.locale).toBe(defaultLocale);
  });

  it("falls back to defaultLocale for a locale-looking-but-unconfigured code (case sensitivity)", async () => {
    // "DE" (uppercase) is not in the `locales` tuple — must not accidentally
    // pass the `.includes` check via a case-insensitive comparison.
    const result = await resolve("DE");
    expect(result.locale).toBe(defaultLocale);
  });

  it(
    "loads messages for every one of the 31 configured locales without throwing",
    { timeout: 15000 },
    async () => {
      for (const locale of locales) {
        const result = await resolve(locale);
        expect(result.locale, locale).toBe(locale);
        expect(result.messages, locale).toBeTruthy();
        expect(Object.keys(result.messages).length, locale).toBeGreaterThan(0);
      }
    },
  );

  it("the RTL locale (ar) resolves and loads messages like any other locale", async () => {
    const result = await resolve("ar");
    expect(result.locale).toBe("ar");
    expect(Object.keys(result.messages).length).toBeGreaterThan(0);
  });

  it("loaded messages match the on-disk bundle for a sample locale", async () => {
    const enOnDisk = (await import("../../../messages/en.json")).default;
    const result = await resolve("en");
    expect(Object.keys(result.messages).sort()).toEqual(
      Object.keys(enOnDisk).sort(),
    );
  });
});
