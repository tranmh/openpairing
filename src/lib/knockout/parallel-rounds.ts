/**
 * Double elimination: which rounds of the two brackets are played at the same
 * time (docs/plans/double-elimination.md). A winner round and the loser round
 * paired with it are one round for the hall: one list, one set of boards.
 * Pure, browser-safe.
 */

/** The loser round played beside winner round `index` (from 0), the first one's losers starting that bracket or (split start) meeting it. */
export function loserIndexBeside(winnerIndex: number, splitStart: boolean): number {
  return splitStart ? winnerIndex : winnerIndex - 1;
}

interface BracketRoundRef {
  koBracketType?: string | null;
  koRoundIndex?: number | null;
}

/** The other bracket's round beside `rounds[at]` (rounds in play order, without tiebreaks): its neighbour, paired in the same step. */
export function parallelBracketRound<R extends BracketRoundRef>(rounds: readonly R[], at: number, splitStart: boolean): R | null {
  const own = rounds[at];
  if (!own) return null;
  return [rounds[at + 1], rounds[at - 1]].find((other) => other && isBeside(own, other, splitStart)) ?? null;
}

function isBeside(a: BracketRoundRef, b: BracketRoundRef, splitStart: boolean): boolean {
  const type = (r: BracketRoundRef) => r.koBracketType ?? "WINNER";
  const [winner, loser] = type(a) === "WINNER" ? [a, b] : [b, a];
  if (type(winner) !== "WINNER" || type(loser) !== "LOSER") return false;
  return loserIndexBeside(winner.koRoundIndex ?? 0, splitStart) === (loser.koRoundIndex ?? 0);
}
