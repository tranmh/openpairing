import { ReportHeader } from "./report-header";
import { formatPairingResult, formatResult } from "@/lib/reports/format";
import { getVisibleColumns } from "@/lib/reports/layout";
import { isRightAligned, type LayoutColumn } from "@/lib/reports/column-defaults";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";

interface IndividualPairing {
  boardNumber: number;
  whitePlayer: {
    name: string;
    startingRank: number;
    title?: string | null;
    federation?: string | null;
    ratingInternational?: number;
  } | null;
  blackPlayer: {
    name: string;
    startingRank: number;
    title?: string | null;
    federation?: string | null;
    ratingInternational?: number;
  } | null;
  result: string;
  /** The single games of a Swiss encounter. */
  encounterResults?: unknown;
}

interface TeamMatch {
  homeTeam: { name: string };
  awayTeam: { name: string } | null;
  /** Team leagues (Phase 3): the match's date / venue line (`matchFactsLine`). */
  factsLine?: string | null;
  homeScore: number;
  awayScore: number;
  boardPairings: {
    boardNumber: number;
    whitePlayer: { name: string } | null;
    blackPlayer: { name: string } | null;
    result: string;
  }[];
}

interface ResultsReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  roundNumber: number;
  pairings: IndividualPairing[];
  teamPairings: TeamMatch[];
  isTeam: boolean;
  columns?: LayoutColumn[] | null;
}

function resolveValue(key: string, p: IndividualPairing): string {
  switch (key) {
    case "boardNumber":
      return String(p.boardNumber);
    case "whiteName":
      return p.whitePlayer
        ? `${p.whitePlayer.startingRank}. ${p.whitePlayer.name}`
        : "";
    case "blackName":
      return p.blackPlayer
        ? `${p.blackPlayer.startingRank}. ${p.blackPlayer.name}`
        : p.result !== "NOT_PLAYED"
          ? "bye"
          : "";
    case "result":
      return formatPairingResult(p);
    case "whiteRating":
      return p.whitePlayer?.ratingInternational
        ? String(p.whitePlayer.ratingInternational)
        : "";
    case "blackRating":
      return p.blackPlayer?.ratingInternational
        ? String(p.blackPlayer.ratingInternational)
        : "";
    case "whiteTitle":
      return p.whitePlayer?.title ?? "";
    case "blackTitle":
      return p.blackPlayer?.title ?? "";
    case "whiteFed":
      return p.whitePlayer?.federation ?? "";
    case "blackFed":
      return p.blackPlayer?.federation ?? "";
    default:
      return "";
  }
}

export function ResultsReport({
  tournament,
  roundNumber,
  pairings,
  teamPairings,
  isTeam,
  columns,
}: ResultsReportProps) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const format = useFormat();
  const visible = getVisibleColumns(columns ?? null, "results");

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={`${t("roundLabel", { round: roundNumber })} — ${t("results")}`}
      />

      {isTeam ? (
        <div className="space-y-4">
          {teamPairings.map((match, i) => (
            <div key={i}>
              <h3 className="font-semibold text-sm mb-1">
                {match.homeTeam.name}{" "}
                {match.awayTeam
                  ? `${format.score(match.homeScore)} - ${format.score(match.awayScore)} ${match.awayTeam.name}`
                  : "bye"}
              </h3>
              {match.awayTeam && match.factsLine && (
                <p className="text-xs text-muted-foreground mb-1" data-testid="report-match-facts">
                  {match.factsLine}
                </p>
              )}
              {match.awayTeam && (
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50">
                        <th className="px-3 py-2 text-left font-medium w-12">{tc("board")}</th>
                        <th className="px-3 py-2 text-left font-medium">{tc("white")}</th>
                        <th className="px-3 py-2 text-center font-medium w-24">{tc("result")}</th>
                        <th className="px-3 py-2 text-left font-medium">{tc("black")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {match.boardPairings.map((bp) => (
                        <tr key={bp.boardNumber} className="border-b">
                          <td className="px-3 py-2 tabular-nums">{bp.boardNumber}</td>
                          <td className="px-3 py-2">{bp.whitePlayer?.name ?? ""}</td>
                          <td className="px-3 py-2 text-center tabular-nums">
                            {formatResult(bp.result)}
                          </td>
                          <td className="px-3 py-2">{bp.blackPlayer?.name ?? ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                {visible.map((col) => (
                  <th
                    key={col.key}
                    className={`px-3 py-2 font-medium ${col.key === "result" ? "text-center" : isRightAligned(col.key) ? "text-right" : "text-left"}`}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pairings.map((p) => (
                <tr key={p.boardNumber} className="border-b">
                  {visible.map((col) => (
                    <td
                      key={col.key}
                      className={`px-3 py-2 ${col.key === "result" ? "text-center tabular-nums" : isRightAligned(col.key) ? "text-right tabular-nums" : ""}`}
                    >
                      {resolveValue(col.key, p)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
