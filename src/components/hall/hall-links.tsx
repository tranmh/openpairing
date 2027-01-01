import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { IdCard, MonitorUp, Printer, Scissors } from "lucide-react";

/**
 * "Print pairings" / "Print standings" and the projector view of a
 * tournament's dashboard pages, each in a window of its own
 * (docs/plans/hall-print-and-projector.md).
 */
export async function HallLinks({
  tournamentId,
  view,
  round,
  category,
  projector = false,
  match = false,
}: {
  tournamentId: string;
  view: "pairings" | "standings";
  round?: number;
  category?: string;
  projector?: boolean;
  /** A 1-against-1 match: also its sheet with every game. */
  match?: boolean;
}) {
  const t = await getTranslations("hall");
  const query = new URLSearchParams({ view, ...(round ? { round: String(round) } : {}), ...(category ? { category } : {}) });
  return (
    <span className="flex flex-wrap gap-2 print:hidden">
      <a className="bg-btn ghost sm" href={`/print/${tournamentId}?${query}`} target="_blank" rel="noopener" data-testid={`print-${view}`}>
        <Printer size={14} aria-hidden="true" /> {t(view === "pairings" ? "printPairings" : "printStandings")}
      </a>
      {match && (
        <a className="bg-btn ghost sm" href={`/print/${tournamentId}?view=match`} target="_blank" rel="noopener" data-testid="print-match">
          <Printer size={14} aria-hidden="true" /> {t("matchSheet")}
        </a>
      )}
      {view === "pairings" && (
        <a className="bg-btn ghost sm" href={`/print/${tournamentId}?${new URLSearchParams({ ...Object.fromEntries(query), view: "slips" })}`} target="_blank" rel="noopener" data-testid="print-slips">
          <Scissors size={14} aria-hidden="true" /> {t("printSlips")}
        </a>
      )}
      {view === "pairings" && (
        <Link className="bg-btn ghost sm" href={`/tournaments/${tournamentId}/cards`} data-testid="print-cards">
          <IdCard size={14} aria-hidden="true" /> {(await getTranslations("cards"))("title")}
        </Link>
      )}
      {projector && (
        <a className="bg-btn ghost sm" href={`/projector/${tournamentId}`} target="_blank" rel="noopener" data-testid="open-projector">
          <MonitorUp size={14} aria-hidden="true" /> {t("projector")}
        </a>
      )}
    </span>
  );
}
