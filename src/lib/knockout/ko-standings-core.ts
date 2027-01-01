import { aggregateAcrossTiebreakChain } from "./tiebreak-chain";
import {
  aggregateTeamMatchResults,
  type TeamKoGameRow,
} from "./team-knockout";
import { resolveTiedResults } from "./manual-resolutions";
import type { KoMatchResult, KoRoundResultInput } from "./types";

/**
 * Pure elimination-outcome builder for KO standings.
 *
 * A tiebreak sub-round (koTiebreakStage != null, created by the rounds
 * route with the SAME koRoundIndex as its parent and koParentRoundNumber
 * pointing at it) is part of its parent bracket round — never a bracket
 * round of its own. Treating it as standalone inflates the round count
 * used by `calculateKoRanking` (rank = 2^(roundsFromFinal)+1 keyed on
 * array position), shifting every earlier round's losers to impossible
 * ranks, and forces the parent's tied match to a guessed loser who may
 * actually have WON the tiebreak — duplicating a player at two ranks.
 *
 * These helpers group rounds into chains (classical parent + its tiebreak
 * children), aggregate each match across the whole chain, apply stored
 * manual resolutions (`Round.koManualResolutions`) where the chain ends
 * tied, and only then determine each match's loser.
 *
 * Pure: no DB access. `ko-calculator.ts` hydrates the rounds.
 */

interface ChainGroupableRound {
  roundNumber: number;
  koRoundIndex: number | null;
  koTiebreakStage: string | null;
  koParentRoundNumber: number | null;
  koManualResolutions: unknown;
}

export interface KoStandingsRound extends ChainGroupableRound {
  pairings: {
    koBracketSlot: number | null;
    koMatchNumber: number | null;
    gameWeight?: number | null;
    whitePlayerId: string;
    blackPlayerId: string | null;
    result: string;
  }[];
}

export interface TeamKoStandingsRound extends ChainGroupableRound {
  teamPairings: TeamKoGameRow[];
}

export interface KoEliminationOutcome {
  roundResults: KoRoundResultInput[];
  lastWinnerId: string | null;
}

/**
 * Group rounds into bracket-round chains: each chain is a classical
 * parent (koTiebreakStage = null) followed by its tiebreak children in
 * roundNumber order. Children attach by walking `koParentRoundNumber`
 * back to the classical root; if that link is missing/broken they fall
 * back to the parent sharing their `koRoundIndex`. Orphans that match
 * neither are dropped — corrupting the bracket-round count is worse
 * than ignoring an unattributable sub-round.
 *
 * Chains are ordered by parent (koRoundIndex, roundNumber) so rounds
 * sharing a koRoundIndex have a specified relative order.
 */
function groupIntoChains<R extends ChainGroupableRound>(rounds: R[]): R[][] {
  const parents = rounds
    .filter((r) => r.koTiebreakStage === null)
    .sort(
      (a, b) =>
        (a.koRoundIndex ?? 0) - (b.koRoundIndex ?? 0) ||
        a.roundNumber - b.roundNumber,
    );

  const byRoundNumber = new Map(rounds.map((r) => [r.roundNumber, r]));
  const chainByParent = new Map<number, R[]>(
    parents.map((p) => [p.roundNumber, [p]]),
  );

  const children = rounds
    .filter((r) => r.koTiebreakStage !== null)
    .sort((a, b) => a.roundNumber - b.roundNumber);

  for (const child of children) {
    // Walk back to the classical root (chains are at most parent →
    // RAPID → BLITZ → ARMAGEDDON; the guard caps degenerate cycles).
    let cursor: R = child;
    for (
      let depth = 0;
      cursor.koParentRoundNumber !== null && depth < 8;
      depth++
    ) {
      const parent = byRoundNumber.get(cursor.koParentRoundNumber);
      if (!parent) break;
      cursor = parent;
    }

    let chain =
      cursor !== child && cursor.koTiebreakStage === null
        ? chainByParent.get(cursor.roundNumber)
        : undefined;

    if (!chain && child.koRoundIndex !== null) {
      const fallback = parents.find(
        (p) => p.koRoundIndex === child.koRoundIndex,
      );
      if (fallback) chain = chainByParent.get(fallback.roundNumber);
    }

    chain?.push(child);
  }

  return parents.map((p) => chainByParent.get(p.roundNumber)!);
}

