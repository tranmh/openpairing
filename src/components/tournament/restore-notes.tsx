"use client";

/**
 * What a restore could not give back as it was (team leagues, Phase 5 review
 * m21): the team officials without a team, the invitations revoked, the match
 * reports set back — shown after a restore by both restore UIs
 * (restore-backup-dialog.tsx, backup-list.tsx), never dropped silently.
 */
import { toast } from "sonner";
import { hasRestoreNotes, type RestoreNotes } from "@/lib/restore-notes";

type Translate = (key: string, values?: Record<string, string | number>) => string;

/** The lines of the notes (pure; `t` = the `restoreNotes` namespace). */
export function restoreNotesLines(notes: RestoreNotes, t: Translate): string[] {
  const lines: string[] = [];
  for (const o of notes.officials.lost) {
    lines.push(t(`officialLost.${o.reason}`, { user: o.user, role: t(`role.${o.role}`), team: o.team }));
  }
  for (const i of notes.invites.revoked) {
    lines.push(t(`inviteRevoked.${i.reason}`, { email: i.email, team: i.team }));
  }
  if (notes.reports.reset > 0) lines.push(t("reportsReset", { count: notes.reports.reset }));
  if (notes.reports.disputesReopened > 0) lines.push(t("disputesReopened", { count: notes.reports.disputesReopened }));
  return lines;
}

/** After a successful restore: a warning toast listing the notes, when there are any. */
export function showRestoreNotes(notes: RestoreNotes | undefined, t: Translate): void {
  if (!notes || !hasRestoreNotes(notes)) return;
  const lines = restoreNotesLines(notes, t);
  toast.warning(t("title"), {
    duration: 30_000,
    description: (
      <ul className="list-disc pl-4" data-testid="restore-notes">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    ),
  });
}
