/**
 * Official club or OpenPairing group (docs/plans/one-account.md).
 *
 * The kind follows from where an entry comes from and is stored nowhere, so
 * no request can change it: an official club is a row of `Club`, built from
 * the imported rating lists (administrators only); a group is a row of
 * `LeagueClub`, created by a user in the app (`createdBy` is required).
 */
export type ClubKind = "official" | "group";

/** The two views of the club directory (`?view=`). */
export const CLUB_VIEWS = ["official", "groups"] as const;
export type ClubView = (typeof CLUB_VIEWS)[number];

export function parseClubView(raw: unknown): ClubView {
  return raw === "groups" ? "groups" : "official";
}
