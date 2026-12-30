import { getTranslations } from "next-intl/server";
import { MonitorUp, Printer } from "lucide-react";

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
}: {
  tournamentId: string;
  view: "pairings" | "standings";
  round?: number;
  category?: string;
  projector?: boolean;
}) {
  const t = await getTranslations("hall");
  const query = new URLSearchParams({ view, ...(round ? { round: String(round) } : {}), ...(category ? { category } : {}) });
  return (
    <span className="flex flex-wrap gap-2 print:hidden">
      <a className="bg-btn ghost sm" href={`/print/${tournamentId}?${query}`} target="_blank" rel="noopener" data-testid={`print-${view}`}>
        <Printer size={14} aria-hidden="true" /> {t(view === "pairings" ? "printPairings" : "printStandings")}
      </a>
      {projector && (
        <a className="bg-btn ghost sm" href={`/projector/${tournamentId}`} target="_blank" rel="noopener" data-testid="open-projector">
          <MonitorUp size={14} aria-hidden="true" /> {t("projector")}
        </a>
      )}
    </span>
  );
}
