import { useTranslations } from "next-intl";
import type { LeagueReportNote } from "@/lib/reports/league-reports";

/**
 * The footnotes of the league reports (top scorers, team season sheets): the
 * counting rules of the player statistics and the facts behind them
 * (`leagueReportNotes`). Printed with the report: the numbers must never
 * leave without the rules they were counted by.
 */
export function LeagueReportNotes({ notes }: { notes: readonly LeagueReportNote[] }) {
  const t = useTranslations("reports");
  const tn = useTranslations("league.notes");
  if (notes.length === 0) return null;
  return (
    <div className="mt-4 text-xs text-muted-foreground" data-testid="league-report-notes">
      <p className="font-medium">{tn("title")}</p>
      <ul className="list-inside list-['*_']">
        {notes.map((note, i) => (
          <li key={i} data-note={note.key}>
            {note.ns === "league.notes" ? tn(note.key, note.params) : t(note.key, note.params)}
          </li>
        ))}
      </ul>
    </div>
  );
}
