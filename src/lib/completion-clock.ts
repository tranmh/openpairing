import type { TournamentStatus } from "@/generated/prisma/client";

/**
 * The completion clock written with a status (Tournament.completedAt, the
 * clock of the tournament-completed mail): now on reaching COMPLETED, NULL
 * for every other status. An import or a restore (`imported`) never stamps
 * it, also on COMPLETED, and clears a stale one: an imported completion is
 * not mailed (final review, finding 3).
 *
 * Every write of `Tournament.status` writes `completedAt` in the same data —
 * this helper or a literal `completedAt: null` — which the ESLint rule
 * `tournament-status/completed-at-with-status` (./tournament-status-lint.mjs)
 * holds every data literal of a `tournament.update` / `updateMany` to. The
 * writers that build their data elsewhere (the accepted overrides, the
 * restore) write it themselves; the round generation's SETUP → IN_PROGRESS
 * writes leave it alone (it is NULL there, the rule disabled with that
 * reason).
 */
export function completedAtFor(
  status: TournamentStatus,
  options: { imported?: boolean; now?: Date } = {},
): { completedAt: Date | null } {
  return { completedAt: status === "COMPLETED" && !options.imported ? (options.now ?? new Date()) : null };
}
