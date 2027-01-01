import { ReportHeader } from "./report-header";
import type { LocaleFormat } from "@/lib/locale-format";
import { getPlayerListVisibleColumns } from "@/lib/reports/layout";
import type { PlayerListOptionalColumns } from "@/lib/reports/player-list-extras";
import { isRightAligned } from "@/lib/reports/column-defaults";
import type { LayoutColumn } from "@/lib/reports/column-defaults";
import { formatDwzWithIndex } from "@/lib/dwz/format";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";

interface PlayerRow {
  id: string;
  startingRank: number;
  name: string;
  title: string | null;
  rating: number;
  fideId: string | null;
  federation: string | null;
  club: string | null;
  ratingNational?: number;
  ratingInternational?: number;
  dwzIndex?: number | null;
  nationalId?: string | null;
  birthDate?: Date | null;
  sex?: string | null;
  kFactor?: number | null;
  group?: string | null;
  clubNumber?: number | null;
  // Optional columns (src/lib/reports/player-list-extras.ts).
  ageClass?: string | null;
  publicRemark?: string | null;
}

interface AlphabeticalReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  players: PlayerRow[];
  columns?: LayoutColumn[] | null;
  /** Which optional columns show without a saved layout. */
  optionalColumns?: PlayerListOptionalColumns;
}

function resolveValue(key: string, player: PlayerRow, format: LocaleFormat): string {
  switch (key) {
    case "startingRank":
      return String(player.startingRank);
    case "name":
      return player.name;
    case "title":
      return player.title ?? "";
    case "rating":
      return String(player.rating);
    case "fideId":
      return player.fideId ?? "";
    case "federation":
      return player.federation ?? "";
    case "club":
      return player.club ?? "";
    case "ratingNational":
      return formatDwzWithIndex(player.ratingNational, player.dwzIndex, "");
    case "ratingInternational":
      return player.ratingInternational ? String(player.ratingInternational) : "";
    case "nationalId":
      return player.nationalId ?? "";
    case "birthDate":
      return player.birthDate
        ? format.day(player.birthDate)
        : "";
    case "sex":
      return player.sex ?? "";
    case "kFactor":
      return player.kFactor != null ? String(player.kFactor) : "";
    case "group":
      return player.group ?? "";
    case "clubNumber":
      return player.clubNumber != null ? String(player.clubNumber) : "";
    case "ageClass":
      return player.ageClass ?? "";
    case "publicRemark":
      return player.publicRemark ?? "";
    default:
      return "";
  }
}

export function AlphabeticalReport({
  tournament,
  players,
  columns,
  optionalColumns,
}: AlphabeticalReportProps) {
  const t = useTranslations("reports");
  const format = useFormat();
  const sorted = [...players].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
  const visibleColumns = getPlayerListVisibleColumns(columns ?? null, "alphabetical", optionalColumns);

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={t("alphabeticalList")}
      />
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50">
              {visibleColumns.map((col) => (
                <th
                  key={col.key}
                  className={`px-3 py-2 font-medium ${isRightAligned(col.key) ? "text-right" : "text-left"}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((p) => (
              <tr key={p.id} className="border-b">
                {visibleColumns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-3 py-2 ${isRightAligned(col.key) ? "text-right tabular-nums" : ""} ${col.key === "name" ? "font-medium" : ""}`}
                  >
                    {resolveValue(col.key, p, format)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground mt-2">
        {sorted.length} players
      </p>
    </div>
  );
}
