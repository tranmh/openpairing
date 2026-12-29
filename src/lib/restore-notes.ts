/**
 * The notes of a restore (team leagues, Phase 5 review m21 / M6), pure: the
 * restore routes answer them (`restoreNotes`, written by
 * `restoreTournamentFromBackup`, src/lib/backup-restore.ts) and the restore
 * dialogs show them (src/components/tournament/restore-notes.tsx).
 */
/** `TeamOfficialRole` as strings: the client has no Prisma enum. */
type TeamOfficialRole = "CAPTAIN" | "DEPUTY" | "MAIL_RECIPIENT";

/**
 * What a restore could not give back as it was (team leagues, Phase 5 review
 * m21 / M6): the restore's answer carries it (`restoreNotes`) and the restore
 * dialogs show it, so nothing is dropped silently.
 * - `officials`: the team officials re-linked to a restored team (by the
 *   team's id the backup carries, `sourceId`, else by its unique name), and
 *   those that found no team (`missing`) or more than one of that name
 *   (`ambiguous`) — they lost the grant; the director invites them again.
 * - `invites`: the open invitations of a team pointed at the restored team
 *   (`repointed`), or revoked when no restored team matches (`revoked`).
 * - `reports`: match reports the restored boards do not bear out, set back to
 *   OPEN (`reset`); DISPUTED reports set back to ENTERED (`disputesReopened`)
 *   because a backup does not carry the disputes themselves.
 */
export interface RestoreNotes {
  officials: {
    relinked: number;
    lost: { user: string; role: TeamOfficialRole; team: string; reason: "missing" | "ambiguous" }[];
  };
  invites: {
    repointed: number;
    revoked: { email: string; team: string; reason: "missing" | "ambiguous" }[];
  };
  reports: { reset: number; disputesReopened: number };
}

export const NO_RESTORE_NOTES: RestoreNotes = {
  officials: { relinked: 0, lost: [] },
  invites: { repointed: 0, revoked: [] },
  reports: { reset: 0, disputesReopened: 0 },
};

/** Whether a restore has something to tell beyond "done" (an official or invitation lost, a report changed). */
export function hasRestoreNotes(n: RestoreNotes): boolean {
  return n.officials.lost.length > 0 || n.invites.revoked.length > 0 || n.reports.reset > 0 || n.reports.disputesReopened > 0;
}

