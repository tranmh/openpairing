"use client";

import { useTranslations } from "next-intl";

export interface PrintBannerProps {
  liveUrl: string;
}

/**
 * A print-only ribbon that surfaces the live URL on the printed sheet.
 *
 * Hidden on screen (`hidden`), shown only in print (`print:block`). This is the
 * fallback for users who hit Ctrl+P without going through the on-screen
 * "Save paper?" dialog — at minimum the printout will tell them where the
 * live page is.
 */
export function PrintBanner({ liveUrl }: PrintBannerProps) {
  const t = useTranslations("print");
  return (
    <div
      data-testid="print-banner"
      className="hidden print:block mb-3 border-b pb-2 text-[9pt] text-black"
    >
      ♻ {t("printBannerPrefix")}: {liveUrl}
    </div>
  );
}
