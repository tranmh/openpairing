import type { Metadata } from "next";
import { getLocale } from "next-intl/server";
import { leagueGuideFor } from "./guide-content";
import { LeagueGuideView } from "./league-guide";

export async function generateMetadata(): Promise<Metadata> {
  const { guide } = leagueGuideFor(await getLocale());
  return { title: guide.title, description: guide.intro };
}

/** `/help/leagues`: the user guide of team leagues (docs/plans/team-leagues.md, Phase 6). */
export default async function LeagueGuidePage() {
  const { guide, lang, translated } = leagueGuideFor(await getLocale());
  return <LeagueGuideView guide={guide} lang={lang} translated={translated} />;
}
