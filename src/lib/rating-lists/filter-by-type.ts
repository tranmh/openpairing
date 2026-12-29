import type { RatingListType } from "@/generated/prisma/client";

/**
 * Filter a list of imported rating lists down to the ones appropriate for the
 * tournament's chosen FIDE rating type — i.e. lists that match
 * `tournament.fideRatingType`, plus all national lists (NATIONAL, DWZ).
 *
 * When `showAll` is true, the original list is returned unchanged so an
 * arbiter can override the default for the rare "pull Rapid ratings into a
 * Standard tournament" case.
 */
export function filterListsByType<T extends { type: string }>(
  lists: T[],
  fideRatingType: RatingListType | string | null | undefined,
  showAll: boolean,
): T[] {
  if (showAll) return lists;
  if (!fideRatingType) return lists;

  return lists.filter((list) => {
    if (list.type === fideRatingType) return true;
    if (list.type === "NATIONAL" || list.type === "DWZ") return true;
    return false;
  });
}
