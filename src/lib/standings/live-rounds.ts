/**
 * The rounds of a table "as it stands now": a round not completed counts with
 * the results entered so far. Its byes count once one of its games is decided
 * (the rounds of a schedule are paired long before they are played). Pure.
 */
export const LIVE_ROUND_STATUS = { not: "PENDING" } as const;

interface LivePairing {
  blackPlayerId: string | null;
  result: string;
}

export function liveRounds<P extends LivePairing, R extends { status: string; pairings: readonly P[] }>(rounds: readonly R[]): R[] {
  return rounds.flatMap((round) => {
    if (round.status === "COMPLETED") return [round];
    const decided = (p: LivePairing) => p.blackPlayerId !== null && p.result !== "NOT_PLAYED";
    if (!round.pairings.some(decided)) return [];
    return [{ ...round, pairings: round.pairings.filter((p) => p.blackPlayerId === null || decided(p)) }];
  });
}
