import type { GameResult } from "@/generated/prisma/client";
import type { GeneratedPairing, PairingPlayer, PastGame } from "./types";
import { bakuGroupAEnd, bakuVirtualPoints } from "./acceleration";
import { buildOpponentHistory } from "./rematch-check";

/**
 * Swiss subgroup pairing preference — soft post-engine pass.
 * See docs/plans/swiss-subgroup-pairing-preference.md.
 *
 * Neither bbpPairings nor JaVaFo can express "prefer an opponent from the
 * same subgroup" (TRF only knows hard 260 prohibitions), so the preference
 * runs AFTER the engine: within sets of pairings whose four players are all
 * tied on the engine-relevant score, opponents are re-matched by priority:
 * first players WITHOUT a subgroup are matched against each other, then
 * subgroup members within their own subgroup. Everything the engine decided
 * across score groups — floats, byes, who plays at all — is left untouched,
 * so the output stays a legal Dutch pairing with a locally improved
 * opponent choice.
 *
 * A swap is accepted only when the two replacement pairs
 *   - strictly improve the objective, compared lexicographically:
 *     (1) pairs of two unassigned players, then (2) same-subgroup pairs,
 *   - are no rematch (color-agnostic, over the same completed rounds the
 *     engine saw),
 *   - violate no forbidden pair and no club-protection group, and
 *   - admit a C.04-legal color assignment for both players (color
 *     difference stays within ±2, no three identical colors in a row).
 *
 * Color histories count only PLAYED games (forfeits, byes and absences do
 * not assign a color, per FIDE C.04.2), computed from the completed rounds'
 * stored results rather than the engine's numeric game history.
 */

/** One prior-round game as stored on the Pairing row. */
export interface PriorRoundGame {
  whitePlayerId: string;
  blackPlayerId: string | null;
  result: GameResult;
}

export interface PriorRound {
  roundNumber: number;
  pairings: PriorRoundGame[];
}

export interface SubgroupPreferenceArgs {
  /** The engine's pairings for the round being generated (no bye rows). */
  pairings: GeneratedPairing[];
  /** Player id → subgroup id; missing or null = unassigned. */
  subgroupByPlayer: Map<string, string | null>;
  /**
   * Player id → engine-relevant score BEFORE the target round: cumulative
   * game points from the same completed rounds the engine paired on, plus
   * any acceleration virtual points (see computeAccelerationVirtualPoints).
   */
  scoreByPlayer: Map<string, number>;
  /** Completed prior rounds (the engine's game history, with results). */
  priorRounds: PriorRound[];
  /** Manually forbidden player pairs (database ids). */
  forbiddenPairs?: Array<[string, string]>;
  /**
   * Club-protection groups for the round being paired, already pruned of
   * released players (as handed to the engine via buildPairingControls).
   */
  clubGroups?: Array<string[]>;
}

export interface SubgroupPreferenceResult {
  pairings: GeneratedPairing[];
  /** Number of 2-opt swaps applied. */
  swapsApplied: number;
  /** Same-subgroup pairs in the returned pairing set. */
  sameSubgroupPairs: number;
  /** Pairs of two players without a subgroup in the returned pairing set. */
  ungroupedPairs: number;
}

type Color = "W" | "B";

interface ColorState {
  /** #White − #Black over played games. */
  diff: number;
  /** Colors of played games, oldest first. */
  history: Color[];
}

/** Results that assign a color per FIDE C.04.2 (played over the board). */
const PLAYED_RESULTS: ReadonlySet<GameResult> = new Set([
  "WHITE_WIN",
  "BLACK_WIN",
  "DRAW",
]);

