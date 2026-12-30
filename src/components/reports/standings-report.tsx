import { TiebreakLabel } from "@/components/tournament/tiebreak-label";
import type { ReactNode } from "react";
import type { LocaleFormat } from "@/lib/locale-format";
import { ReportHeader } from "./report-header";
import { getVisibleColumns } from "@/lib/reports/layout";
import { isRightAligned, type LayoutColumn } from "@/lib/reports/column-defaults";
import type { StandingsResult, StandingsRow } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import type { ZoneMark } from "@/lib/league/zones";
import { rowHasDeduction, type LeagueTableNote } from "@/lib/league/table-notes";
import { ZoneLegend, ZoneMarker, zoneLabelsFrom, zoneRowClass, type ZoneLabels } from "@/components/league/zone-marker";
import { TranslatedDeductionMark, TranslatedLeagueTableNotes } from "@/components/league/translated-table-notes";

interface StandingsReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  roundNumber: number;
  standings: StandingsResult | null;
  teamStandings: TeamStandingsResult | null;
  isTeam: boolean;
  columns?: LayoutColumn[] | null;
  /**
   * Team leagues: the promotion / relegation marks of a division's table by
   * team id (`showsDivisionZones` + `divisionZones`, as the dashboard
   * standings); absent or empty: no zones.
   */
  zones?: Map<string, ZoneMark>;
  /** Team leagues: the table's footnotes (`loadLeagueTableNotes`; deductions, withdrawn last, unconfirmed results). */
  teamNotes?: readonly LeagueTableNote[];
}

function resolveValue(key: string, row: StandingsRow, format: LocaleFormat): ReactNode {
  switch (key) {
    case "rank":
      return row.rank;
    case "name":
      return row.name;
    case "rating":
      return row.rating;
    case "score":
      return format.score(row.score);
    default:
      return "";
  }
}

export function StandingsReport({
  tournament,
  roundNumber,
  standings,
  teamStandings,
  isTeam,
  columns,
  zones,
  teamNotes,
}: StandingsReportProps) {
  const t = useTranslations("reports");
  const tStandings = useTranslations("standings");
  const tl = useTranslations("league");
  const format = useFormat();
  const visible = getVisibleColumns(columns ?? null, "standings");
  const zoneLabels: ZoneLabels = zoneLabelsFrom(tl);
  const zoneMarks = zones ?? new Map<string, ZoneMark>();

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={`${t("standingsReport")} — ${t("roundLabel", { round: roundNumber })}`}
      />

      {isTeam && teamStandings ? (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-3 py-2 text-left font-medium w-12">{tStandings("rank")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("progressColTeam")}</th>
                <th className="px-3 py-2 text-right font-medium w-16">{tStandings("avgRtg")}</th>
                <th className="px-3 py-2 text-right font-medium w-12">{tStandings("mp")}</th>
                <th className="px-3 py-2 text-right font-medium w-12">{tStandings("gp")}</th>
                {teamStandings.tiebreakColumns.map((col) => (
                  <th
                    key={col.type}
                    className="px-3 py-2 text-right font-medium"
                  >
                    <TiebreakLabel column={col} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {teamStandings.rows.map((row) => (
                <tr key={row.teamId} className={`border-b ${zoneRowClass(zoneMarks.get(row.teamId))}`.trim()}>
                  <td className="px-3 py-2 tabular-nums">
                    {row.rank}
                    <ZoneMarker mark={zoneMarks.get(row.teamId)} labels={zoneLabels} />
                  </td>
                  <td className="px-3 py-2 font-medium">
                    {row.name}
                    <TranslatedDeductionMark show={teamNotes !== undefined && rowHasDeduction(row)} />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {row.averageRating}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {format.score(row.matchPoints)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {format.score(row.gamePoints)}
                  </td>
                  {row.tiebreaks.map((tb, i) => (
                    <td key={i} className="px-3 py-2 text-right tabular-nums">
                      {format.tiebreak(tb.value)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <ZoneLegend marks={zoneMarks} labels={zoneLabels} />
          <TranslatedLeagueTableNotes notes={teamNotes} />
        </div>
      ) : standings ? (
        <>
          {standings.droppedTiebreaks && standings.droppedTiebreaks.length > 0 && (
            <div
              role="status"
              className="mb-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
            >
              {tStandings("tiebreakDroppedUnratedPresent")}
            </div>
          )}
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                {visible.map((col) => (
                  <th
                    key={col.key}
                    className={`px-3 py-2 font-medium ${isRightAligned(col.key) ? "text-right" : "text-left"}`}
                  >
                    {col.label}
                  </th>
                ))}
                {standings.tiebreakColumns.map((col) => (
                  <th
                    key={col.type}
                    className="px-3 py-2 text-right font-medium"
                  >
                    <TiebreakLabel column={col} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {standings.rows.map((row) => (
                <tr key={row.playerId} className="border-b">
                  {visible.map((col) => (
                    <td
                      key={col.key}
                      className={`px-3 py-2 ${isRightAligned(col.key) ? "text-right tabular-nums" : ""} ${col.key === "name" ? "font-medium" : ""} ${col.key === "score" ? "font-semibold tabular-nums" : ""}`}
                    >
                      {resolveValue(col.key, row, format)}
                    </td>
                  ))}
                  {row.tiebreaks.map((tb, i) => (
                    <td key={i} className="px-3 py-2 text-right tabular-nums">
                      {format.tiebreak(tb.value)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      ) : (
        <p className="text-muted-foreground">No standings available.</p>
      )}
    </div>
  );
}
