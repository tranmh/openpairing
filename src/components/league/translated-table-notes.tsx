/**
 * The league footnotes and the row mark with their own translator — for the
 * report components that already translate with `useTranslations` (the
 * crosstables, the progress tables, the prize list; Phase 2b review finding
 * 12). An async server component renders `LeagueTableNotes` / `DeductionMark`
 * with `getTranslations` instead.
 */
import { useTranslations } from "next-intl";
import type { LeagueTableNote } from "@/lib/league/table-notes";
import { DeductionMark, LeagueTableNotes } from "./table-notes";

export function TranslatedLeagueTableNotes({ notes }: { notes: readonly LeagueTableNote[] | undefined }) {
  const tn = useTranslations("league.notes");
  if (!notes || notes.length === 0) return null;
  return <LeagueTableNotes notes={notes} title={tn("title")} text={(note) => tn(note.key, note.params)} />;
}

export function TranslatedDeductionMark({ show }: { show: boolean | undefined }) {
  const tn = useTranslations("league.notes");
  return <DeductionMark show={show === true} label={tn("markLabel")} />;
}
