/**
 * Single source of truth for the question "is starting-rank resort allowed
 * once R1 has been generated?"
 *
 * The answer depends on whether the tournament type's pairings/bracket are
 * derived from the seed at generation time. Schedule-bound types reject —
 * silently re-deriving startingRank would invalidate already-published
 * pairings or brackets.
 *
 * The allowed set is a deliberate, explicit allowlist. It is NOT derived from
 * `SWISS_TYPES` (src/lib/tournament-types.ts): a future type added to that
 * family must not become resort-allowed without someone deciding so here.
 * Adding a new TournamentType MUST update this set if (and only if) resort is
 * safe for it; the default is intentionally fail-safe (BLOCKED) so a forgotten
 * case can't ship a data-corruption bug.
 */
// eslint-disable-next-line no-restricted-syntax -- deliberate safety allowlist: must not grow automatically when SWISS_TYPES grows
const RESORT_ALLOWED_AFTER_ROUND_ONE: ReadonlySet<string> = new Set<string>(["SWISS", "SWISS_TEAM"]);

export function isResortBlockedAfterRoundOne(tournamentType: string): boolean {
  return !RESORT_ALLOWED_AFTER_ROUND_ONE.has(tournamentType);
}
