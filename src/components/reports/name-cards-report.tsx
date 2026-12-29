import { ReportHeader } from "./report-header";
import { formatDwzWithIndex } from "@/lib/dwz/format";
import { useTranslations } from "next-intl";

export interface NameCardData {
  name: string;
  title: string | null;
  ratingInternational: number;
  ratingNational: number;
  dwzIndex: number | null;
  federation: string | null;
  club: string | null;
  startingRank: number;
  boardNumber?: number | null;
}

interface NameCardsReportProps {
  tournament: {
    name: string;
    type: string;
    dateFrom: Date | null;
    dateTo: Date | null;
    location: string | null;
  };
  cards: NameCardData[];
}

export function NameCardsReport({ tournament, cards }: NameCardsReportProps) {
  const t = useTranslations("reports");
  return (
    <div>
      <div className="print:hidden">
        <ReportHeader
          tournamentName={tournament.name}
          tournamentType={tournament.type}
          dateFrom={tournament.dateFrom}
          dateTo={tournament.dateTo}
          location={tournament.location}
          reportTitle={t("nameCards")}
        />
      </div>

      {cards.length === 0 ? (
        <p className="text-sm text-muted-foreground">No players found</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 print:gap-0">
          {cards.map((card, idx) => (
            <div
              key={idx}
              className="border rounded-md p-6 flex flex-col items-center justify-center text-center print:border-dashed print:rounded-none print:min-h-[13cm] print:break-inside-avoid"
            >
              <div className="text-sm text-muted-foreground mb-1">
                #{card.startingRank}
                {card.boardNumber != null && ` | Board ${card.boardNumber}`}
              </div>
              {card.title && (
                <div className="text-sm font-medium text-muted-foreground mb-1">
                  {card.title}
                </div>
              )}
              <div className="text-2xl font-bold mb-2">{card.name}</div>
              <div className="text-sm space-y-0.5">
                {(card.ratingInternational > 0 || card.ratingNational > 0) && (
                  <div className="tabular-nums">
                    {card.ratingInternational > 0 && `FIDE ${card.ratingInternational}`}
                    {card.ratingInternational > 0 && card.ratingNational > 0 && " / "}
                    {card.ratingNational > 0 &&
                      `Nat. ${formatDwzWithIndex(card.ratingNational, card.dwzIndex)}`}
                  </div>
                )}
                {card.federation && <div>{card.federation}</div>}
                {card.club && <div>{card.club}</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
