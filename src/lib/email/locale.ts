import { getTranslations } from "next-intl/server";
import { defaultLocale, locales, type Locale } from "@/i18n/config";

export function normalizeLocale(input: string | null | undefined): Locale {
  if (!input) return defaultLocale;
  const locale = input.toLowerCase().split("-")[0];
  return (locales as readonly string[]).includes(locale)
    ? (locale as Locale)
    : defaultLocale;
}

/**
 * Get a translator scoped to a specific locale (used for outbound emails
 * where the recipient's locale may differ from the request's locale).
 */
export async function getEmailTranslations(locale: string | null | undefined, namespace: string) {
  const normalized = normalizeLocale(locale);
  return getTranslations({ locale: normalized, namespace });
}
