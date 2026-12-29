import { ReportHeader } from "./report-header";
import {
  formatProgressCell,
  formatProgressPoints,
  formatTeamProgressCell,
  teamProgressHasStruck,
  type ProgressTable,
  type TeamProgressTable,
} from "@/lib/reports/progress";
import {
  formatKnockoutProgressCell,
  knockoutProgressColumnLabel,
  type KnockoutProgressTable,
} from "@/lib/reports/knockout-progress";
import { useTranslations } from "next-intl";
import { StruckLegend, StruckText } from "./struck-result";
import { TranslatedDeductionMark, TranslatedLeagueTableNotes } from "@/components/league/translated-table-notes";

interface ProgressReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  table: ProgressTable | null;
  teamTable: TeamProgressTable | null;
  isTeam: boolean;
  /**
   * A bracket's table (KNOCKOUT, KNOCKOUT_TEAM, a bracket stage of a pipeline;
   * F-C3): printed instead of `table` / `teamTable`.
   */
  knockoutTable?: KnockoutProgressTable | null;
}

/**
 * Progress table (Fortschrittstabelle): one row per entrant in standings
 * order, one column per completed round. Each cell shows the opponent's row
 * number in this table + colour + result, with the running score underneath.
 */
export function ProgressReport({ tournament, table, teamTable, isTeam, knockoutTable }: ProgressReportProps) {
  const t = useTranslations("reports");
  return (
    <div data-testid="progress-report">
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={t("progressTable")}
      />
      {knockoutTable !== undefined ? (
        <KnockoutProgressTableView table={knockoutTable} />
      ) : isTeam ? (
        <TeamProgressTableView table={teamTable} />
      ) : (
        <IndividualProgressTableView table={table} />
      )}
    </div>
  );
}

function IndividualProgressTableView({ table }: { table: ProgressTable | null }) {
  const t = useTranslations("reports");
  if (!table || table.rows.length === 0 || table.roundNumbers.length === 0) {
    return <p className="text-muted-foreground">{t("progressEmpty")}</p>;
  }
  const colors = { white: t("progressColorWhite"), black: t("progressColorBlack") };

  return (
    <div>
      <div className="overflow-x-auto">
        <div className="rounded-md border">
          <table className="text-sm border-collapse">
            <thead>
              <tr className="border-b bg-muted/50">
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  {t("progressColRank")}
                </th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">
                  {t("progressColName")}
                </th>
                {table.roundNumbers.map((n) => (
                  <th key={n} scope="col" className="px-1.5 py-1.5 text-center font-medium min-w-[44px]">
                    {t("progressColRound", { round: n })}
                  </th>
                ))}
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  {t("progressColPoints")}
                </th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row.playerId} className="border-b">
                  <td className="px-2 py-1 text-right tabular-nums">{row.position}</td>
                  <th
                    scope="row"
                    className={`px-2 py-1 text-left font-medium whitespace-nowrap ${
                      row.withdrawn ? "text-muted-foreground" : ""
                    }`}
                  >
                    {row.name}
                  </th>
                  {row.cells.map((cell) => (
                    <td key={cell.roundNumber} className="px-1.5 py-1 text-center tabular-nums whitespace-nowrap">
                      <span className="block">{formatProgressCell(cell, colors) || " "}</span>
                      <span className="block text-xs text-muted-foreground">
                        {formatProgressPoints(cell.cumulative)}
                      </span>
                    </td>
                  ))}
                  <td className="px-2 py-1 text-right font-semibold tabular-nums">
                    {formatProgressPoints(row.score)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-muted-foreground mt-2">
        {t("progressLegend", colors)}
      </p>
    </div>
  );
}

