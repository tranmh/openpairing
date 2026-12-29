/**
 * Client-safe builder for a public player-profile href from a rating-list /
 * search entry. Mirrors the fide / dsb / nat branches of
 * {@link derivePlayerProfileKey} but deliberately omits the email-hash branch
 * (which needs node:crypto and never applies to rating-list rows), so this is
 * importable from Client Components.
 */
export function publicProfileHref(input: {
  fideId?: string | null;
  pkz?: string | null;
  dwzIndex?: number | null;
  nationalId?: string | null;
}): string | null {
  const key = publicProfileKey(input);
  return key ? `/public/players/${key}` : null;
}

/** The bare profile key (the `[slugOrId]` segment) for a rating-list entry —
 *  for callers that build non-profile URLs from it (e.g. the head-to-head
 *  compare page's `?a=`/`?b=` params). Client-safe, same branches as above. */
export function publicProfileKey(input: {
  fideId?: string | null;
  pkz?: string | null;
  dwzIndex?: number | null;
  nationalId?: string | null;
}): string | null {
  if (input.fideId) return `fide-${input.fideId.trim()}`;
  if (input.pkz && input.dwzIndex != null) {
    return `dsb-${input.pkz.trim()}-${input.dwzIndex}`;
  }
  if (input.nationalId) return `nat-${input.nationalId.trim()}`;
  return null;
}
