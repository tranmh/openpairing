import { ReportHeader } from "./report-header";
import { Chess960PositionBlock, Chess960SpChip } from "@/components/chess960/position-block";
import { getVisibleColumns } from "@/lib/reports/layout";
import { isRightAligned, type LayoutColumn } from "@/lib/reports/column-defaults";
import { useTranslations } from "next-intl";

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
  chess960Sp?: number | null;
}

interface TeamMatch {
  homeTeam: { name: string };
  awayTeam: { name: string } | null;
  /** Team leagues (Phase 3): the match's date / venue line (`matchFactsLine`). */
  factsLine?: string | null;
  boardPairings: {
    boardNumber: number;
    whitePlayer: { name: string } | null;
    blackPlayer: { name: string } | null;
    chess960Sp?: number | null;
  }[];
}

interface PairingsReportProps {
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
  /** Resolved SP for TOURNAMENT/ROUND modes — renders the diagram under the header. */
  chess960Sp?: number | null;
  /** GAME mode — per-row SP chips next to the board number. */
  chess960GameMode?: boolean;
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
        : "bye";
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

export function PairingsReport({
  tournament,
  roundNumber,
  pairings,
  teamPairings,
  isTeam,
  columns,
  chess960Sp = null,
  chess960GameMode = false,
}: PairingsReportProps) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const visible = getVisibleColumns(columns ?? null, "pairings");

  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={`${t("roundLabel", { round: roundNumber })} — ${t("pairings")}`}
      />

      {chess960Sp !== null && (
        <div className="mb-4">
          <Chess960PositionBlock sp={chess960Sp} />
        </div>
      )}

      {isTeam ? (
        <div className="space-y-4">
          {teamPairings.map((match, i) => (
            <div key={i}>
              <h3 className="font-semibold text-sm mb-1">
                {match.homeTeam.name} vs{" "}
                {match.awayTeam?.name ?? "BYE"}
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
                        <th className="px-3 py-2 text-center font-medium w-8">vs</th>
                        <th className="px-3 py-2 text-left font-medium">{tc("black")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {match.boardPairings.map((bp) => (
                        <tr key={bp.boardNumber} className="border-b">
                          <td className="px-3 py-2 tabular-nums">
                            {bp.boardNumber}
                            {chess960GameMode && bp.blackPlayer && bp.chess960Sp != null && (
                              <span className="ml-1.5">
                                <Chess960SpChip sp={bp.chess960Sp} />
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">{bp.whitePlayer?.name ?? ""}</td>
                          <td className="px-3 py-2 text-center">-</td>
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
                    className={`px-3 py-2 font-medium ${isRightAligned(col.key) ? "text-right" : "text-left"}`}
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
                      className={`px-3 py-2 ${isRightAligned(col.key) ? "text-right tabular-nums" : ""}`}
                    >
                      {resolveValue(col.key, p)}
                      {col.key === "boardNumber" &&
                        chess960GameMode &&
                        p.blackPlayer &&
                        p.chess960Sp != null && (
                          <span className="ml-1.5">
                            <Chess960SpChip sp={p.chess960Sp} />
                          </span>
                        )}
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