function TeamProgressTableView({ table }: { table: TeamProgressTable | null }) {
  const t = useTranslations("reports");
  if (!table || table.rows.length === 0 || table.roundNumbers.length === 0) {
    return <p className="text-muted-foreground">{t("progressEmpty")}</p>;
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <div className="rounded-md border">
          <table className="text-sm border-collapse">
            <thead>
              <tr className="border-b bg-muted/50">
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  {t("progressColRank")}
                </th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">
                  {t("progressColTeam")}
                </th>
                {table.roundNumbers.map((n) => (
                  <th key={n} scope="col" className="px-1.5 py-1.5 text-center font-medium min-w-[44px]">
                    {t("progressColRound", { round: n })}
                  </th>
                ))}
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  {t("progressColMatchPoints")}
                </th>
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  {t("progressColGamePoints")}
                </th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row.teamId} className="border-b">
                  <td className="px-2 py-1 text-right tabular-nums">{row.position}</td>
                  <th
                    scope="row"
                    className={`px-2 py-1 text-left font-medium whitespace-nowrap ${
                      row.withdrawn ? "text-muted-foreground" : ""
                    }`}
                  >
                    {row.name}
                    <TranslatedDeductionMark show={row.deducted} />
                  </th>
                  {row.cells.map((cell) => (
                    <td key={cell.roundNumber} className="px-1.5 py-1 text-center tabular-nums whitespace-nowrap">
                      <span className="block">
                        {cell.struck ? (
                          <StruckText text={formatTeamProgressCell(cell)} struck label={t("struckResult")} />
                        ) : (
                          formatTeamProgressCell(cell) || " "
                        )}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {formatProgressPoints(cell.cumulativeMatchPoints)}
                      </span>
                    </td>
                  ))}
                  <td className="px-2 py-1 text-right font-semibold tabular-nums">
                    {formatProgressPoints(row.matchPoints)}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums">
                    {formatProgressPoints(row.gamePoints)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-muted-foreground mt-2">{t("progressTeamLegend")}</p>
      <StruckLegend show={teamProgressHasStruck(table)} text={t("struckLegend")} />
      <TranslatedLeagueTableNotes notes={table.notes} />
    </div>
  );
}

/**
 * A bracket's progress table (F-C3): one column per bracket round, rows by the
 * bracket ranking; cell = opponent's row + colour + result (or the match
 * score), whether the match was won or lost underneath.
 */
function KnockoutProgressTableView({ table }: { table: KnockoutProgressTable | null }) {
  const t = useTranslations("reports");
  const tk = useTranslations("knockout");
  if (!table || table.rows.length === 0 || table.columns.length === 0) {
    return <p className="text-muted-foreground">{t("progressEmpty")}</p>;
  }
  const labels = {
    white: t("progressColorWhite"),
    black: t("progressColorBlack"),
    tiebreak: (own: string, opponent: string) => t("progressKoTiebreak", { own, opponent }),
  };
  const outcome = { won: t("progressKoWon"), lost: t("progressKoLost"), open: t("progressKoOpen") };

  return (
    <div>
      <div className="overflow-x-auto">
        <div className="rounded-md border">
          <table className="text-sm border-collapse" data-testid="knockout-progress-table">
            <thead>
              <tr className="border-b bg-muted/50">
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  #
                </th>
                <th scope="col" className="px-2 py-1.5 text-left font-medium">
                  {table.team ? t("progressColTeam") : t("progressColName")}
                </th>
                {table.columns.map((column) => (
                  <th key={column.roundNumber} scope="col" className="px-1.5 py-1.5 text-center font-medium min-w-[56px]">
                    {knockoutProgressColumnLabel(column, table, { knockout: tk, reports: t })}
                  </th>
                ))}
                <th scope="col" className="px-2 py-1.5 text-right font-medium">
                  {t("progressColPlace")}
                </th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row.entrantId} className="border-b">
                  <td className="px-2 py-1 text-right tabular-nums">{row.position}</td>
                  <th
                    scope="row"
                    className={`px-2 py-1 text-left font-medium whitespace-nowrap ${
                      row.withdrawn ? "text-muted-foreground" : ""
                    }`}
                  >
                    {row.name}
                  </th>
                  {row.cells.map((cell) => (
                    <td key={cell.roundNumber} className="px-1.5 py-1 text-center tabular-nums whitespace-nowrap">
                      <span className="block">{formatKnockoutProgressCell(cell, labels) || " "}</span>
                      <span className="block text-xs text-muted-foreground">
                        {cell.outcome ? outcome[cell.outcome] : " "}
                      </span>
                    </td>
                  ))}
                  <td className="px-2 py-1 text-right font-semibold tabular-nums">{row.rank}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-muted-foreground mt-2">
        {table.team
          ? t("progressKoTeamLegend")
          : t("progressKoLegend", { white: labels.white, black: labels.black })}
      </p>
    </div>
  );
}
