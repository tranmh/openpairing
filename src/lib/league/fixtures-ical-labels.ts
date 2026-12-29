/**
 * The translated labels of the fixture calendars (docs/plans/team-leagues.md,
 * Phase 3), in the request's language (a calendar app sends no language
 * cookie: German, the default).
 */
import { getLocale, getTranslations } from "next-intl/server";
import type { Fixture } from "./fixtures";
import { LEAGUE_TIME_ZONE } from "./match-facts";
import type { FixtureCalendarLabels } from "./fixtures-ical";

export async function fixtureCalendarLabels(): Promise<FixtureCalendarLabels> {
  const t = await getTranslations("fixtures.ical");
  const locale = await getLocale();
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: LEAGUE_TIME_ZONE });
  return {
    title: (f: Fixture) => `${f.home.name} – ${f.away?.name ?? ""}`,
    summary: (f: Fixture) => t("summary", { division: f.tournamentName, round: f.roundNumber }),
    postponed: (f: Fixture) =>
      f.facts.postponedFrom ? t("postponedFrom", { date: when.format(f.facts.postponedFrom) }) : t("postponed"),
    remark: (text: string) => t("remark", { text }),
  };
}
