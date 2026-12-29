import { getTranslations } from "next-intl/server";
import { nameLocaleFromHeaders } from "@/lib/stages/name-locale";

/**
 * Server-side translator for the names a route generates and persists
 * (`stages` namespace: preset stage names, group labels, the playoff stage,
 * the implicit stage): the `x-openpairing-name-locale` header's locale when the
 * request carries a supported one (the MCP dispatcher always does), else the
 * request's UI locale. Messages of the same request keep the request locale.
 * See src/lib/stages/name-locale.ts and src/lib/stages/stage-names.ts.
 *
 * Route-side (it needs next-intl's request context), so it lives beside
 * src/lib/api/route.ts rather than in src/lib/stages, whose modules never
 * import next-intl (src/lib/CLAUDE.md): the locale choice is the pure
 * `nameLocaleFromHeaders`, and the pure modules (presets.ts, groups.ts,
 * playoff.ts, mapping.ts) only ever receive the returned function.
 */
export async function getStageNameTranslator(
  headers: Pick<Headers, "get"> | null | undefined,
): Promise<(key: string, values?: Record<string, string>) => string> {
  const locale = nameLocaleFromHeaders(headers);
  const t = locale
    ? await getTranslations({ locale, namespace: "stages" })
    : await getTranslations("stages");
  return (key, values) => t(key, values);
}
