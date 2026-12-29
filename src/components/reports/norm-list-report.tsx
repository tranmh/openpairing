import type { ReactNode } from "react";
import { ReportHeader } from "./report-header";
import { getVisibleColumns } from "@/lib/reports/layout";
import { isRightAligned, type LayoutColumn } from "@/lib/reports/column-defaults";
import type { PlayerNormEligibility } from "@/lib/fide/title-norm";
import { useTranslations } from "next-intl";

interface NormListReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  eligibilities: PlayerNormEligibility[];
  columns?: LayoutColumn[] | null;
}

const NORM_COLUMNS = ["GM", "IM", "WGM", "WIM"] as const;

function normSymbol(
  norms: PlayerNormEligibility["norms"],
  normType: string,
): string {
  const norm = norms.find((n) => n.normType === normType);
  if (!norm) return "\u2014"; // — not applicable
  return norm.achieved ? "\u2713" : "\u2717"; // checkmark or x
}

function resolveValue(key: string, e: PlayerNormEligibility): ReactNode {
  switch (key) {
    case "name":
      return e.playerName;
    case "ratingInternational":
      return e.fideRating || "";
    case "title":
      return "";
    case "federation":
      return "";
    case "gamesPlayed":
      return e.gameCount > 0 ? e.gameCount : "";
    case "score":
      return e.score % 1 === 0 ? e.score.toFixed(0) : e.score.toFixed(1);
    case "performanceRating":
      return e.norms.length > 0 ? e.norms[0].performanceRating : "";
    case "normType": {
      const achieved = e.norms.filter((n) => n.achieved);
      return achieved.length > 0
        ? achieved.map((n) => n.normType).join(", ")
        : "\u2014";
    }
    case "achieved":
      return e.norms.some((n) => n.achieved) ? "\u2713" : "\u2717";
    default:
      return "";
  }
}

export function NormListReport({
  tournament,
  eligibilities,
  columns,
}: NormListReportProps) {
  const t = useTranslations("reports");
  const achievers = eligibilities.filter((e) =>
    e.norms.some((n) => n.achieved),
  );

  const visible = getVisibleColumns(columns ?? null, "norm-list");

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={t("normList")}
      />
      {achievers.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No players achieved a norm
        </p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-3 py-2 text-left font-medium w-10">#</th>
                  {visible.map((col) => (
                    <th
                      key={col.key}
                      className={`px-3 py-2 font-medium ${isRightAligned(col.key) ? "text-right" : "text-left"}`}
                    >
                      {col.label}
                    </th>
                  ))}
                  {NORM_COLUMNS.map((col) => (
                    <th
                      key={col}
                      className="px-3 py-2 text-center font-medium w-12"
                    >
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {eligibilities.map((e, i) => {
                  const hasNorm = e.norms.some((n) => n.achieved);

                  return (
                    <tr
                      key={e.playerId}
                      className={`border-b ${hasNorm ? "font-bold" : ""}`}
                    >
                      <td className="px-3 py-2 tabular-nums">{i + 1}</td>
                      {visible.map((col) => (
                        <td
                          key={col.key}
                          className={`px-3 py-2 ${isRightAligned(col.key) ? "text-right tabular-nums" : ""}`}
                        >
                          {resolveValue(col.key, e)}
                        </td>
                      ))}
                      {NORM_COLUMNS.map((col) => (
                        <td key={col} className="px-3 py-2 text-center">
                          {normSymbol(e.norms, col)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            {achievers.length} player{achievers.length !== 1 ? "s" : ""}{" "}
            achieved a norm
          </p>
        </>
      )}
    </div>
  );
}
