import type { PlayerCardData } from "@/lib/reports/types";
import { ReportHeader } from "./report-header";
import { formatResult, formatScore } from "@/lib/reports/format";
import { formatDwzWithIndex } from "@/lib/dwz/format";
import { useTranslations } from "next-intl";
import { formatDateShortMonth } from "@/lib/date-format";

interface PlayerCardsReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  cards: PlayerCardData[];
}

export function PlayerCardsReport({
  tournament,
  cards,
}: PlayerCardsReportProps) {
  const t = useTranslations("reports");
  return (
    <div>
      <ReportHeader
        tournamentName={tournament.name}
        tournamentType={tournament.type}
        dateFrom={tournament.dateFrom}
        dateTo={tournament.dateTo}
        location={tournament.location}
        reportTitle={t("playerCards")}
      />

      {cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">No players found</p>
      ) : (
        cards.map((card, idx) => (
          <div
            key={idx}
            className={idx < cards.length - 1 ? "mt-8 pt-8 border-t" : "mt-8"}
            style={
              idx < cards.length - 1
                ? { pageBreakAfter: "always" }
                : undefined
            }
          >
            {/* Player Header */}
            <div className="mb-4">
              <h3 className="text-lg font-bold">
                <span className="text-muted-foreground mr-2">
                  #{card.startingRank}
                </span>
                {card.title && (
                  <span className="text-muted-foreground mr-1">
                    {card.title}
                  </span>
                )}
                {card.name}
              </h3>
              <div className="grid grid-cols-2 gap-x-8 gap-y-1 mt-2 text-sm">
                <div>
                  <span className="text-muted-foreground">FIDE Rating: </span>
                  <span className="tabular-nums">
                    {card.ratingInternational || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Nat. Rating: </span>
                  <span className="tabular-nums">
                    {formatDwzWithIndex(card.ratingNational, card.dwzIndex)}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">FIDE ID: </span>
                  <span className="tabular-nums">{card.fideId || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Nat. ID: </span>
                  <span className="tabular-nums">
                    {card.nationalId || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Federation: </span>
                  <span>{card.federation || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Club: </span>
                  <span>{card.club || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Birth Date: </span>
                  <span>
                    {card.birthDate ? formatDateShortMonth(card.birthDate) : "—"}
                  </span>
                </div>
              </div>
            </div>

            {/* Round-by-Round Table */}
            {card.rounds.length > 0 && (
              <div className="rounded-md border mb-4">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="px-3 py-2 text-left font-medium w-14">
                        Round
                      </th>
                      <th className="px-3 py-2 text-left font-medium">
                        Opponent
                      </th>
                      <th className="px-3 py-2 text-right font-medium w-14">
                        Rtg
                      </th>
                      <th className="px-3 py-2 text-center font-medium w-14">
                        Color
                      </th>
                      <th className="px-3 py-2 text-center font-medium w-20">
                        Result
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {card.rounds.map((round) => (
                      <tr key={round.roundNumber} className="border-b">
                        <td className="px-3 py-2 tabular-nums">
                          {round.roundNumber}
                        </td>
                        <td className="px-3 py-2">
                          {round.opponentName ?? "—"}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {round.opponentRating ?? "—"}
                        </td>
                        <td className="px-3 py-2 text-center">
                          {round.color ?? "—"}
                        </td>
                        <td className="px-3 py-2 text-center">
                          {formatResult(round.result)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Summary */}
            <div className="text-sm space-y-1">
              <div>
                <span className="font-medium">Score: </span>
                <span className="tabular-nums">
                  {formatScore(card.totalScore)} / {card.gameCount}
                </span>
              </div>
              <div>
                <span className="font-medium">Performance Rating: </span>
                <span className="tabular-nums">{card.performanceRating}</span>
              </div>
            </div>

            {/* Norm Status */}
            {card.norms && card.norms.length > 0 && (
              <div className="mt-2 text-sm">
                <span className="font-medium">Norms: </span>
                {card.norms.map((norm) => (
                  <span key={norm.normType} className="mr-3">
                    {norm.achieved ? (
                      <span className="text-green-600">
                        {"\u2713"} {norm.normType} Achieved
                      </span>
                    ) : (
                      <span className="text-muted-foreground">
                        {"\u2717"} {norm.normType}
                      </span>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
