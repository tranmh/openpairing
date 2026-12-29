/**
 * Format a DWZ rating together with its evaluation index, e.g. `"1900 - 65"`.
 *
 * The index (`Player.dwzIndex` / `RatingListEntry.dwzIndex`) is the count of
 * rating evaluations that have fed into the DWZ — the number the DSB shows after
 * the dash. It is imported from column 10 of the DSB rating list and is null for
 * sources that don't carry it (legacy/FIDE-only entries).
 *
 * - No rating (null / undefined / 0) → `emptyPlaceholder`. A DWZ of 0 means "no
 *   national rating", matching the `|| placeholder` guards at the call sites.
 * - Rating present, index null/undefined → just the rating (`"1900"`).
 * - Rating present, index present (including 0) → `"1900 - 65"`.
 */
export function formatDwzWithIndex(
  rating: number | null | undefined,
  index: number | null | undefined,
  emptyPlaceholder = "—",
): string {
  if (rating == null || rating === 0) return emptyPlaceholder;
  if (index == null) return String(rating);
  return `${rating} - ${index}`;
}
