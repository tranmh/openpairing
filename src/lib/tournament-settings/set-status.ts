/**
 * The manual finish / reopen of a tournament (PUT /api/tournaments/[id],
 * `action: "setStatus"`): which statuses an arbiter may set by hand.
 *
 * Pure. SETUP is never set by hand (a reset returns there), so only the
 * finish (COMPLETED) and the reopen (IN_PROGRESS) are allowed; anything else
 * is the route's 400 `common.validationFailed`. A tournament without a
 * played round is never finished by hand (decision 2026-12-13, review F10):
 * the 400 `{ error: tournamentApi.completeNeedsPlayedRound, code }`.
 */
import type { Prisma, TournamentStatus } from "@/generated/prisma/client";

/** Results the generator writes itself: a bye is no entered result. */
const NOT_ENTERED_RESULTS = ["NOT_PLAYED", "BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] as const;

/**
 * The rounds that make a tournament "played": a COMPLETED round, or a round
 * with an entered result — an individual game, a team board, a forfeited
 * team match. A PENDING placeholder or a merely PAIRED round is none.
 */
export function playedRoundWhere(tournamentId: string): Prisma.RoundWhereInput {
  const entered = { result: { notIn: [...NOT_ENTERED_RESULTS] } };
  return {
    tournamentId,
    OR: [
      { status: "COMPLETED" },
      { pairings: { some: entered } },
      { teamPairings: { some: { OR: [{ isForfeit: true }, { boardPairings: { some: entered } }] } } },
    ],
  };
}

/** The statuses `setStatus` accepts. */
export const MANUAL_TOURNAMENT_STATUSES = ["COMPLETED", "IN_PROGRESS"] as const satisfies readonly TournamentStatus[];

export type ManualTournamentStatus = (typeof MANUAL_TOURNAMENT_STATUSES)[number];

/** `true` for a status `setStatus` may write (any other value, a missing one included, is refused). */
export function isManualTournamentStatus(requested: unknown): requested is ManualTournamentStatus {
  return requested === "COMPLETED" || requested === "IN_PROGRESS";
}

/** The `tournamentApi` keys of `checkManualStatusChange`. */
export const SET_STATUS_MESSAGE_KEYS = ["completeNeedsPlayedRound"] as const;

/**
 * A change to `requested` (the stored status differs): COMPLETED needs a
 * played round (`playedRoundWhere`). The overview's status control greys
 * "mark finished" out on the same fact. `null`: allowed.
 */
export function checkManualStatusChange(
  requested: ManualTournamentStatus,
  facts: { hasPlayedRound: boolean },
): { code: (typeof SET_STATUS_MESSAGE_KEYS)[number] } | null {
  if (requested === "COMPLETED" && !facts.hasPlayedRound) return { code: "completeNeedsPlayedRound" };
  return null;
}
