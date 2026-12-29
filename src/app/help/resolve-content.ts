import type { Locale } from "@/i18n/config";
import {
  type HelpContent,
  contentDe,
  contentEn,
  contentFr,
  contentRo,
  contentAr,
  contentHy,
  contentAz,
  contentBs,
  contentBg,
  contentCa,
  contentZh,
  contentHr,
  contentCs,
  contentDa,
  contentFi,
  contentEl,
  contentId,
  contentIt,
  contentJa,
  contentMk,
  contentLt,
  contentNl,
  contentPl,
  contentPt,
  contentRu,
  contentSr,
  contentSk,
  contentSv,
  contentTr,
  contentUk,
  contentVi,
} from "./content";

/**
 * Help content for every supported locale. Typed as `Record<Locale, ...>` so
 * adding a locale to `src/i18n/config.ts` without authoring help content is a
 * compile error. de/en are hand-authored; fr/ro hand-translated; the rest are
 * machine-translated to match the chess-results.com language set.
 */
export const allHelpContent: Record<Locale, HelpContent> = {
  de: contentDe,
  en: contentEn,
  fr: contentFr,
  ro: contentRo,
  ar: contentAr,
  hy: contentHy,
  az: contentAz,
  bs: contentBs,
  bg: contentBg,
  ca: contentCa,
  zh: contentZh,
  hr: contentHr,
  cs: contentCs,
  da: contentDa,
  fi: contentFi,
  el: contentEl,
  id: contentId,
  it: contentIt,
  ja: contentJa,
  mk: contentMk,
  lt: contentLt,
  nl: contentNl,
  pl: contentPl,
  pt: contentPt,
  ru: contentRu,
  sr: contentSr,
  sk: contentSk,
  sv: contentSv,
  tr: contentTr,
  uk: contentUk,
  vi: contentVi,
};

/**
 * Maps the active locale to its help content. Falls back to German for any
 * locale we don't have dedicated help content for (German is the product's
 * default locale).
 */
export function helpContentForLocale(
  locale: string,
  byLocale: Record<Locale, HelpContent> = allHelpContent,
): HelpContent {
  return byLocale[locale as Locale] ?? byLocale.de;
}
