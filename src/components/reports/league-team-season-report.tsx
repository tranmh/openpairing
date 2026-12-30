import { useLocale, useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { ReportHeader } from "./report-header";
import { LeagueReportNotes } from "./league-report-notes";
import { LEAGUE_TIME_ZONE } from "@/lib/league/match-facts";
import {
  formatPercentage,
  leagueReportNotes,
  titledName,
  type LeagueTeamSeasonData,
  type TeamSeasonSheet,
} from "@/lib/reports/league-reports";
import type { ReportTournamentInfo } from "@/lib/reports/types";

/**
 * A league division's team season sheets (team leagues, Phase 6): one section
 * per team, each on its own printed page — its fixtures with dates, venues
 * and results, and its squad (the roster by board, then substitutes) with
 * appearances, games, points, percentage, forfeits and performance. The
 * director's view (`loadLeagueTeamSeason`): an unapproved captain result is
 * shown and marked "unconfirmed". The Excel twin is
 * `buildLeagueTeamSeasonWorkbook` (one sheet per team).
 */
export function LeagueTeamSeasonReport({
  tournament,
  data,
}: {
  tournament: ReportTournamentInfo;
  data: LeagueTeamSeasonData;
}) {
  const t = useTranslations("reports");
  const notes = leagueReportNotes({
    officialBoards: data.officialBoards,
    struckBoards: data.struckBoards,
    unconfirmedMatches: data.unconfirmedMatches,
  });
  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={t("leagueTeamSeason")}
      />
      {data.teams.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("leagueSeasonNoTeams")}</p>
      ) : (
        data.teams.map((team, idx) => (
          <section
            key={team.teamId}
            className="mb-8"
            style={idx > 0 ? { pageBreakBefore: "always" } : undefined}
            data-testid="league-team-season"
          >
            <TeamSheet team={team} />
            <LeagueReportNotes notes={notes} />
          </section>
        ))
      )}
    </div>
  );
}

function TeamSheet({ team }: { team: TeamSeasonSheet }) {
  const t = useTranslations("reports");
  const format = useFormat();
  const locale = useLocale();
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: LEAGUE_TIME_ZONE });
  return (
    <>
      <h3 className="text-base font-semibold">
        {team.name}
        {team.withdrawn ? ` (${t("leagueSeasonWithdrawn")})` : ""}
      </h3>
      {team.clubName && <p className="text-sm text-muted-foreground">{t("leagueSeasonClub", { club: team.clubName })}</p>}

      <h4 className="mt-3 mb-1 text-sm font-medium">{t("leagueSeasonFixtures")}</h4>
      {team.fixtures.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("leagueSeasonNoFixtures")}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-3 py-2 text-left font-medium w-12">{t("leagueSeasonColRound")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("leagueSeasonColDate")}</th>
                <th className="px-3 py-2 text-left font-medium w-12">{t("leagueSeasonColHomeAway")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("leagueSeasonColOpponent")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("leagueSeasonColResult")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("leagueSeasonColVenue")}</th>
              </tr>
            </thead>
            <tbody>
              {team.fixtures.map((f, i) => (
                <tr key={i} className="border-b">
                  <td className="px-3 py-2 tabular-nums">{f.roundNumber}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {f.at ? dateFormat.format(f.at) : ""}
                    {f.postponed ? ` (${t("leagueSeasonPostponed")})` : ""}
                  </td>
                  <td className="px-3 py-2">{f.opponent === null ? "" : f.home ? t("leagueSeasonHome") : t("leagueSeasonAway")}</td>
                  <td className="px-3 py-2">{f.opponent ?? t("leagueSeasonBye")}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                    {f.ownScore !== null && f.opponentScore !== null ? `${format.score(f.ownScore)} : ${format.score(f.opponentScore)}` : ""}
                    {f.unconfirmed ? ` (${t("leagueSeasonUnconfirmed")})` : ""}
                  </td>
                  <td className="px-3 py-2">{f.venue ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h4 className="mt-3 mb-1 text-sm font-medium">{t("leagueSeasonSquad")}</h4>
      {team.squad.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("leagueStatsEmpty")}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-3 py-2 text-left font-medium w-12">{t("leagueSeasonColBoard")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("leagueStatsColName")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColRating")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColAppearances")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColGames")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColPoints")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColPercent")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColForfeitWins")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColForfeitLosses")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColPerformance")}</th>
              </tr>
            </thead>
            <tbody>
              {team.squad.map((p) => (
                <tr key={p.playerId} className="border-b">
                  <td className="px-3 py-2 tabular-nums">{p.rosterBoard ?? t("leagueSeasonSubstitute")}</td>
                  <td className="px-3 py-2 font-medium">
                    {titledName(p.name, p.title)}
                    {p.stats?.official ? " †" : ""}
                    {p.active ? "" : ` (${t("leagueSeasonInactive")})`}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.rating || ""}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.stats?.appearances ?? 0}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.stats?.games ?? 0}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{format.score(p.stats?.points ?? 0)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatPercentage(p.stats?.percentage ?? null)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.stats?.forfeitWins ?? 0}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.stats?.forfeitLosses ?? 0}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.stats?.performance ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
