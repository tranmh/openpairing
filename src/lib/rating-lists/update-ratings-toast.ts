/**
 * Toast composition for `POST /api/tournaments/[id]/players/update-ratings`.
 *
 * The route answers with a 6-field breakdown
 * (`total`, `matched`, `unmatched`, `notFoundInList`, `unchanged`, `updated`).
 * The headline toast stays "Updated {updated} of {matched}"; everything that
 * explains a disappointing number lives in the sonner `description` built
 * here.
 *
 * Kept pure (no next-intl import) so it is unit-testable without mounting the
 * player table — the caller passes already-localized message builders.
 */

/** The two counts that need explaining, plus the audit-note gate. */
export interface UpdateRatingsExplainCounts {
  /** Players with no ID of the flavour this list is keyed by. */
  unmatched: number;
  /** Players whose ID is on file but absent from the picked list. */
  notFoundInList: number;
  /** Players actually written. Gates the frozen-rating audit note. */
  updated: number;
}

/** Localized line builders. The field label (National ID / FIDE ID) is baked
 *  into the closures by the caller so this module stays i18n-free. */
export interface UpdateRatingsToastMessages {
  unmatchedNote: (count: number) => string;
  notFoundNote: (count: number) => string;
  auditNote: () => string;
}

/**
 * Build the multi-line `description` for the update-ratings toast.
 *
 * Returns `undefined` when there is nothing to explain — sonner then renders
 * the headline alone instead of an empty description block.
 */
export function buildUpdateRatingsToastDescription(
  counts: UpdateRatingsExplainCounts,
  options: { hasRounds: boolean; messages: UpdateRatingsToastMessages },
): string | undefined {
  const { hasRounds, messages } = options;
  const lines: string[] = [];

  if (counts.unmatched > 0) lines.push(messages.unmatchedNote(counts.unmatched));
  if (counts.notFoundInList > 0)
    lines.push(messages.notFoundNote(counts.notFoundInList));
  // Mid-tournament only, and only when something actually changed: reassure
  // the arbiter that the frozen tournament-start rating (pairings, FIDE
  // report) was NOT touched.
  if (hasRounds && counts.updated > 0) lines.push(messages.auditNote());

  return lines.length > 0 ? lines.join("\n") : undefined;
}

/**
 * Which Player column a rating list of the given type matches on. Mirrors the
 * server's dispatch in `update-ratings/route.ts`: DWZ and NATIONAL are both
 * national lists keyed by `nationalId`; every other (FIDE) flavour keys on
 * `fideId`. Used client-side to label the explanation lines with the right
 * ID name.
 */
export function matchFieldForRatingListType(
  type: string | undefined | null,
): "fideId" | "nationalId" {
  return type === "NATIONAL" || type === "DWZ" ? "nationalId" : "fideId";
}
