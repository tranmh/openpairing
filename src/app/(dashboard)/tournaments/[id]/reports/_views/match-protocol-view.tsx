import type { ComponentProps } from "react";
import { getLocale } from "next-intl/server";
import { MatchProtocolReport, type MatchProtocolData } from "@/components/reports/match-protocol-report";
import { LEAGUE_TIME_ZONE } from "@/lib/league/match-facts";
import { resolveMatchFacts, type FactsMatch } from "@/lib/league/match-facts-load";

/**
 * The match protocols of a round with each match's date and venue (team
 * leagues, Phase 3): the facts resolved for the round's matches (in report
 * order), formatted in the leagues' time zone.
 */
export async function MatchProtocolView({
  tournamentId,
  matches,
  factsMatches,
  ...rest
}: Omit<ComponentProps<typeof MatchProtocolReport>, "matches"> & {
  tournamentId: string;
  matches: MatchProtocolData[];
  factsMatches: FactsMatch[];
}) {
  const facts = await resolveMatchFacts(tournamentId, factsMatches);
  const format = new Intl.DateTimeFormat(await getLocale(), { dateStyle: "medium", timeStyle: "short", timeZone: LEAGUE_TIME_ZONE });
  const when = (d: Date | null) => (d ? format.format(d) : null);
  const withFacts = matches.map((m, i) => {
    const f = facts.get(factsMatches[i]?.id ?? "");
    if (!f) return m;
    return {
      ...m,
      facts: {
        at: when(f.at),
        venue: f.venue ? [f.venue.name, f.venue.address].filter(Boolean).join(", ") : null,
        postponedFrom: when(f.postponedFrom),
      },
    };
  });
  return <MatchProtocolReport {...rest} matches={withFacts} />;
}
