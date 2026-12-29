/** The `code` of a player write refused while the tournament is run on site. */
export const RUN_ON_SITE_CODE = "TOURNAMENT_CHECKED_OUT";

/**
 * Is the tournament run on site with the offline app (checked out,
 * docs/plans/offline-single-binary.md, Phase 3a)? Then the portal's player
 * writes that change the tournament's own rows — result submission,
 * confirmation, disputes, kiosk result, check-in, bye requests, withdrawal,
 * accepting the rules — are refused (409, `apiError.tournamentRunOnSite`):
 * the laptop is the one writer and its next push would overwrite them.
 * Registrations, follows and the portal login stay open.
 *
 * The row must be read with `checkedOutAt` (whole-row reads omit it, finding
 * 51): `resolvePublicTournamentForApi(slugOrId, { checkout: true })`.
 */
export function isRunOnSite(tournament: { checkedOutAt?: Date | null }): boolean {
  return tournament.checkedOutAt != null;
}
