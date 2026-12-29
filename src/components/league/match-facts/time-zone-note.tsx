"use client";

import { useTranslations } from "next-intl";
import { LEAGUE_TIME_ZONE } from "@/lib/league/league-time";

/**
 * The note next to a league date input (review finding 11): dates and times
 * are entered in the league time zone, whatever zone the browser is in.
 */
export function TimeZoneNote() {
  const t = useTranslations("matchFacts");
  return (
    <p className="text-xs text-muted-foreground" data-testid="league-time-zone-note">
      {t("timeZoneNote", { zone: LEAGUE_TIME_ZONE })}
    </p>
  );
}