function buildColorStates(priorRounds: PriorRound[]): Map<string, ColorState> {
  const states = new Map<string, ColorState>();
  const get = (id: string): ColorState => {
    let s = states.get(id);
    if (!s) {
      s = { diff: 0, history: [] };
      states.set(id, s);
    }
    return s;
  };
  const rounds = [...priorRounds].sort((a, b) => a.roundNumber - b.roundNumber);
  for (const round of rounds) {
    for (const g of round.pairings) {
      if (!g.whitePlayerId || !g.blackPlayerId) continue;
      if (!PLAYED_RESULTS.has(g.result)) continue;
      const w = get(g.whitePlayerId);
      w.diff += 1;
      w.history.push("W");
      const b = get(g.blackPlayerId);
      b.diff -= 1;
      b.history.push("B");
    }
  }
  return states;
}

const EMPTY_COLOR_STATE: ColorState = { diff: 0, history: [] };

function lastTwoSame(state: ColorState): Color | null {
  const h = state.history;
  if (h.length >= 2 && h[h.length - 1] === h[h.length - 2]) {
    return h[h.length - 1];
  }
  return null;
}

/**
 * Whether giving `color` to a player with `state` violates a C.04 absolute
 * color criterion (±2 color-difference band, three same colors in a row).
 */
function colorIsLegal(state: ColorState, color: Color): boolean {
  if (color === "W" && state.diff + 1 > 2) return false;
  if (color === "B" && state.diff - 1 < -2) return false;
  const repeated = lastTwoSame(state);
  if (repeated && repeated === color) return false;
  return true;
}

/** Due color + preference strength (3 absolute > 2 strong > 1 mild > 0 none). */
function colorPreference(state: ColorState): { due: Color | null; strength: number } {
  const repeated = lastTwoSame(state);
  if (Math.abs(state.diff) >= 2 || repeated) {
    const due: Color =
      state.diff > 0 ? "B" : state.diff < 0 ? "W" : repeated === "W" ? "B" : "W";
    return { due, strength: 3 };
  }
  if (state.diff !== 0) {
    return { due: state.diff > 0 ? "B" : "W", strength: 2 };
  }
  const last = state.history[state.history.length - 1];
  if (last) {
    return { due: last === "W" ? "B" : "W", strength: 1 };
  }
  return { due: null, strength: 0 };
}

/**
 * Orient an unordered pair (first, second) into a white/black seating, or
 * null when neither orientation is legal. When both orientations are legal
 * the player with the stronger color preference is satisfied; `first` wins
 * remaining ties (callers pass the players in a deterministic order).
 */
