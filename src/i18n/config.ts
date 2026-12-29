// Supported UI locales. We mirror the language set offered by
// chess-results.com (the de-facto standard for chess tournament results),
// with German as the product default.
//
// `de` and `en` are the source-of-truth bundles authored by hand; every other
// locale is a full translation kept at key-parity with `en.json`
// (enforced by src/i18n/__tests__/translations.test.ts).
export const locales = [
  "de", // German (default)
  "en", // English
  "fr", // French
  "ro", // Romanian
  "ar", // Arabic
  "hy", // Armenian
  "az", // Azerbaijani
  "bs", // Bosnian
  "bg", // Bulgarian
  "ca", // Catalan
  "zh", // Chinese (Simplified)
  "hr", // Croatian
  "cs", // Czech
  "da", // Danish
  "fi", // Finnish
  "el", // Greek
  "id", // Indonesian
  "it", // Italian
  "ja", // Japanese
  "mk", // Macedonian
  "lt", // Lithuanian
  "nl", // Dutch
  "pl", // Polish
  "pt", // Portuguese
  "ru", // Russian
  "sr", // Serbian
  "sk", // Slovak
  "sv", // Swedish
  "tr", // Turkish
  "uk", // Ukrainian
  "vi", // Vietnamese
] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "de";

// Right-to-left locales. Used to set `dir="rtl"` on the document and to flip
// directional layout where it matters.
export const rtlLocales: readonly Locale[] = ["ar"];

export function isRtlLocale(locale: string): boolean {
  return (rtlLocales as readonly string[]).includes(locale);
}

// Short display labels for the language switcher (uppercase ISO codes, matching
// the compact style used in the dark top bar).
export const localeLabels: Record<Locale, string> = {
  de: "DE",
  en: "EN",
  fr: "FR",
  ro: "RO",
  ar: "AR",
  hy: "HY",
  az: "AZ",
  bs: "BS",
  bg: "BG",
  ca: "CA",
  zh: "ZH",
  hr: "HR",
  cs: "CS",
  da: "DA",
  fi: "FI",
  el: "EL",
  id: "ID",
  it: "IT",
  ja: "JA",
  mk: "MK",
  lt: "LT",
  nl: "NL",
  pl: "PL",
  pt: "PT",
  ru: "RU",
  sr: "SR",
  sk: "SK",
  sv: "SV",
  tr: "TR",
  uk: "UK",
  vi: "VI",
};

// Native language names, for accessible labels / future richer pickers.
export const localeNativeNames: Record<Locale, string> = {
  de: "Deutsch",
  en: "English",
  fr: "Français",
  ro: "Română",
  ar: "العربية",
  hy: "Հայերեն",
  az: "Azərbaycan",
  bs: "Bosanski",
  bg: "Български",
  ca: "Català",
  zh: "中文",
  hr: "Hrvatski",
  cs: "Čeština",
  da: "Dansk",
  fi: "Suomi",
  el: "Ελληνικά",
  id: "Bahasa Indonesia",
  it: "Italiano",
  ja: "日本語",
  mk: "Македонски",
  lt: "Lietuvių",
  nl: "Nederlands",
  pl: "Polski",
  pt: "Português",
  ru: "Русский",
  sr: "Српски",
  sk: "Slovenčina",
  sv: "Svenska",
  tr: "Türkçe",
  uk: "Українська",
  vi: "Tiếng Việt",
};
