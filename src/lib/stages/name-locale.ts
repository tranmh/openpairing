import { locales, type Locale } from "@/i18n/config";

/**
 * Locale for names the server GENERATES and PERSISTS (stage names, group
 * labels, the playoff stage's name) — as opposed to the request locale, which
 * localizes transient messages.
 *
 * Browsers never send this header, so their requests name data in their UI
 * locale (the NEXT_LOCALE cookie), as before. The MCP loopback dispatcher
 * (src/lib/mcp/api-client.ts) always sends it: the locale the MCP client
 * really stated (a tool's `locale` argument, else its NEXT_LOCALE cookie or
 * Accept-Language), else the application default. That keeps persisted names
 * independent of the MCP transport's message default ("en", chosen so LLMs
 * read errors well) without widening any request body.
 *
 * Any value that is not a supported locale is ignored, so the header can only
 * choose among the shipped bundles.
 */
export const NAME_LOCALE_HEADER = "x-openpairing-name-locale";

export function isSupportedLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}

/**
 * The supported locale named by `x-openpairing-name-locale`, or undefined
 * (absent, unsupported, or a request object without headers — unit tests pass
 * `{ json }` stubs).
 */
export function nameLocaleFromHeaders(headers: Pick<Headers, "get"> | null | undefined): Locale | undefined {
  const value = headers?.get?.(NAME_LOCALE_HEADER)?.trim();
  return isSupportedLocale(value) ? value : undefined;
}