export function orientPair(
  first: string,
  second: string,
  colorStates: Map<string, ColorState>,
): GeneratedPairing | null {
  const a = colorStates.get(first) ?? EMPTY_COLOR_STATE;
  const b = colorStates.get(second) ?? EMPTY_COLOR_STATE;
  const firstWhiteLegal = colorIsLegal(a, "W") && colorIsLegal(b, "B");
  const secondWhiteLegal = colorIsLegal(b, "W") && colorIsLegal(a, "B");
  if (!firstWhiteLegal && !secondWhiteLegal) return null;
  if (firstWhiteLegal && !secondWhiteLegal) return { white: first, black: second };
  if (!firstWhiteLegal && secondWhiteLegal) return { white: second, black: first };

  const prefA = colorPreference(a);
  const prefB = colorPreference(b);
  // Satisfy the stronger preference; `first` wins ties.
  const satisfyA =
    prefA.due !== null && (prefB.due === null || prefA.strength >= prefB.strength);
  if (satisfyA && prefA.due) {
    return prefA.due === "W" ? { white: first, black: second } : { white: second, black: first };
  }
  if (prefB.due) {
    return prefB.due === "W" ? { white: second, black: first } : { white: first, black: second };
  }
  return { white: first, black: second };
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Acceleration virtual points for the round being paired, mirroring the
 * definition trf-writer's applyControls hands the engine (TRF code 250 /
 * XXA): BAKU is the FIDE method of `acceleration.ts` (GA fixed by round 1,
 * 1 point in the first half of the accelerated rounds, ½ in the rest),
 * STANDARD (Haley) gives the top half +1 in rounds 1–2. `playersInOrder`
 * must be the full pairing-number order (startingRank order, withdrawn
 * included) — the same array the TRF is written from; `gameHistory` and
 * `roundOneParticipantIds` the same the TRF writer gets (Baku's GA).
 */
export function computeAccelerationVirtualPoints(
  accelerationType: "BAKU" | "STANDARD" | undefined,
  totalRounds: number,
  targetRound: number,
  playersInOrder: Pick<PairingPlayer, "id" | "withdrawn">[],
  gameHistory: readonly (readonly PastGame[])[] = [],
  roundOneParticipantIds?: ReadonlySet<string>,
): Map<string, number> {
  const bonus = new Map<string, number>();
  if (!accelerationType) return bonus;
  if (accelerationType === "BAKU") {
    const points = bakuVirtualPoints(totalRounds, targetRound);
    if (points <= 0) return bonus;
    const end = bakuGroupAEnd(playersInOrder, gameHistory, roundOneParticipantIds);
    for (let i = 0; i < end; i++) bonus.set(playersInOrder[i].id, points);
    return bonus;
  }
  const topHalf = Math.floor(playersInOrder.length / 2);
  if (topHalf <= 0 || targetRound > 2) return bonus;
  for (let i = 0; i < topHalf; i++) {
    bonus.set(playersInOrder[i].id, 1);
  }
  return bonus;
}

/** 1 when both players carry the same (non-null) subgroup, else 0. */
function sameSubgroup(
  a: string,
  b: string,
  subgroupByPlayer: Map<string, string | null>,
): number {
  const ga = subgroupByPlayer.get(a);
  if (!ga) return 0;
  return subgroupByPlayer.get(b) === ga ? 1 : 0;
}

/** 1 when neither player carries a subgroup, else 0. */
function bothUnassigned(
  a: string,
  b: string,
  subgroupByPlayer: Map<string, string | null>,
): number {
  return !subgroupByPlayer.get(a) && !subgroupByPlayer.get(b) ? 1 : 0;
}

/**
 * Objective of a set of pairs, compared lexicographically: unassigned-vs-
 * unassigned pairs first (players without a subgroup are matched against
 * each other before anything else), then same-subgroup pairs.
 */
interface Objective {
  ungrouped: number;
  same: number;
}

function objectiveOf(
  pairs: Array<[string, string]>,
  subgroupByPlayer: Map<string, string | null>,
): Objective {
  let ungrouped = 0;
  let same = 0;
  for (const [a, b] of pairs) {
    ungrouped += bothUnassigned(a, b, subgroupByPlayer);
    same += sameSubgroup(a, b, subgroupByPlayer);
  }
  return { ungrouped, same };
}

/** Positive when `x` is strictly better than `y`. */
function compareObjective(x: Objective, y: Objective): number {
  return x.ungrouped !== y.ungrouped ? x.ungrouped - y.ungrouped : x.same - y.same;
}

/**
 * Apply the soft subgroup preference to an engine-generated round.
 * Deterministic: identical inputs produce identical outputs (stable sweep
 * order, first improving swap per step). Pairings that contain players of
 * unequal score — i.e. anything involving an engine float — are never
 * modified; the pass exclusively re-matches within fully tied sets.
 */
export function applySubgroupPreference(
  args: SubgroupPreferenceArgs,
): SubgroupPreferenceResult {
  const { subgroupByPlayer, scoreByPlayer } = args;

  const summarize = (pairs: GeneratedPairing[]) => {
    const o = objectiveOf(
      pairs.map((p) => [p.white, p.black]),
      subgroupByPlayer,
    );
    return { sameSubgroupPairs: o.same, ungroupedPairs: o.ungrouped };
  };

  // Nothing to prefer: fewer than two assigned players can never form a
  // same-subgroup pair beyond what already exists.
  const assigned = new Set<string>();
  for (const [id, g] of subgroupByPlayer) if (g) assigned.add(id);
  if (assigned.size < 2) {
    return {
      pairings: args.pairings,
      swapsApplied: 0,
      ...summarize(args.pairings),
    };
  }

  const history = buildOpponentHistory(args.priorRounds);
  const colorStates = buildColorStates(args.priorRounds);

  const forbidden = new Set<string>();
  for (const [a, b] of args.forbiddenPairs ?? []) forbidden.add(pairKey(a, b));

  const clubIndexByPlayer = new Map<string, number>();
  (args.clubGroups ?? []).forEach((group, idx) => {
    for (const id of group) clubIndexByPlayer.set(id, idx);
  });

  const pairIsAllowed = (a: string, b: string): boolean => {
    if (history.get(a)?.has(b)) return false;
    if (forbidden.has(pairKey(a, b))) return false;
    const club = clubIndexByPlayer.get(a);
    if (club !== undefined && clubIndexByPlayer.get(b) === club) return false;
    return true;
  };

  // Swap classes: index groups of pairings whose players are all tied.
  // A pairing whose two players differ in score contains an engine float
  // and is excluded outright.
  const pairings = args.pairings.map((p) => ({ ...p }));
  const classByScore = new Map<number, number[]>();
  pairings.forEach((p, idx) => {
    const sw = scoreByPlayer.get(p.white);
    const sb = scoreByPlayer.get(p.black);
    if (sw === undefined || sb === undefined || sw !== sb) return;
    const list = classByScore.get(sw);
    if (list) list.push(idx);
    else classByScore.set(sw, [idx]);
  });

  let swapsApplied = 0;

  for (const indexes of classByScore.values()) {
    if (indexes.length < 2) continue;
    // Each accepted swap strictly increases the class's objective
    // (lexicographic, both components bounded by the class size) — so this
    // terminates.
    let improved = true;
    while (improved) {
      improved = false;
      outer: for (let x = 0; x < indexes.length - 1; x++) {
        for (let y = x + 1; y < indexes.length; y++) {
          const i = indexes[x];
          const j = indexes[y];
          const p1 = pairings[i];
          const p2 = pairings[j];
          const current = objectiveOf(
            [
              [p1.white, p1.black],
              [p2.white, p2.black],
            ],
            subgroupByPlayer,
          );
          // Both pairs already ideal (each unassigned-vs-unassigned or
          // same-subgroup): nothing to gain.
          if (current.ungrouped + current.same === 2) continue;

          // Two alternative re-matchings of the four players.
          const alternatives: Array<[[string, string], [string, string]]> = [
            [
              [p1.white, p2.white],
              [p1.black, p2.black],
            ],
            [
              [p1.white, p2.black],
              [p1.black, p2.white],
            ],
          ];

          let best: {
            pairs: [GeneratedPairing, GeneratedPairing];
            objective: Objective;
          } | null = null;
          for (const [pairA, pairB] of alternatives) {
            const objective = objectiveOf([pairA, pairB], subgroupByPlayer);
            if (compareObjective(objective, current) <= 0) continue;
            if (best && compareObjective(objective, best.objective) <= 0) continue;
            if (!pairIsAllowed(pairA[0], pairA[1])) continue;
            if (!pairIsAllowed(pairB[0], pairB[1])) continue;
            const orientedA = orientPair(pairA[0], pairA[1], colorStates);
            if (!orientedA) continue;
            const orientedB = orientPair(pairB[0], pairB[1], colorStates);
            if (!orientedB) continue;
            best = { pairs: [orientedA, orientedB], objective };
          }

          if (best) {
            pairings[i] = best.pairs[0];
            pairings[j] = best.pairs[1];
            swapsApplied++;
            improved = true;
            break outer;
          }
        }
      }
    }
  }

  return { pairings, swapsApplied, ...summarize(pairings) };
}
