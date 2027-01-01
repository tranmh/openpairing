/**
 * Can automatic advancement continue from a bracket that contains rounds made
 * or changed by hand? (docs/plans/arbiter-flexibility.md, Phase 2.) Pure.
 *
 * Advancement is stateless: it reads the latest completed bracket round(s),
 * moves the winners (and, in double elimination, the losers) on and pairs the
 * slots 1–2, 3–4, …. That is only right when the latest round holds exactly
 * the participants who are still in the bracket, and the winner side holds a
 * power of two of them (an odd count leaves the last one out of the next
 * pairing). An automatic bracket always satisfies this; a round made by hand
 * may not, and then advancement would silently drop or revive someone.
 *
 * This module states the invariant from the loss count of every participant
 * and the latest round(s). The generators call it only for brackets that
 * contain a row placed by hand (`Pairing.isManual` / `TeamPairing.isManual`),
 * so automatic brackets are never judged by it. A violation is the class-ii
 * KO_MANUAL_LAYOUT block: the next rounds of this bracket are made by hand.
 */
import { advanceEntrants, type AdvanceOptions } from "./advancement";
import type { KoMatchResult } from "./types";

/** One bracket round (a classical round with its tiebreak chain) as advancement reads it. */
export interface KoChainSummary {
  /** The classical round's number (the chain head). */
  roundNumber: number;
  /** Everyone placed in the round: both sides of every match and every bye. */
  participants: readonly string[];
  /** Losers of its decided matches. */
  losers: readonly string[];
  /** Number of bracket slots (matches + byes). */
  slotCount: number;
  /** A match is still level (the tie is reported first, by its own block). */
  tied: boolean;
  /**
   * The level matches (no stored resolution). The arbiter may settle one by
   * making the next round by hand with one of the two players in it: who of
   * the pair appears in a later round goes on (`countLosses`).
   */
  tiedPairs?: readonly (readonly [string, string])[];
}

export type KoContinuationIssue =
  /** The winner side carries a count advancement cannot pair (not 1, 2, 4, 8, …). */
  | { kind: "slots"; roundNumber: number; found: number }
  /** Participants still in the bracket that the latest round left out. */
  | { kind: "missing"; roundNumber: number; participantIds: string[] }
  /** Participants already out that the latest round would carry on. */
  | { kind: "eliminated"; roundNumber: number; participantIds: string[] };

export function isPowerOfTwo(n: number): boolean {
  return n >= 1 && (n & (n - 1)) === 0;
}

/**
 * A chain's summary from its aggregated (and manually resolved) match results
 * and its head rows. Who lost a match is decided by `advanceEntrants`, the
 * function the generators advance with, with the same options: a chain whose
 * latest round is an Armageddon (`{ armageddon: true }`) gives a level match
 * to side B (black / the away team, draw odds), for players and teams alike.
 */
export function summarizeChain(
  roundNumber: number,
  headRows: readonly { a: string; b: string | null; slot: number | null }[],
  matches: readonly KoMatchResult[],
  opts: AdvanceOptions = {},
): KoChainSummary {
  const participants = new Set<string>();
  const slots = new Set<string>();
  headRows.forEach((row, i) => {
    participants.add(row.a);
    if (row.b !== null) participants.add(row.b);
    slots.add(row.slot !== null ? `s${row.slot}` : `row${i}`);
  });
  const decided = advanceEntrants(
    matches,
    (m) => ({ slotNumber: m.slotNumber, aId: m.playerAId, aScore: m.playerAScore, bId: m.playerBId, bScore: m.playerBScore, levelGoesTo: m.levelGoesTo }),
    opts,
  );
  const tiedPairs = decided.tiedMatches.map((m) => [m.playerAId, m.playerBId] as [string, string]);
  return {
    roundNumber,
    participants: [...participants],
    losers: decided.losers,
    slotCount: slots.size,
    tied: tiedPairs.length > 0,
    tiedPairs,
  };
}

/**
 * Losses per participant over every bracket match, chains in round order. A
 * decided match counts a loss for its loser. A level match the arbiter
 * settled by making a later round by hand counts a loss for the one of the
 * two who appears in no later round while the other does; a level match
 * neither (or both) of whose players went on counts none.
 */
