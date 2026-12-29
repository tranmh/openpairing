import type { ReactNode } from "react";
import { ReportHeader } from "./report-header";
import { formatScore } from "@/lib/reports/format";
import { getVisibleColumns } from "@/lib/reports/layout";
import { isRightAligned, type LayoutColumn } from "@/lib/reports/column-defaults";
import type { StandingsResult, StandingsRow } from "@/lib/tiebreak/types";
import type { TeamStandingsResult } from "@/lib/tiebreak/team-types";
import { useTranslations } from "next-intl";
import type { ZoneMark } from "@/lib/league/zones";
import { ZoneLegend, ZoneMarker, zoneLabelsFrom, zoneRowClass, type ZoneLabels } from "@/components/league/zone-marker";

interface Standings2ColReportProps {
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
  /** A league division's zones by team id (`reportTableZones`); absent: none. */
  zones?: Map<string, ZoneMark>;
}

function resolveValue(key: string, row: StandingsRow): ReactNode {
  switch (key) {
    case "rank":
      return row.rank;
    case "name":
      return row.name;
    case "rating":
      return row.rating;
    case "score":
      return formatScore(row.score);
    default:
      return "";
  }
}

export function Standings2ColReport({
  tournament,
  roundNumber,
  standings,
  teamStandings,
  isTeam,
  columns,
  zones,
}: Standings2ColReportProps) {
  const t = useTranslations("reports");
  const zoneLabels = zoneLabelsFrom(useTranslations("league"));
  const visible = getVisibleColumns(columns ?? null, "standings-2col");

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={`${t("standings2Col")} — ${t("roundLabel", { round: roundNumber })}`}
      />

      {isTeam && teamStandings ? (
        <>
          <TeamStandings2Col rows={teamStandings.rows} zones={zones ?? new Map()} labels={zoneLabels} />
          <ZoneLegend marks={zones ?? new Map()} labels={zoneLabels} />
        </>
      ) : standings ? (
        <IndividualStandings2Col rows={standings.rows} visible={visible} />
      ) : (
        <p className="text-muted-foreground">No standings available.</p>
      )}
    </div>
  );
}

function HalfTable({
  rows,
  visible,
}: {
  rows: StandingsRow[];
  visible: LayoutColumn[];
}) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b bg-muted/50">
            {visible.map((col) => (
              <th
                key={col.key}
                className={`px-2 py-1.5 font-medium ${isRightAligned(col.key) ? "text-right" : "text-left"}`}
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.playerId} className="border-b">
              {visible.map((col) => (
                <td
                  key={col.key}
                  className={`px-2 py-1 ${isRightAligned(col.key) ? "text-right tabular-nums" : ""} ${col.key === "name" ? "font-medium truncate max-w-[160px]" : ""} ${col.key === "score" ? "font-semibold tabular-nums" : ""}`}
                >
                  {resolveValue(col.key, row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function IndividualStandings2Col({
  rows,
  visible,
}: {
  rows: StandingsResult["rows"];
  visible: LayoutColumn[];
}) {
  const mid = Math.ceil(rows.length / 2);
  const leftRows = rows.slice(0, mid);
  const rightRows = rows.slice(mid);

  return (
    <div className="grid grid-cols-2 gap-4">
      <HalfTable rows={leftRows} visible={visible} />
      <HalfTable rows={rightRows} visible={visible} />
    </div>
  );
}

function TeamStandings2Col({
  rows,
  zones,
  labels,
}: {
  rows: TeamStandingsResult["rows"];
  zones: Map<string, ZoneMark>;
  labels: ZoneLabels;
}) {
  const mid = Math.ceil(rows.length / 2);
  const leftRows = rows.slice(0, mid);
  const rightRows = rows.slice(mid);

  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-2 py-1.5 text-left font-medium">Rk</th>
              <th className="px-2 py-1.5 text-left font-medium">Team</th>
              <th className="px-2 py-1.5 text-right font-medium">MP</th>
              <th className="px-2 py-1.5 text-right font-medium">GP</th>
            </tr>
          </thead>
          <tbody>
            {leftRows.map((row) => (
              <tr key={row.teamId} className={`border-b ${zoneRowClass(zones.get(row.teamId))}`.trim()}>
                <td className="px-2 py-1 tabular-nums">
                  {row.rank}
                  <ZoneMarker mark={zones.get(row.teamId)} labels={labels} />
                </td>
                <td className="px-2 py-1 font-medium truncate max-w-[160px]">
                  {row.name}
                </td>
                <td className="px-2 py-1 text-right font-semibold tabular-nums">
                  {formatScore(row.matchPoints)}
                </td>
                <td className="px-2 py-1 text-right tabular-nums">
                  {formatScore(row.gamePoints)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              <th className="px-2 py-1.5 text-left font-medium">Rk</th>
              <th className="px-2 py-1.5 text-left font-medium">Team</th>
              <th className="px-2 py-1.5 text-right font-medium">MP</th>
              <th className="px-2 py-1.5 text-right font-medium">GP</th>
            </tr>
          </thead>
          <tbody>
            {rightRows.map((row) => (
              <tr key={row.teamId} className={`border-b ${zoneRowClass(zones.get(row.teamId))}`.trim()}>
                <td className="px-2 py-1 tabular-nums">
                  {row.rank}
                  <ZoneMarker mark={zones.get(row.teamId)} labels={labels} />
                </td>
                <td className="px-2 py-1 font-medium truncate max-w-[160px]">
                  {row.name}
                </td>
                <td className="px-2 py-1 text-right font-semibold tabular-nums">
                  {formatScore(row.matchPoints)}
                </td>
                <td className="px-2 py-1 text-right tabular-nums">
                  {formatScore(row.gamePoints)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
