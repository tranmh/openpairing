import { ReportHeader } from "./report-header";
import { formatScore } from "@/lib/reports/format";
import {
  formatTeamCrosstableResult,
  teamCrosstableHasStruck,
  type CrosstableRow,
  type TeamCrosstableRow,
} from "@/lib/reports/crosstable";
import { useTranslations } from "next-intl";
import { StruckLegend, TeamCrosstableResults } from "./struck-result";
import type { LeagueTableNote } from "@/lib/league/table-notes";
import { TranslatedDeductionMark, TranslatedLeagueTableNotes } from "@/components/league/translated-table-notes";
import type { ZoneMark } from "@/lib/league/zones";
import { ZoneLegend, ZoneMarker, zoneLabelsFrom, zoneRowClass } from "@/components/league/zone-marker";

interface CrosstableReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  rows: CrosstableRow[];
  teamRows: TeamCrosstableRow[];
  isTeam: boolean;
  /** A league division's footnotes (`loadLeagueTableNotes`, Phase 2b review finding 12). */
  teamNotes?: readonly LeagueTableNote[];
  /** A league division's zones by team id (`reportTableZones`); absent: none. */
  zones?: Map<string, ZoneMark>;
}

export function CrosstableReport({
  tournament,
  rows,
  teamRows,
  isTeam,
  teamNotes,
  zones,
}: CrosstableReportProps) {
  const t = useTranslations("reports");
  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={t("crosstable")}
      />

      {isTeam ? (
        <TeamCrosstableTable rows={teamRows} notes={teamNotes} zones={zones} />
      ) : (
        <IndividualCrosstableTable rows={rows} />
      )}
    </div>
  );
}

function IndividualCrosstableTable({ rows }: { rows: CrosstableRow[] }) {
  if (rows.length === 0) {
    return <p className="text-muted-foreground">No data available.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <div className="rounded-md border">
        <table className="text-sm border-collapse">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-2 py-1.5 text-left font-medium">Rk</th>
              <th className="px-2 py-1.5 text-left font-medium">Name</th>
              <th className="px-2 py-1.5 text-right font-medium">Rtg</th>
              <th className="px-2 py-1.5 text-right font-medium">Pts</th>
              {rows.map((_, i) => (
                <th
                  key={i}
                  className="px-1.5 py-1.5 text-center font-medium min-w-[28px]"
                >
                  {i + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.playerId} className="border-b">
                <td className="px-2 py-1 tabular-nums">{row.rank}</td>
                <td className="px-2 py-1 font-medium whitespace-nowrap">
                  {row.name}
                </td>
                <td className="px-2 py-1 text-right tabular-nums">
                  {row.rating}
                </td>
                <td className="px-2 py-1 text-right font-semibold tabular-nums">
                  {formatScore(row.score)}
                </td>
                {row.cells.map((cell, colIdx) => (
                  <td
                    key={colIdx}
                    className={`px-1.5 py-1 text-center tabular-nums ${
                      cell === null ? "bg-muted" : ""
                    }`}
                  >
                    {cell === null
                      ? "X"
                      : cell.results.length === 0
                        ? ""
                        : cell.results.map((r) => r.score).join(" ")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 30 && (
        <p className="text-xs text-muted-foreground mt-2">
          This crosstable may be too wide for printing. Consider using landscape orientation.
        </p>
      )}
    </div>
  );
}

function TeamCrosstableTable({
  rows,
  notes,
  zones,
}: {
  rows: TeamCrosstableRow[];
  notes?: readonly LeagueTableNote[];
  zones?: Map<string, ZoneMark>;
}) {
  const t = useTranslations("reports");
  const zoneLabels = zoneLabelsFrom(useTranslations("league"));
  const zoneMarks = zones ?? new Map<string, ZoneMark>();
  if (rows.length === 0) {
    return <p className="text-muted-foreground">No data available.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <div className="rounded-md border">
        <table className="text-sm border-collapse">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-2 py-1.5 text-left font-medium">Rk</th>
              <th className="px-2 py-1.5 text-left font-medium">Team</th>
              <th className="px-2 py-1.5 text-right font-medium">MP</th>
              <th className="px-2 py-1.5 text-right font-medium">GP</th>
              {rows.map((_, i) => (
                <th
                  key={i}
                  className="px-1.5 py-1.5 text-center font-medium min-w-[40px]"
                >
                  {i + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.teamId} className={`border-b ${zoneRowClass(zoneMarks.get(row.teamId))}`.trim()}>
                <td className="px-2 py-1 tabular-nums">
                  {row.rank}
                  <ZoneMarker mark={zoneMarks.get(row.teamId)} labels={zoneLabels} />
                </td>
                <td className="px-2 py-1 font-medium whitespace-nowrap">
                  {row.name}
                  <TranslatedDeductionMark show={row.deducted} />
                </td>
                <td className="px-2 py-1 text-right font-semibold tabular-nums">
                  {formatScore(row.matchPoints)}
                </td>
                <td className="px-2 py-1 text-right tabular-nums">
                  {formatScore(row.gamePoints)}
                </td>
                {row.cells.map((cell, colIdx) => (
                  <td
                    key={colIdx}
                    className={`px-1.5 py-1 text-center tabular-nums text-xs ${
                      cell === null ? "bg-muted" : ""
                    }`}
                  >
                    {cell === null
                      ? "X"
                      : <TeamCrosstableResults results={cell.results} format={(x) => formatTeamCrosstableResult(x, formatScore)} label={t("struckResult")} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ZoneLegend marks={zoneMarks} labels={zoneLabels} />
      <StruckLegend show={teamCrosstableHasStruck(rows)} text={t("struckLegend")} />
      <TranslatedLeagueTableNotes notes={notes} />
    </div>
  );
}