export function countLosses(
  chains: readonly { losers: readonly string[]; participants?: readonly string[]; tiedPairs?: KoChainSummary["tiedPairs"] }[],
): Map<string, number> {
  const losses = new Map<string, number>();
  const add = (id: string) => losses.set(id, (losses.get(id) ?? 0) + 1);
  chains.forEach((chain, i) => {
    for (const id of chain.losers) add(id);
    if (!chain.tiedPairs?.length) return;
    const later = new Set(chains.slice(i + 1).flatMap((c) => c.participants ?? []));
    for (const [a, b] of chain.tiedPairs) {
      if (later.has(a) && !later.has(b)) add(b);
      else if (later.has(b) && !later.has(a)) add(a);
    }
  });
  return losses;
}

export interface KoContinuationInput {
  format: "single" | "double";
  /** Latest completed winner-bracket chain. */
  winner: KoChainSummary;
  /** Latest completed loser-bracket chain (double elimination only). */
  loser: KoChainSummary | null;
  /** Double elimination: the winner bracket is finished, its champion waits. */
  winnerConsumed: boolean;
  /** Losses of every participant over all completed bracket chains. */
  losses: ReadonlyMap<string, number>;
  /** Everyone who appears in any round of the bracket. */
  bracketParticipants: ReadonlySet<string>;
  /** Active (not withdrawn) participants: a withdrawn one may be left out. */
  activeIds: ReadonlySet<string>;
}

export function checkKoContinuation(input: KoContinuationInput): KoContinuationIssue | null {
  const { winner, loser, losses } = input;
  if (winner.tied || loser?.tied) return null;
  const lossesOf = (id: string) => losses.get(id) ?? 0;

  const winnerLosers = new Set(winner.losers);
  const winnerAdvancers = winner.participants.filter((id) => !winnerLosers.has(id));

  if (input.format === "single") {
    if (winner.slotCount > 1 && !isPowerOfTwo(winner.slotCount)) {
      return { kind: "slots", roundNumber: winner.roundNumber, found: winner.slotCount };
    }
    const eliminated = winnerAdvancers.filter((id) => lossesOf(id) > 0);
    if (eliminated.length > 0) return { kind: "eliminated", roundNumber: winner.roundNumber, participantIds: eliminated };
    const carried = new Set(winnerAdvancers);
    const missing = [...input.bracketParticipants].filter(
      (id) => input.activeIds.has(id) && lossesOf(id) === 0 && !carried.has(id),
    );
    if (missing.length > 0) return { kind: "missing", roundNumber: winner.roundNumber, participantIds: missing };
    return null;
  }

  // Double elimination.
  const loserLosers = new Set(loser?.losers ?? []);
  const loserAdvancers = (loser?.participants ?? []).filter((id) => !loserLosers.has(id));
  const dropping = input.winnerConsumed ? [] : winner.losers;
  const latest = loser && loser.roundNumber > winner.roundNumber ? loser.roundNumber : winner.roundNumber;

  if (!input.winnerConsumed && winnerAdvancers.length > 1 && !isPowerOfTwo(winnerAdvancers.length)) {
    return { kind: "slots", roundNumber: winner.roundNumber, found: winnerAdvancers.length };
  }
  const eliminated = [
    ...winnerAdvancers.filter((id) => lossesOf(id) > 0),
    ...[...dropping, ...loserAdvancers].filter((id) => lossesOf(id) > 1),
  ];
  if (eliminated.length > 0) return { kind: "eliminated", roundNumber: latest, participantIds: [...new Set(eliminated)] };

  const carriedUnbeaten = new Set(winnerAdvancers);
  const carriedOnce = new Set([...dropping, ...loserAdvancers]);
  const missing = [...input.bracketParticipants].filter((id) => {
    if (!input.activeIds.has(id)) return false;
    const n = lossesOf(id);
    if (n === 0) return !carriedUnbeaten.has(id);
    if (n === 1) return !carriedOnce.has(id);
    return false;
  });
  if (missing.length > 0) return { kind: "missing", roundNumber: latest, participantIds: missing };
  return null;
}
