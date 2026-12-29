import type { VisibilityState } from "@tanstack/react-table";

/**
 * All column keys used in the PlayerTable, in display order.
 *
 * The rating columns are split into a "Start" column (frozen Tournament-DWZ,
 * used for pairings + FIDE-conform tiebreaks) and a "Current" column (live,
 * mid-tournament editable, display-only). The "Current" columns only render
 * when the tournament has rounds; pre-R1 the table still shows both keys but
 * they carry the same value, so the user-facing label degrades gracefully.
 */
export const PLAYER_COLUMN_KEYS = [
  "startingRank",
  "name",
  "title",
  "ratingNationalStart",
  "ratingNationalCurrent",
  "ratingInternationalStart",
  "ratingInternationalCurrent",
  "federation",
  "club",
  // Only rendered for school tournaments (isSchoolTournament); visible by
  // default when present.
  "klassenstufe",
  "sex",
  // Hidden by default
  "email",
  "fideId",
  "nationalId",
  "birthDate",
  // Age class from the tournament's classes + cutoff date (computed from the
  // birth date, src/lib/category/age-class.ts); the PlayerTable shows it by
  // default once classes are configured.
  "ageClass",
  "group",
  // Only rendered for individual Swiss tournaments; the PlayerTable overrides
  // its visibility to "shown" once the tournament has subgroups.
  "subgroup",
  "kFactor",
  "clubNumber",
  "type",
  // Remarks: the staff one is not built for read-only viewers (they never
  // receive it, src/lib/player-read-only.ts).
  "publicRemark",
  "staffRemark",
] as const;

export type PlayerColumnKey = (typeof PLAYER_COLUMN_KEYS)[number];

/**
 * Returns the default column visibility state.
 * Columns not listed here are visible by default.
 */
export function getDefaultColumnVisibility(rrMode: string): VisibilityState {
  return {
    email: false,
    fideId: false,
    nationalId: false,
    birthDate: false,
    group: rrMode === "scheveningen",
    subgroup: false,
    kFactor: false,
    clubNumber: false,
    type: false,
    ageClass: false,
    publicRemark: false,
    staffRemark: false,
  };
}
