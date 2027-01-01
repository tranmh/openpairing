import { getLocale } from "next-intl/server";
import { localeFormat, type LocaleFormat } from "@/lib/locale-format";

/** Dates and numbers in the reader's language, for async server components and pages. */
export async function getFormat(): Promise<LocaleFormat> {
  return localeFormat(await getLocale());
}
