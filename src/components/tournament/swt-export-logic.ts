/**
 * Pure decisions of the "Export SWT" dialog (swt-export-button.tsx): which
 * check notes it shows. Pinned by __tests__/swt-export-api.test.ts.
 */
// Type-only: the builder itself stays out of the client bundle.
import type { SwtExportNote, SwtExportNoteCode } from "@/lib/export/swt-export";

/**
 * The note codes the dialog shows, in display order. `UNPROVEN_FIELDS` is in
 * every answer (bytes of unproven meaning kept from the template): it is what
 * makes the export experimental, so the dialog's experimental sentence covers
 * it instead of a warning that would always be there.
 */
export const SWT_DISPLAYED_NOTE_CODES = [
  "TEXT_TRUNCATED",
  "TEXT_FOLDED",
  "NOT_REPRESENTABLE",
  "INFERRED_ENCODING",
] as const satisfies readonly SwtExportNoteCode[];

export type SwtDisplayedNoteCode = (typeof SWT_DISPLAYED_NOTE_CODES)[number];

/** The notes of one file that matter to an arbiter, grouped by code in display order. */
export function displayedSwtNotes(
  notes: readonly SwtExportNote[],
): { code: SwtDisplayedNoteCode; messages: string[] }[] {
  return SWT_DISPLAYED_NOTE_CODES.flatMap((code) => {
    const messages = notes.filter((n) => n.code === code).map((n) => n.message);
    return messages.length > 0 ? [{ code, messages }] : [];
  });
}
