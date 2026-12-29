/**
 * A division's fixtures by match day (docs/plans/team-leagues.md, Phase 6):
 * one block per round with its first date, each match linked to its match
 * card. Server component; the data is `matchDaysOf` (public fixtures).
 */
import { getFormatter, getTranslations } from "next-intl/server";
import type { MatchDay } from "@/lib/league/public-division-load";
import { LEAGUE_TIME_ZONE } from "@/lib/league/match-facts";
import { FixtureTable } from "@/components/league/match-facts/fixture-table";

export async function MatchDaysView({ matchDays, basePath }: { matchDays: readonly MatchDay[]; basePath: string }) {
  const t = await getTranslations("leaguePublic");
  const format = await getFormatter();
  if (matchDays.length === 0) {
    return (
      <div className="bg-empty" data-testid="match-days-empty">
        <h3>{t("noMatchDays")}</h3>
      </div>
    );
  }
  return (
    <section aria-labelledby="match-days-heading" data-testid="match-days">
      <h2 id="match-days-heading" className="bg-h2" style={{ marginBottom: 14 }}>
        {t("matchDaysTitle")}
      </h2>
      {matchDays.map((day) => (
        <div key={day.roundNumber} style={{ marginBottom: 18 }} data-testid="match-day">
          <h3 className="bg-h3" id={`match-day-${day.roundNumber}`} style={{ marginBottom: 6 }}>
            {t("matchDay", { round: day.roundNumber })}
            {day.date && (
              <span className="text-muted-foreground" style={{ fontWeight: 400, marginLeft: 8 }}>
                {format.dateTime(new Date(day.date), { dateStyle: "medium", timeZone: LEAGUE_TIME_ZONE })}
              </span>
            )}
          </h3>
          <div style={{ overflow: "auto" }}>
            <FixtureTable
              fixtures={day.fixtures}
              showDivision={false}
              hrefForRound={(f) => `${basePath}/pairings?round=${f.roundNumber}`}
              hrefForMatch={(f) => `${basePath}/matches/${f.teamPairingId}`}
              hrefForTeam={(id) => `${basePath}/teams/${id}`}
            />
          </div>
        </div>
      ))}
    </section>
  );
}
