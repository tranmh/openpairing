import { ReportHeader } from "./report-header";
import { useTranslations } from "next-intl";

export interface GameProtocolData {
  boardNumber: number;
  whitePlayer: string;
  whiteRating: number;
  whiteFederation: string | null;
  blackPlayer: string;
  blackRating: number;
  blackFederation: string | null;
}

interface GameProtocolReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  roundNumber: number;
  pairings: GameProtocolData[];
}

const MOVE_ROWS = 40;

export function GameProtocolReport({
  tournament,
  roundNumber,
  pairings,
}: GameProtocolReportProps) {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  return (
    <div>
      <div className="print:hidden">
        <ReportHeader
          tournamentName={tournament.name}
          tournamentType={tournament.type}
          dateFrom={tournament.dateFrom}
          dateTo={tournament.dateTo}
          location={tournament.location}
          reportTitle={`${t("gameProtocols")} — ${t("roundLabel", { round: roundNumber })}`}
        />
      </div>

      {pairings.length === 0 ? (
        <p className="text-sm text-muted-foreground">No pairings for this round.</p>
      ) : (
        pairings.map((pairing, idx) => (
          <div key={idx} className="print:break-after-page mb-8 last:mb-0">
            <div className="border rounded-md p-4 print:rounded-none print:border-black">
              <div className="text-center text-sm font-bold mb-2">
                {tournament.name} — Round {roundNumber}, Board {pairing.boardNumber}
              </div>

              <div className="grid grid-cols-2 gap-4 mb-4">
                <div className="border rounded p-3 print:border-black">
                  <div className="text-xs text-muted-foreground mb-1">{tc("white")}</div>
                  <div className="font-bold">{pairing.whitePlayer}</div>
                  <div className="text-sm tabular-nums">
                    {pairing.whiteRating > 0 ? pairing.whiteRating : "—"}
                    {pairing.whiteFederation && ` (${pairing.whiteFederation})`}
                  </div>
                </div>
                <div className="border rounded p-3 print:border-black">
                  <div className="text-xs text-muted-foreground mb-1">{tc("black")}</div>
                  <div className="font-bold">{pairing.blackPlayer}</div>
                  <div className="text-sm tabular-nums">
                    {pairing.blackRating > 0 ? pairing.blackRating : "—"}
                    {pairing.blackFederation && ` (${pairing.blackFederation})`}
                  </div>
                </div>
              </div>

              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr>
                    <th className="border px-1 py-0.5 w-8 print:border-black">#</th>
                    <th className="border px-1 py-0.5 print:border-black">{tc("white")}</th>
                    <th className="border px-1 py-0.5 print:border-black">{tc("black")}</th>
                    <th className="border px-1 py-0.5 w-8 print:border-black">#</th>
                    <th className="border px-1 py-0.5 print:border-black">{tc("white")}</th>
                    <th className="border px-1 py-0.5 print:border-black">{tc("black")}</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: MOVE_ROWS }, (_, i) => (
                    <tr key={i}>
                      <td className="border px-1 py-0.5 text-center tabular-nums print:border-black">{i + 1}</td>
                      <td className="border px-1 py-1.5 print:border-black">&nbsp;</td>
                      <td className="border px-1 py-1.5 print:border-black">&nbsp;</td>
                      <td className="border px-1 py-0.5 text-center tabular-nums print:border-black">{i + MOVE_ROWS + 1}</td>
                      <td className="border px-1 py-1.5 print:border-black">&nbsp;</td>
                      <td className="border px-1 py-1.5 print:border-black">&nbsp;</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-4 grid grid-cols-3 gap-4 text-sm">
                <div className="border-b border-dashed pt-8 print:border-black">
                  <span className="text-xs text-muted-foreground">White signature</span>
                </div>
                <div className="text-center pt-4">
                  <div className="text-xs text-muted-foreground mb-1">Result</div>
                  <div className="border rounded px-4 py-2 inline-block min-w-[80px] print:border-black">&nbsp;</div>
                </div>
                <div className="border-b border-dashed pt-8 print:border-black">
                  <span className="text-xs text-muted-foreground">Black signature</span>
                </div>
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
