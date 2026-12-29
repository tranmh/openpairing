"use client";

import { CalendarClock, MapPin, MessageSquare, TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { LEAGUE_TIME_ZONE, type MatchFactsJson } from "@/lib/league/match-facts";

/**
 * The facts of a team match as one line under its title
 * (docs/plans/team-leagues.md, Phase 3): date, venue, a postponed marker
 * (icon and text, never colour alone), the remarks. Shared by the dashboard
 * match card and the public pairings: what it shows is what the caller's
 * facts carry (`matchFactsJson`'s `remarks` scope — the public pages never
 * carry the director's internal remark).
 */
export function MatchFactsLine({ facts, children }: { facts: MatchFactsJson; children?: React.ReactNode }) {
  const t = useTranslations("matchFacts");
  const format = useFormatter();
  // The league's own time zone: one rendering on the server and in the browser.
  const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short", timeZone: LEAGUE_TIME_ZONE });
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" data-testid="match-facts-line">
      <span className="inline-flex items-center gap-1">
        <CalendarClock className="size-3.5" aria-hidden />
        <span className="sr-only">{t("date")}: </span>
        {facts.at ? when(facts.at) : t("noDate")}
      </span>
      {facts.postponed && (
        <span
          className="inline-flex items-center gap-1 rounded border border-amber-600 px-1.5 font-medium text-amber-800 dark:text-amber-300"
          data-testid="match-postponed"
        >
          <TriangleAlert className="size-3.5" aria-hidden />
          {facts.postponedFrom ? t("postponedFrom", { date: when(facts.postponedFrom) }) : t("postponed")}
        </span>
      )}
      <span className="inline-flex items-center gap-1">
        <MapPin className="size-3.5" aria-hidden />
        <span className="sr-only">{t("venue")}: </span>
        {facts.venue ? [facts.venue.name, facts.venue.address].filter(Boolean).join(", ") : t("noVenue")}
        {facts.central && <span>({t("central")})</span>}
      </span>
      {facts.clubRemark && (
        <span className="inline-flex items-center gap-1" data-testid="match-club-remark">
          <MessageSquare className="size-3.5" aria-hidden />
          {facts.clubRemark}
        </span>
      )}
      {/* Internal: only the dashboard's facts carry it (`remarks: "internal"`, review finding 8). */}
      {facts.directorRemark && (
        <span className="inline-flex items-center gap-1" data-testid="match-director-remark">
          <MessageSquare className="size-3.5" aria-hidden />
          <span className="font-medium">{t("internalRemark")}:</span> {facts.directorRemark}
        </span>
      )}
      {children}
    </div>
  );
}
