import { db } from "@/lib/db";
import {
  aggregateAcrossTiebreakChain,
  resolveTiedResults,
  type PrevDoubleElimRound,
} from "@/lib/knockout";

export type ChainRoundDb = {
  id: string;
  roundNumber: number;
  status: string;
  koBracketType: string | null;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
  pairings: Array<{
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    gameWeight?: number | null;
  }>;
};

/** A team bracket round as the team chain walk reads it (`TeamPairing` rows). */
export type TeamChainRoundDb = Omit<ChainRoundDb, "pairings"> & {
  teamPairings: Array<{
    id: string;
    homeTeamId: string;
    awayTeamId: string | null;
    homeScore: number;
    awayScore: number;
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    gameWeight?: number | null;
  }>;
};

/**
 * Walk the tiebreak chain backward from a tail round to its classical
 * parent and forward again to collect every COMPLETED chain round in
 * depth order (parent first, deepest child last). Used by both the
 * single-elim and double-elim branches, and (`include: { teamPairings:
 * true }`) by the team bracket.
 */
export async function loadKoTiebreakChain<R extends { roundNumber: number; koParentRoundNumber: number | null } = ChainRoundDb>(
  tournamentId: string,
  tail: R,
  include: { pairings: true } | { teamPairings: true } = { pairings: true },
): Promise<{ head: R; chain: R[] }> {
  let head = tail;
  while (head.koParentRoundNumber !== null) {
    const parent = (await db.round.findUnique({
      where: {
        tournamentId_roundNumber: {
          tournamentId,
          roundNumber: head.koParentRoundNumber,
        },
      },
      include,
    })) as R | null;
    if (!parent) break;
    head = parent;
  }

  const chain: R[] = [head];
  let cursor = head;
  for (let depth = 0; depth < 8; depth++) {
    const child = (await db.round.findFirst({
      where: {
        tournamentId,
        status: "COMPLETED",
        koParentRoundNumber: cursor.roundNumber,
        koTiebreakStage: { not: null },
      },
      orderBy: { roundNumber: "asc" },
      include,
    })) as R | null;
    if (!child) break;
    chain.push(child);
    cursor = child;
  }

  return { head, chain };
}

/**
 * For a DOUBLE_ELIMINATION bracket, build the dispatcher input by walking
 * any tiebreak chain that started from the latest classical parent round
 * (or the one of `roundIndex`) and aggregating scores across the chain.
 * Returns null when no completed round of the requested bracket type exists.
 */
export async function loadPrevDoubleElimRound(
  tournamentId: string,
  bracketType: "WINNER" | "LOSER",
  /** A given bracket round (its `koRoundIndex`) instead of the latest one. */
  roundIndex?: number,
): Promise<{
  head: ChainRoundDb;
  chain: ChainRoundDb[];
  prev: PrevDoubleElimRound;
} | null> {
  const tail = (await db.round.findFirst({
    where: {
      tournamentId,
      status: "COMPLETED",
      koBracketType: bracketType,
      ...(roundIndex !== undefined ? { koRoundIndex: roundIndex } : {}),
    },
    orderBy: { roundNumber: "desc" },
    include: { pairings: true },
  })) as ChainRoundDb | null;
  if (!tail) return null;

  const { head, chain } = await loadKoTiebreakChain(tournamentId, tail);

  // Apply any manual resolutions the arbiter recorded against the chain
  // tail (via /resolve-tied-match): a tied match with a stored resolution
  // aggregates as decisively won by the resolved winner, so the dispatcher
  // advances them and drops the resolved loser to the loser bracket instead
  // of 400-looping on the same tie forever.
  const chainTail = chain[chain.length - 1];
  const matchResults = resolveTiedResults(
    aggregateAcrossTiebreakChain(
      chain.map((r) => ({
        roundNumber: r.roundNumber,
        koTiebreakStage: r.koTiebreakStage,
        pairings: r.pairings.map((p) => ({
          whitePlayerId: p.whitePlayerId,
          blackPlayerId: p.blackPlayerId,
          result: p.result,
          koBracketSlot: p.koBracketSlot,
          koMatchNumber: p.koMatchNumber,
          gameWeight: p.gameWeight,
        })),
      })),
    ),
    chainTail.koManualResolutions,
  );

  const byeSlots = head.pairings
    .filter((p) => p.blackPlayerId === null && p.koBracketSlot !== null)
    .map((p) => ({
      slotNumber: p.koBracketSlot!,
      playerId: p.whitePlayerId,
    }));

  return {
    head,
    chain,
    prev: {
      bracketType,
      roundIndex: head.koRoundIndex ?? 0,
      matchResults,
      byeSlots,
    },
  };
}
