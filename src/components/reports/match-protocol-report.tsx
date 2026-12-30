import { ReportHeader } from "./report-header";
import { useTranslations } from "next-intl";

export interface BoardData {
  boardNumber: number;
  whitePlayer: string;
  whiteRating: number;
  blackPlayer: string;
  blackRating: number;
}

export interface MatchProtocolData {
  homeTeam: string;
  awayTeam: string;
  boards: BoardData[];
  /** Team leagues (Phase 3): the match's date, venue and original date, already formatted. */
  facts?: { at: string | null; venue: string | null; postponedFrom: string | null } | null;
}

interface MatchProtocolReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  roundNumber: number;
  matches: MatchProtocolData[];
}

export function MatchProtocolReport({
  tournament,
  roundNumber,
  matches,
}: MatchProtocolReportProps) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const tm = useTranslations("matchFacts");
  return (
    <div>
      <div className="print:hidden">
        <ReportHeader
          tournamentName={tournament.name}
          tournamentType={tournament.type}
          dateFrom={tournament.dateFrom}
          dateTo={tournament.dateTo}
          location={tournament.location}
          reportTitle={`${t("matchProtocols")} — ${t("roundLabel", { round: roundNumber })}`}
        />
      </div>

      {matches.length === 0 ? (
        <p className="text-sm text-muted-foreground">No team pairings for this round.</p>
      ) : (
        matches.map((match, idx) => (
          <div key={idx} className="print:break-after-page mb-8 last:mb-0">
            <div className="border rounded-md p-4 print:rounded-none print:border-black">
              <div className="text-center text-sm font-bold mb-1">
                {tournament.name} — Round {roundNumber}
              </div>
              <div className="text-center text-lg font-bold mb-4">
                {match.homeTeam} vs {match.awayTeam}
              </div>
              {match.facts && (match.facts.at || match.facts.venue) && (
                <div className="text-center text-sm mb-4" data-testid="match-protocol-facts">
                  {[match.facts.at, match.facts.venue].filter(Boolean).join(" · ")}
                  {match.facts.postponedFrom && <> · {tm("postponedFrom", { date: match.facts.postponedFrom })}</>}
                </div>
              )}

              <div className="rounded-md border print:border-black">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50 print:bg-transparent">
                      <th className="px-3 py-2 text-left font-medium w-14">{tc("board")}</th>
                      <th className="px-3 py-2 text-left font-medium">{tc("white")}</th>
                      <th className="px-3 py-2 text-right font-medium w-14">{tc("rating")}</th>
                      <th className="px-3 py-2 text-center font-medium w-20">{tc("result")}</th>
                      <th className="px-3 py-2 text-left font-medium">{tc("black")}</th>
                      <th className="px-3 py-2 text-right font-medium w-14">{tc("rating")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {match.boards.map((board) => (
                      <tr key={board.boardNumber} className="border-b">
                        <td className="px-3 py-2 tabular-nums">{board.boardNumber}</td>
                        <td className="px-3 py-2">{board.whitePlayer}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {board.whiteRating > 0 ? board.whiteRating : "—"}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className="inline-block border rounded px-3 py-1 min-w-[60px] print:border-black">&nbsp;</span>
                        </td>
                        <td className="px-3 py-2">{board.blackPlayer}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {board.blackRating > 0 ? board.blackRating : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t font-medium">
                      <td className="px-3 py-2" colSpan={2}>Total</td>
                      <td />
                      <td className="px-3 py-2 text-center">
                        <span className="inline-block border rounded px-3 py-1 min-w-[60px] print:border-black">&nbsp;</span>
                      </td>
                      <td className="px-3 py-2" colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-8 text-sm">
                <div className="border-b border-dashed pt-8 print:border-black">
                  <span className="text-xs text-muted-foreground">{match.homeTeam} captain</span>
                </div>
                <div className="border-b border-dashed pt-8 print:border-black">
                  <span className="text-xs text-muted-foreground">{match.awayTeam} captain</span>
                </div>
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
