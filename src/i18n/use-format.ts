import { useLocale } from "next-intl";
import { localeFormat, type LocaleFormat } from "@/lib/locale-format";

/** Dates and numbers in the reader's language, for client and non-async server components. */
export function useFormat(): LocaleFormat {
  return localeFormat(useLocale());
}
