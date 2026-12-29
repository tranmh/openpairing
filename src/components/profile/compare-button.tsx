"use client";

import { useTranslations } from "next-intl";
import { UncrawledLink } from "./uncrawled-link";

/**
 * "Vergleichen" entry point for a player profile page: opens the
 * head-to-head compare page with this player pre-selected as side A.
 * Standalone — the profile page renders it next to the identity chips.
 * No href in the HTML (see UncrawledLink): one such URL per player page.
 */
export function CompareButton({ slug }: { slug: string }) {
  const t = useTranslations("playerCompare");
  return (
    <UncrawledLink
      to={`/public/players/compare?a=${encodeURIComponent(slug)}`}
      className="bg-tag"
      title={t("buttonHint")}
    >
      {t("button")}
    </UncrawledLink>
  );
}
