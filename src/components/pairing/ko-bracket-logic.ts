/**
 * Pure decisions of KnockoutView (src/components/CLAUDE.md, `*-logic.ts`):
 * the round-1 slot counts behind the label precedence chain, the rounds as
 * the bracket view reads them, a round's match chain and the names of a
 * generation's tied matches. Same for KNOCKOUT (single and double elimination, both
 * grand-final modes) and KNOCKOUT_TEAM (a team takes a player's place).
 */
import type { TimeControlType } from "@/generated/prisma/client";
import type { MatchViewRound } from "@/lib/knockout/match-view";
import { parallelBracketRound } from "@/lib/knockout/parallel-rounds";
import type { TiedMatchInfo } from "./tied-match-resolver";

/** A round of the bracket, as the page passes it. */
export interface KoRoundInfo {
  id: string;
  roundNumber: number;
  status: string;
  koBracketType?: string | null;
  koRoundIndex?: number | null;
  koTiebreakStage?: string | null;
  chess960Sp?: number | null;
  /** A tiebreak sub-round: the round it breaks. */
  koParentRoundNumber?: number | null;
  /** The arbiter's picks of level matches. */
  koManualResolutions?: unknown;
}

/** One game of a bracket round (a team match for KNOCKOUT_TEAM). */
export interface KoPairingData {
  id: string;
  boardNumber: number;
  result: string;
  koBracketSlot: number | null;
  koMatchNumber: number | null;
  chess960Sp?: number | null;
  whitePlayer: { id: string; name: string; startingRank: number } | null;
  blackPlayer: { id: string; name: string; startingRank: number } | null;
  /** Matched broadcast game (live badge in the bracket). */
  broadcastGame?: { id: string; status: string } | null;
  /** The online game (online play): a started one locks the match in the editor. */
  onlineGame?: { status: string } | null;
  /** The section the game belongs to (src/lib/match-format/); none = the tournament's format, factor 1. */
  gameFormat?: TimeControlType | null;
  gameTimeControl?: string | null;
  gameWeight?: number | null;
  /** A team match: its board points and the boards still open. */
  points?: { white: number; black: number; open: number };
}

/** The games of one round, as the page passes them. */
export interface KoRoundPairings {
  roundId: string;
  pairings: KoPairingData[];
}

/**
 * Round 1's slots: a match slot has a game with a black player, a bye slot
 * only null-blacks; rows without a slot are not counted. Source 2 of the
 * label precedence chain (`resolveKoTotalRounds`).
 */
export function countRoundOneSlots(r1Pairings: readonly KoPairingData[]): { matchSlots: number; byeSlots: number } {
  let r1MatchSlots = 0;
  let r1ByeSlots = 0;
  if (r1Pairings.length > 0) {
    const slotHasMatch = new Map<number, boolean>();
    for (const p of r1Pairings) {
      if (p.koBracketSlot === null) continue;
      const prior = slotHasMatch.get(p.koBracketSlot) ?? false;
      slotHasMatch.set(
        p.koBracketSlot,
        prior || p.blackPlayer !== null
      );
    }
    for (const hasMatch of slotHasMatch.values()) {
      if (hasMatch) r1MatchSlots++;
      else r1ByeSlots++;
    }
  }
  return { matchSlots: r1MatchSlots, byeSlots: r1ByeSlots };
}

/** The rounds with their games as the bracket view reads them (match-view.ts). */
export function koMatchRounds(
  rounds: readonly KoRoundInfo[],
  pairingsOf: (roundId: string) => readonly KoPairingData[],
): MatchViewRound[] {
  const side = (p: KoPairingData["whitePlayer"]) => p && { id: p.id, name: p.name, seed: p.startingRank };
  return rounds.map((r) => ({
    roundNumber: r.roundNumber,
    status: r.status,
    koBracketType: r.koBracketType ?? null,
    koRoundIndex: r.koRoundIndex ?? null,
    koTiebreakStage: r.koTiebreakStage ?? null,
    koParentRoundNumber: r.koParentRoundNumber ?? null,
    koManualResolutions: r.koManualResolutions ?? null,
    games: pairingsOf(r.id).map((p) => ({
      id: p.id,
      boardNumber: p.boardNumber,
      result: p.result,
      koBracketSlot: p.koBracketSlot,
      koMatchNumber: p.koMatchNumber,
      white: side(p.whitePlayer),
      black: side(p.blackPlayer),
      live: p.broadcastGame?.status === "LIVE",
      gameFormat: p.gameFormat,
      gameTimeControl: p.gameTimeControl,
      gameWeight: p.gameWeight,
      ...(p.points ? { points: p.points } : {}),
    })),
  }));
}

