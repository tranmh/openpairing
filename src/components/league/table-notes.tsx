/**
 * The footnotes under a league division's table (Phase 2b): point deductions,
 * the SVW § 15 (6) deduction, withdrawn teams ranked last
 * (`leagueTableNotes`, src/lib/league/table-notes.ts). Shared by the
 * dashboard, public and kiosk standings. No hooks: the caller passes the
 * translated text of each note (server and client components alike).
 */
import type { LeagueTableNote } from "@/lib/league/table-notes";

export function DeductionMark({ show, label }: { show: boolean; label: string }) {
  if (!show) return null;
  return (
    <sup className="ml-0.5 text-muted-foreground" title={label} data-testid="deduction-mark">
      <span aria-hidden="true">*</span>
      <span className="sr-only">{label}</span>
    </sup>
  );
}

export function LeagueTableNotes({
  notes,
  title,
  text,
}: {
  notes: readonly LeagueTableNote[];
  title: string;
  text: (note: LeagueTableNote) => string;
}) {
  if (notes.length === 0) return null;
  return (
    <div className="mt-2 px-3 pb-2 text-xs text-muted-foreground" data-testid="league-table-notes">
      <p className="font-medium">{title}</p>
      <ul className="list-inside list-['*_']">
        {notes.map((note, i) => (
          <li key={i} data-note={note.key}>
            {text(note)}
          </li>
        ))}
      </ul>
    </div>
  );
}
