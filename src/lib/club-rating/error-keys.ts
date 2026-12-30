/** Refusals of the club rating routes: message `clubRating.errors.<code>` (registered in lib-message-keys.test.ts). */
export const CLUB_RATING_ERRORS = [
  "inviteInvalid",
  "alreadyMember",
  "notAPlayer",
  "opponentInvalid",
  "actionNotAllowed",
  "gameChanged",
  "tournamentTaken",
  "tournamentIsTestCopy",
  "needsArbiter",
] as const;
export type ClubRatingError = (typeof CLUB_RATING_ERRORS)[number];