/** The classical round of a match chain and its tiebreak sub-rounds, for any round of it. */
export function matchChainOf<R extends { roundNumber: number; koParentRoundNumber?: number | null; koTiebreakStage?: string | null }>(
  rounds: readonly R[],
  roundNumber: number,
): R[] {
  const byNumber = new Map(rounds.map((r) => [r.roundNumber, r]));
  let head = byNumber.get(roundNumber);
  while (head?.koTiebreakStage && head.koParentRoundNumber != null && byNumber.has(head.koParentRoundNumber)) {
    head = byNumber.get(head.koParentRoundNumber);
  }
  const chain: R[] = [];
  while (head) {
    chain.push(head);
    const parent: number = head.roundNumber;
    head = rounds.find((r) => r.koTiebreakStage && r.koParentRoundNumber === parent);
  }
  return chain;
}

/**
 * The rounds of one tab: the round asked for with its tiebreaks — and the
 * final and the match for third place together, which are played at the same
 * time (the final first). Double elimination: the upper and the lower round
 * played side by side, the upper one first.
 */
export function roundTabOf<R extends { roundNumber: number; koBracketType?: string | null; koRoundIndex?: number | null; koParentRoundNumber?: number | null; koTiebreakStage?: string | null }>(
  rounds: readonly R[],
  roundNumber: number,
  winnerRounds: number,
  double?: { splitStart: boolean },
): R[][] {
  const own = matchChainOf(rounds, roundNumber);
  if (double && own[0]) {
    const heads = rounds.filter((r) => !r.koTiebreakStage);
    const beside = parallelBracketRound(heads, heads.indexOf(own[0]), double.splitStart);
    if (!beside) return [own];
    return [own[0], beside]
      .sort((a, b) => (a.koBracketType === "LOSER" ? 1 : 0) - (b.koBracketType === "LOSER" ? 1 : 0))
      .map((h) => matchChainOf(rounds, h.roundNumber));
  }
  const isFinal = (r: R) => !r.koTiebreakStage && (r.koBracketType ?? "WINNER") === "WINNER" && r.koRoundIndex === winnerRounds - 1;
  const isThird = (r: R) => !r.koTiebreakStage && r.koBracketType === "THIRD_PLACE";
  if (!own[0] || !(isFinal(own[0]) || isThird(own[0]))) return own.length > 0 ? [own] : [];
  const heads = [rounds.findLast(isFinal), rounds.findLast(isThird)].flatMap((r) => (r ? [r] : []));
  return heads.map((h) => matchChainOf(rounds, h.roundNumber));
}

/**
 * The tied matches a generation answers (slot and player ids), with the
 * names from the round's games (`roundPairings`); an id without a game keeps
 * the id as its name. A team match carries its Berlin count (`berlin`, game-1
 * home / away; src/lib/knockout/team-tiebreak.ts), kept for the resolver.
 */
export function hydrateTiedMatches(
  tiedMatches: unknown,
  roundPairings: readonly KoPairingData[],
): TiedMatchInfo[] {
  const nameLookup = new Map<string, string>();
  for (const p of roundPairings) {
    if (p.whitePlayer) nameLookup.set(p.whitePlayer.id, p.whitePlayer.name);
    if (p.blackPlayer) nameLookup.set(p.blackPlayer.id, p.blackPlayer.name);
  }
  const hydrated: TiedMatchInfo[] = (
    tiedMatches as Array<{
      slotNumber: number;
      whitePlayerId: string;
      blackPlayerId: string;
      berlin?: { white: number; black: number };
    }>
  ).map((m) => ({
    slotNumber: m.slotNumber,
    whitePlayerId: m.whitePlayerId,
    blackPlayerId: m.blackPlayerId,
    whitePlayerName: nameLookup.get(m.whitePlayerId) ?? m.whitePlayerId,
    blackPlayerName: nameLookup.get(m.blackPlayerId) ?? m.blackPlayerId,
    ...(m.berlin && typeof m.berlin.white === "number" && typeof m.berlin.black === "number"
      ? { berlin: { white: m.berlin.white, black: m.berlin.black } }
      : {}),
  }));
  return hydrated;
}
