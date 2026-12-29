/**
 * What follows a tournament reaching COMPLETED (docs/plans/player-journey-bundle.md,
 * D2): the badges of its players' claimed profiles are synced
 * (`syncBadgesForTournament`, idempotent by the badge unique key).
 * Fire-and-forget after the write has committed, like `fireRoundPublished`:
 * errors are logged, never thrown — the status change must not fail because
 * of a badge. The tournament-completed MAIL is not sent from here: the daily
 * cron sends it after a grace period (src/lib/jobs/tournament-reminders.ts).
 *
 * Callers — the writers of COMPLETED: `syncTournamentStatus` (on `db`; a
 * caller passing its transaction fires after its commit, as the settings
 * PUT does), `completeDecidedBracketStage` (knockout brackets) and the
 * manual setStatus. Not the backup import. Reopening fires nothing; the
 * next completion reconciles.
 */
export function fireTournamentCompleted(tournamentId: string): void {
  // Loaded lazily: the status writers stay free of the badge / profile modules.
  import("@/lib/badges/award")
    .then(({ syncBadgesForTournament }) => syncBadgesForTournament(tournamentId))
    .catch((err) => {
      console.error("[tournamentCompleted] badge sync failed for tournament", tournamentId, err);
    });
}