/**
 * Apply stored manual resolutions from every round in the chain, tail
 * (deepest tiebreak child) first — that is where the rounds route reads
 * them from during advancement. `resolveTiedResults` only touches tied
 * results, so earlier rounds' entries can never override a resolution
 * already applied from a deeper round.
 */
function applyChainResolutions(
  matchResults: KoMatchResult[],
  chain: ChainGroupableRound[],
): KoMatchResult[] {
  let resolved = matchResults;
  for (let i = chain.length - 1; i >= 0; i--) {
    resolved = resolveTiedResults(resolved, chain[i].koManualResolutions);
  }
  return resolved;
}

/**
 * Winner/loser of one chain-aggregated match. A match still tied after
 * manual resolutions falls back to the legacy "playerB (game-1 black)
 * wins ties" rendering so standings stay stable while the arbiter
 * resolves the tie.
 */
function decideMatch(m: KoMatchResult): { winnerId: string; loserId: string } {
  if (m.playerAScore > m.playerBScore) {
    return { winnerId: m.playerAId, loserId: m.playerBId };
  }
  if (m.playerBScore > m.playerAScore) {
    return { winnerId: m.playerBId, loserId: m.playerAId };
  }
  return { winnerId: m.playerBId, loserId: m.playerAId };
}

function collectOutcome(
  chainsResults: KoMatchResult[][],
): KoEliminationOutcome {
  const roundResults: KoRoundResultInput[] = [];
  let lastWinnerId: string | null = null;

  for (let i = 0; i < chainsResults.length; i++) {
    const losers: string[] = [];
    for (const m of chainsResults[i]) {
      const { winnerId, loserId } = decideMatch(m);
      losers.push(loserId);
      if (i === chainsResults.length - 1) lastWinnerId = winnerId;
    }
    if (losers.length > 0) {
      roundResults.push({ roundIndex: roundResults.length, losers });
    }
  }

  return { roundResults, lastWinnerId };
}

/** Individual KO: chain-aware elimination outcome per bracket round. */
export function buildKoEliminationOutcome(
  rounds: KoStandingsRound[],
): KoEliminationOutcome {
  const chains = groupIntoChains(rounds);

  const chainsResults = chains.map((chain) => {
    const matchResults = aggregateAcrossTiebreakChain(
      chain.map((r) => ({
        roundNumber: r.roundNumber,
        koTiebreakStage: r.koTiebreakStage,
        // Anchor each slot's playerA/playerB identity on game 1 — DB row
        // order is unspecified, so sort by koMatchNumber before handing
        // the parent round to the chain aggregator.
        pairings: [...r.pairings].sort(
          (a, b) => (a.koMatchNumber ?? 1) - (b.koMatchNumber ?? 1),
        ),
      })),
    );
    return applyChainResolutions(matchResults, chain);
  });

  return collectOutcome(chainsResults);
}

/**
 * Team KO: same chain grouping. Team KO currently never creates tiebreak
 * sub-rounds (tied matches 400 until manually resolved), but grouping is
 * applied defensively so a future sub-round cannot corrupt the ranks.
 */
export function buildTeamKoEliminationOutcome(
  rounds: TeamKoStandingsRound[],
): KoEliminationOutcome {
  const chains = groupIntoChains(rounds);

  const chainsResults = chains.map((chain) => {
    // `aggregateTeamMatchResults` reattributes every game's score by team
    // IDENTITY (who was home THAT game), so concatenating the chain's game
    // rows yields correct per-slot aggregates regardless of row order.
    const slotResults = aggregateTeamMatchResults(
      chain.flatMap((r) => r.teamPairings),
    );
    const asMatchResults: KoMatchResult[] = slotResults.map((r) => ({
      slotNumber: r.slotNumber,
      playerAId: r.homeTeamId,
      playerBId: r.awayTeamId,
      playerAScore: r.homeScore,
      playerBScore: r.awayScore,
    }));
    return applyChainResolutions(asMatchResults, chain);
  });

  return collectOutcome(chainsResults);
}
