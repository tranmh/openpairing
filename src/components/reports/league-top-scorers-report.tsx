import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { ReportHeader } from "./report-header";
import { LeagueReportNotes } from "./league-report-notes";
import {
  formatPercentage,
  leagueReportNotes,
  titledName,
  type LeagueTopScorersData,
} from "@/lib/reports/league-reports";
import type { StatsLineJson } from "@/lib/league/player-stats-view";
import type { ReportTournamentInfo } from "@/lib/reports/types";

/**
 * League top scorers of a division (team leagues, Phase 6): top scorers, best
 * percentage (at least the minimum games), best per board, and the footnote
 * of the counting rules. The director's view (`loadLeagueTopScorers`):
 * entered results count, unconfirmed ones named in the notes. A line counting
 * an official score is marked "†". Fixed layout. The Excel twin is
 * `buildLeagueTopScorersWorkbook` (same data, same columns).
 */
export function LeagueTopScorersReport({
  tournament,
  data,
}: {
  tournament: ReportTournamentInfo;
  data: LeagueTopScorersData;
}) {
  const t = useTranslations("reports");
  const format = useFormat();
  const { stats } = data;
  const notes = leagueReportNotes({
    minGames: stats,
    officialBoards: stats.officialBoards,
    struckBoards: stats.struckBoards,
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
        reportTitle={t("leagueTopScorers")}
      />

      <section className="mb-6">
        <h3 className="mb-2 font-semibold">{t("leagueStatsTopScorers")}</h3>
        <StatLineTable lines={stats.topScorers} />
      </section>

      <section className="mb-6">
        <h3 className="mb-2 font-semibold">{t("leagueStatsBestPercentage", { minGames: stats.minGames })}</h3>
        <StatLineTable lines={stats.bestPercentage} />
      </section>

      <section className="mb-6">
        <h3 className="mb-2 font-semibold">{t("leagueStatsPerBoard")}</h3>
        {stats.perBoard.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("leagueStatsEmpty")}</p>
        ) : (
          stats.perBoard.map((row) => (
            <div key={row.board} className="mb-4">
              <h4 className="mb-1 text-sm font-medium">{t("leagueStatsBoard", { board: row.board })}</h4>
              {row.entries.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("leagueStatsEmpty")}</p>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50">
                        <th className="px-3 py-2 text-left font-medium w-12">{t("leagueStatsColRank")}</th>
                        <th className="px-3 py-2 text-left font-medium">{t("leagueStatsColName")}</th>
                        <th className="px-3 py-2 text-left font-medium">{t("leagueStatsColTeam")}</th>
                        <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColRating")}</th>
                        <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColGames")}</th>
                        <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColPoints")}</th>
                        <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColPercent")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {row.entries.map((e) => (
                        <tr key={e.playerId} className="border-b">
                          <td className="px-3 py-2 tabular-nums">{e.rank}</td>
                          <td className="px-3 py-2 font-medium">{titledName(e.name, e.title)}</td>
                          <td className="px-3 py-2">{e.teamName}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{e.rating || ""}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{e.games}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{format.score(e.points)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatPercentage(e.percentage)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))
        )}
      </section>

      <LeagueReportNotes notes={notes} />
    </div>
  );
}

/** Top scorers / best percentage: one line per person. */
function StatLineTable({ lines }: { lines: readonly StatsLineJson[] }) {
  const t = useTranslations("reports");
  const format = useFormat();
  if (lines.length === 0) return <p className="text-sm text-muted-foreground">{t("leagueStatsEmpty")}</p>;
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50">
            <th className="px-3 py-2 text-left font-medium w-12">{t("leagueStatsColRank")}</th>
            <th className="px-3 py-2 text-left font-medium">{t("leagueStatsColName")}</th>
            <th className="px-3 py-2 text-left font-medium">{t("leagueStatsColTeam")}</th>
            <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColRating")}</th>
            <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColGames")}</th>
            <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColPoints")}</th>
            <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColPercent")}</th>
            <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColForfeitWins")}</th>
            <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColForfeitLosses")}</th>
            <th className="px-3 py-2 text-right font-medium">{t("leagueStatsColPerformance")}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.playerIds.join(",")} className="border-b">
              <td className="px-3 py-2 tabular-nums">{l.rank}</td>
              <td className="px-3 py-2 font-medium">
                {titledName(l.name, l.title)}
                {l.official ? " †" : ""}
              </td>
              <td className="px-3 py-2">{l.teams.map((x) => x.name).join(", ")}</td>
              <td className="px-3 py-2 text-right tabular-nums">{l.rating || ""}</td>
              <td className="px-3 py-2 text-right tabular-nums">{l.games}</td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">{format.score(l.points)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatPercentage(l.percentage)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{l.forfeitWins}</td>
              <td className="px-3 py-2 text-right tabular-nums">{l.forfeitLosses}</td>
              <td className="px-3 py-2 text-right tabular-nums">{l.performance ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
