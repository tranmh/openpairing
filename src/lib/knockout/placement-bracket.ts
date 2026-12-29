import {
  buildBracketOrder,
  generateKoRoundPairings,
  nextPowerOf2,
  type OpponentHistory,
} from "./bracket";
import type { KoBracketSlot, KoRankingEntry, KoRound } from "./types";

/**
 * ─── Placement bracket (Platzierungsbracket) ──────────────────────────────
 *
 * A placement bracket is a single-elimination bracket in which NOBODY is
 * eliminated: after every round the winners drop into the upper half of their
 * current place range and the losers into the lower half, and both halves keep
 * playing. After `log2(N)` rounds every place 1..N is decided by exactly one
 * player, and every player has played exactly one game per round.
 *
 * Core invariant — **the win/loss sequence IS the place**. Read a player's
 * results in round order as a binary number with `W = 0` and `L = 1`; the value
 * plus one is the final place:
 *
 *   W W W → 000₂ = 0 → place 1        L W W → 100₂ = 4 → place 5
 *   W W L → 001₂ = 1 → place 2        L L L → 111₂ = 7 → place 8
 *
 * See {@link decodePlacementPlace} / {@link encodePlacementPath}. The whole
 * engine is built around this bijection: a sub-bracket's `path` (the W/L prefix
 * that leads to it) determines its place range, and the ranking is produced by
 * decoding the complete path of every player.
 *
 * Seeding reuses the standard bracket order ({@link buildBracketOrder}), so
 * seeds 1 and 2 start in opposite halves of every sub-bracket they share and
 * can therefore only meet in the LAST round — in the 1–2 final exactly when
 * both have won every earlier round. (They can also meet in the last round of
 * another range if their result sequences are identical throughout, e.g. both
 * losing everything meets in the N-1/N decider — that is a consequence of the
 * mirrored structure, not a seeding flaw.)
 *
 * Match identity mirrors the KO conventions in `bracket.ts`: a round has
 * `bracketSize` slots numbered 1..bracketSize (sub-brackets occupy contiguous
 * blocks in place order) and `bracketSize / 2` matches whose `slotNumber` is
 * the pair index `floor((slot - 1) / 2) + 1` — the value that goes into
 * `Pairing.koBracketSlot`. Games within a match keep the existing
 * `koMatchNumber` semantics, because pairings are emitted by the shared
 * {@link generateKoRoundPairings} (see {@link generatePlacementRoundPairings}).
 *
 * Labels are returned as translation-free structured data
 * ({@link PlacementLabel}) — `{ type: "placement", placeFrom, placeTo, key }`.
 * i18n happens at display time; this module never produces a human string.
 *
 * ─── Non-power-of-two fields: place compression ───────────────────────────
 *
 * `nonPow2: "REJECT"` refuses any field that is not a power of two.
 *
 * `nonPow2: "BYES"` (default) pads the field to `nextPowerOf2(N)` with phantom
 * slots. Phantoms sit on the seeds `N..bracketSize-1`, which under the standard
 * bracket order are exactly the partners of the top `bracketSize - N` seeds —
 * so the round-1 byes go to the top seeds, as in the KO bracket. A bye counts
 * as a WIN in the sequence (the byed player advances into the upper half), so a
 * phantom always "loses" and drops into the lower half.
 *
 * **Chosen semantics: real players receive exactly the places 1..N, with no
 * gaps and no re-ranking step.** This is not a convention we impose after the
 * fact — it falls out of the structure, because the real/phantom occupancy of
 * every sub-bracket is fully determined by the seeding (it does not depend on
 * any result):
 *
 *   - a pair of two reals sends one real up and one real down;
 *   - a mixed pair sends the real up and a phantom down;
 *   - a phantom pair sends phantoms both ways.
 *
 * By induction, if a sub-bracket covering places `[a..b]` holds exactly the
 * `min(b, N) - a + 1` reals that the places `a..min(b, N)` need, then so do both
 * of its halves — provided reals and phantoms are never "bunched" (when reals
 * are the minority no two share a pair; when phantoms are the minority no two
 * share a pair). Round 1 satisfies this because a phantom seed `y ≥ N` is
 * always paired with seed `bracketSize - 1 - y ≤ bracketSize - 1 - N < N`, i.e.
 * with a real; the property is preserved down the recursion. The base case of
 * the induction is a single slot: place `p ≤ N` holds a real, place `p > N`
 * holds a phantom.
 *
 * Consequences worth knowing when wiring this into rounds generation:
 *   - decoded places need NO densification — `finalizePlacementBracket` simply
 *     drops phantoms and what is left is a permutation of 1..N;
 *   - a sub-bracket's real place range is `[placeFrom, effectivePlaceTo]` with
 *     `effectivePlaceTo = placeFrom + realPlayerCount - 1 = min(placeTo, N)`;
 *     labels use that clamped range ("Platz 9–10", not "Platz 9–16");
 *   - fully phantom sub-brackets (`placeFrom > N`) carry `label: null` and emit
 *     no pairings at all;
 *   - byes are cheap but not free: a player who drops into a thinly populated
 *     lower sub-bracket can collect several byes in a row and end up playing
 *     far fewer than `log2(bracketSize)` real games (for N = 9 the single
 *     round-1 loser takes place 9 after one game and three byes). That is the
 *     price of padding; the alternative would be extra games with no bearing on
 *     the final order.
 *
 * The compression property is property-tested for every field size 2..96 in
 * `__tests__/placement-bracket.test.ts` and was verified exhaustively up to
 * 1024 while designing this module.
 */

// ─── Errors ─────────────────────────────────────────────

export type PlacementBracketErrorCode =
  | "PLACEMENT_NON_POWER_OF_TWO"
  | "PLACEMENT_TOO_FEW_PLAYERS"
  | "PLACEMENT_DUPLICATE_PLAYER"
  | "PLACEMENT_INVALID_PLACE"
  | "PLACEMENT_MISSING_RESULT"
  | "PLACEMENT_INVALID_WINNER"
  | "PLACEMENT_BRACKET_COMPLETE"
  | "PLACEMENT_BRACKET_INCOMPLETE";

/**
 * i18n key (namespace `common`) per error code. API routes surface
 * `t(error.messageKey)`; the `message` carries the developer-facing detail.
 *
 * Exported so a test can assert every key actually exists in the bundles — an
 * error whose key is missing renders as the raw key to the arbiter.
 */
export const PLACEMENT_ERROR_KEYS: Record<PlacementBracketErrorCode, string> = {
  PLACEMENT_NON_POWER_OF_TWO: "placementBracketNonPowerOfTwo",
  PLACEMENT_TOO_FEW_PLAYERS: "placementBracketTooFewPlayers",
  PLACEMENT_DUPLICATE_PLAYER: "placementBracketDuplicatePlayer",
  PLACEMENT_INVALID_PLACE: "placementBracketInvalidPlace",
  PLACEMENT_MISSING_RESULT: "placementBracketMissingResult",
  PLACEMENT_INVALID_WINNER: "placementBracketInvalidWinner",
  PLACEMENT_BRACKET_COMPLETE: "placementBracketComplete",
  PLACEMENT_BRACKET_INCOMPLETE: "placementBracketIncomplete",
};

/** Typed error for every placement-bracket precondition violation. */
export class PlacementBracketError extends Error {
  readonly code: PlacementBracketErrorCode;
  /** i18n key under the `common` namespace. */
  readonly messageKey: string;

  constructor(code: PlacementBracketErrorCode, message: string) {
    super(message);
    this.name = "PlacementBracketError";
    this.code = code;
    this.messageKey = PLACEMENT_ERROR_KEYS[code];
  }
}

// ─── Types ──────────────────────────────────────────────

/** One round result from a player's point of view. A bye counts as `"W"`. */
export type PlacementResult = "W" | "L";

/** What to do when the field size is not a power of two. */
export type PlacementNonPow2Policy = "BYES" | "REJECT";

export interface PlacementBracketOptions {
  /** Default `"BYES"` — pad to `nextPowerOf2(N)` and give byes to top seeds. */
  nonPow2?: PlacementNonPow2Policy;
}

/**
 * Translation-free label descriptor for a sub-bracket / match. `key` is a hint
 * for the display layer (`knockout.placement.<key>` at wiring time):
 *
 *   `final`      places 1–2
 *   `thirdPlace` places 3–4
 *   `placeMatch` any other two-place decider ("Spiel um Platz 5")
 *   `placeSingle`a range holding a single real player ("Platz 9")
 *   `placeRange` a wider range still to be split ("Platz 5–8")
 */
export interface PlacementLabel {
  type: "placement";
  placeFrom: number;
  placeTo: number;
  key: "final" | "thirdPlace" | "placeMatch" | "placeSingle" | "placeRange";
}

/** Kind of a slot pair in a placement round. */
export type PlacementMatchKind =
  /** Two real players — a game to be played. */
  | "GAME"
  /** One real player + one phantom slot — auto-advance (counts as a win). */
  | "BYE"
  /** Two phantom slots — nothing is persisted for this pair. */
  | "EMPTY";

/** One slot pair of a placement round, keyed by its `koBracketSlot`. */
export interface PlacementMatchPlan {
  /** `koBracketSlot`: pair index within the round, 1..bracketSize/2. */
  slotNumber: number;
  roundIndex: number;
  subBracketIndex: number;
  /** Padded place range of the owning sub-bracket. */
  placeFrom: number;
  placeTo: number;
  /** Clamped, display-ready label of the owning sub-bracket (`null` if phantom-only). */
  label: PlacementLabel | null;
  playerAId: string | null;
  playerBId: string | null;
  /** Seed of side A / B (1 = top seed, 0 = phantom slot). */
  seedA: number;
  seedB: number;
  kind: PlacementMatchKind;
}

/** One sub-bracket: the players still competing for a contiguous place range. */
export interface PlacementSubBracket {
  /** 0-based index within the round; equals the numeric value of `path`. */
  index: number;
  /** W/L prefix leading here, round 1 first. */
  path: PlacementResult[];
  /** Padded place range (structural truth, drives the decode). */
  placeFrom: number;
  placeTo: number;
  /**
   * Highest place a REAL player can take here — `placeFrom + realPlayerCount - 1`
   * (equals `min(placeTo, playerCount)`; `placeFrom - 1` when fully phantom).
   */
  effectivePlaceTo: number;
  /** Number of real (non-phantom) players in this sub-bracket. */
  realPlayerCount: number;
  /** Display descriptor over the effective range; `null` when fully phantom. */
  label: PlacementLabel | null;
  /** Slots in bracket order; `playerId === null` marks a phantom slot. */
  slots: KoBracketSlot[];
}

/** One generated placement round. */
export interface PlacementRound {
  /** 0-based round index within the placement stage. */
  roundIndex: number;
  /** `log2(bracketSize)`. */
  totalRounds: number;
  /** Padded bracket size (a power of two). */
  bracketSize: number;
  /** Number of real players. */
  playerCount: number;
  subBrackets: PlacementSubBracket[];
  /**
   * All slots of the round in place order, `slotNumber` 1..bracketSize —
   * feed this to {@link generatePlacementRoundPairings}.
   */
  slots: KoBracketSlot[];
  /** All slot pairs of the round in slot order. */
  matches: PlacementMatchPlan[];
}

/** Winner of one decided placement match, keyed by `koBracketSlot`. */
export interface PlacementSlotResult {
  slotNumber: number;
  winnerId: string;
}

export interface PlacementBracketSizing {
  playerCount: number;
  bracketSize: number;
  totalRounds: number;
  /** Number of round-1 byes (= phantom slots) awarded to the top seeds. */
  byeCount: number;
}

export interface PlacementBracketPlanInput {
  /** Seed order — index 0 is the top seed. */
  playerIds: string[];
  /** `results[r]` = winners of round `r` (byes/phantom pairs omitted). */
  results: readonly (readonly PlacementSlotResult[])[];
  nonPow2?: PlacementNonPow2Policy;
}

export interface PlacementBracketPlan {
  playerCount: number;
  bracketSize: number;
  totalRounds: number;
  rounds: PlacementRound[];
  ranking: KoRankingEntry[];
}

/** Result-independent shape of one sub-bracket (see {@link placementRoundStructure}). */
export interface PlacementSubBracketStructure {
  index: number;
  path: PlacementResult[];
  placeFrom: number;
  placeTo: number;
  effectivePlaceTo: number;
  realPlayerCount: number;
  label: PlacementLabel | null;
  slotNumbers: number[];
  matchSlots: number[];
  matchKinds: PlacementMatchKind[];
}

/** Result-independent shape of one placement round. */
export interface PlacementRoundStructure {
  roundIndex: number;
  subBrackets: PlacementSubBracketStructure[];
}

// ─── Place decode / encode ──────────────────────────────

/**
 * Decode a player's W/L sequence (round 1 first) into the final place:
 * the sequence read as binary with `W = 0`, `L = 1`, plus one.
 */
export function decodePlacementPlace(sequence: readonly PlacementResult[]): number {
  let value = 0;
  for (const result of sequence) {
    value = value * 2 + (result === "L" ? 1 : 0);
  }
  return value + 1;
}

/** Inverse of {@link decodePlacementPlace}: the W/L sequence that yields `place`. */
export function encodePlacementPath(place: number, totalRounds: number): PlacementResult[] {
  const size = 2 ** totalRounds;
  if (!Number.isInteger(place) || place < 1 || place > size) {
    throw new PlacementBracketError(
      "PLACEMENT_INVALID_PLACE",
      `Place ${place} is outside a ${totalRounds}-round placement bracket (1..${size}).`,
    );
  }
  const path: PlacementResult[] = [];
  const value = place - 1;
  for (let bit = totalRounds - 1; bit >= 0; bit--) {
    path.push((value >> bit) & 1 ? "L" : "W");
  }
  return path;
}

// ─── Sizing ─────────────────────────────────────────────

/** Resolve padded bracket size, round count and bye count for a field. */
export function placementBracketSize(
  playerCount: number,
  options: PlacementBracketOptions = {},
): PlacementBracketSizing {
  if (!Number.isInteger(playerCount) || playerCount < 2) {
    throw new PlacementBracketError(
      "PLACEMENT_TOO_FEW_PLAYERS",
      `A placement bracket needs at least 2 players (received: ${playerCount}).`,
    );
  }
  const bracketSize = nextPowerOf2(playerCount);
  const policy = options.nonPow2 ?? "BYES";
  if (policy === "REJECT" && bracketSize !== playerCount) {
    throw new PlacementBracketError(
      "PLACEMENT_NON_POWER_OF_TWO",
      `A placement bracket configured with nonPow2="REJECT" needs a power-of-two field: ${playerCount} players would have to be padded to ${bracketSize}.`,
    );
  }
  return {
    playerCount,
    bracketSize,
    totalRounds: Math.log2(bracketSize),
    byeCount: bracketSize - playerCount,
  };
}

// ─── Round generation ───────────────────────────────────

interface SlotEntry {
  playerId: string | null;
  seed: number;
}

const PHANTOM: SlotEntry = { playerId: null, seed: 0 };

interface SubBracketSeed {
  path: PlacementResult[];
  entries: SlotEntry[];
}

/** Build the structured label for an effective place range. */
function placementLabel(placeFrom: number, placeTo: number): PlacementLabel {
  let key: PlacementLabel["key"];
  if (placeFrom === placeTo) key = "placeSingle";
  else if (placeFrom === 1 && placeTo === 2) key = "final";
  else if (placeFrom === 3 && placeTo === 4) key = "thirdPlace";
  else if (placeTo === placeFrom + 1) key = "placeMatch";
  else key = "placeRange";
  return { type: "placement", placeFrom, placeTo, key };
}

function buildRound(params: {
  roundIndex: number;
  totalRounds: number;
  bracketSize: number;
  playerCount: number;
  subs: SubBracketSeed[];
}): PlacementRound {
  const { roundIndex, totalRounds, bracketSize, playerCount, subs } = params;
  const slotsPerSub = bracketSize / subs.length;
  const subBrackets: PlacementSubBracket[] = [];
  const slots: KoBracketSlot[] = [];
  const matches: PlacementMatchPlan[] = [];

  subs.forEach((sub, index) => {
    const placeFrom = index * slotsPerSub + 1;
    const placeTo = placeFrom + slotsPerSub - 1;
    const realPlayerCount = sub.entries.filter((e) => e.playerId !== null).length;
    const effectivePlaceTo = placeFrom + realPlayerCount - 1;
    const label = realPlayerCount === 0 ? null : placementLabel(placeFrom, effectivePlaceTo);

    const subSlots: KoBracketSlot[] = sub.entries.map((entry, i) => ({
      slotNumber: index * slotsPerSub + i + 1,
      playerId: entry.playerId,
      seed: entry.seed,
    }));

    for (let i = 0; i < subSlots.length; i += 2) {
      const slotA = subSlots[i];
      const slotB = subSlots[i + 1];
      const kind: PlacementMatchKind =
        slotA.playerId !== null && slotB.playerId !== null
          ? "GAME"
          : slotA.playerId === null && slotB.playerId === null
            ? "EMPTY"
            : "BYE";
      matches.push({
        slotNumber: Math.floor((slotA.slotNumber - 1) / 2) + 1,
        roundIndex,
        subBracketIndex: index,
        placeFrom,
        placeTo,
        label,
        playerAId: slotA.playerId,
        playerBId: slotB.playerId,
        seedA: slotA.seed,
        seedB: slotB.seed,
        kind,
      });
    }

    subBrackets.push({
      index,
      path: sub.path,
      placeFrom,
      placeTo,
      effectivePlaceTo,
      realPlayerCount,
      label,
      slots: subSlots,
    });
    slots.push(...subSlots);
  });

  return {
    roundIndex,
    totalRounds,
    bracketSize,
    playerCount,
    subBrackets,
    slots,
    matches,
  };
}

/**
 * Generate round 1 of a placement bracket from seeded player IDs
 * (`playerIds[0]` = top seed). Seeding runs through the standard bracket order,
 * padding to `nextPowerOf2(N)` with phantom slots unless `nonPow2 === "REJECT"`.
 */
export function generatePlacementRound1(
  playerIds: string[],
  options: PlacementBracketOptions = {},
): PlacementRound {
  const unique = new Set(playerIds);
  if (unique.size !== playerIds.length) {
    throw new PlacementBracketError(
      "PLACEMENT_DUPLICATE_PLAYER",
      `Placement bracket seeding contains duplicate player IDs (${playerIds.length} entries, ${unique.size} distinct).`,
    );
  }

  const { bracketSize, totalRounds, playerCount } = placementBracketSize(
    playerIds.length,
    options,
  );

  const entries: SlotEntry[] = buildBracketOrder(bracketSize).map((seedIndex) =>
    seedIndex < playerCount ? { playerId: playerIds[seedIndex], seed: seedIndex + 1 } : PHANTOM,
  );

  return buildRound({
    roundIndex: 0,
    totalRounds,
    bracketSize,
    playerCount,
    subs: [{ path: [], entries }],
  });
}

/** Winner/loser of one slot pair. */
interface PairOutcome {
  winner: SlotEntry;
  loser: SlotEntry;
}

function resolvePair(
  round: PlacementRound,
  slotA: KoBracketSlot,
  slotB: KoBracketSlot,
  resultBySlot: Map<number, string>,
): PairOutcome {
  const a: SlotEntry = { playerId: slotA.playerId, seed: slotA.seed };
  const b: SlotEntry = { playerId: slotB.playerId, seed: slotB.seed };

  if (a.playerId === null && b.playerId === null) {
    return { winner: PHANTOM, loser: PHANTOM };
  }
  if (a.playerId === null || b.playerId === null) {
    // Bye: the real player advances into the upper half (counts as a win).
    return { winner: a.playerId !== null ? a : b, loser: PHANTOM };
  }

  const matchSlot = Math.floor((slotA.slotNumber - 1) / 2) + 1;
  const winnerId = resultBySlot.get(matchSlot);
  if (winnerId === undefined) {
    throw new PlacementBracketError(
      "PLACEMENT_MISSING_RESULT",
      `Missing result for placement match slot ${matchSlot} in round ${round.roundIndex + 1} (${a.playerId} vs ${b.playerId}).`,
    );
  }
  if (winnerId !== a.playerId && winnerId !== b.playerId) {
    throw new PlacementBracketError(
      "PLACEMENT_INVALID_WINNER",
      `Winner ${winnerId} did not play placement match slot ${matchSlot} in round ${round.roundIndex + 1} (${a.playerId} vs ${b.playerId}).`,
    );
  }
  return winnerId === a.playerId ? { winner: a, loser: b } : { winner: b, loser: a };
}

function indexResults(results: readonly PlacementSlotResult[]): Map<number, string> {
  const map = new Map<number, string>();
  for (const result of results) {
    map.set(result.slotNumber, result.winnerId);
  }
  return map;
}

/**
 * Generate the next placement round from the previous round plus its results.
 * Winners take the upper half of their sub-bracket's place range, losers the
 * lower half. Byes and phantom-only pairs need no result.
 */
export function generatePlacementNextRound(
  previous: PlacementRound,
  results: readonly PlacementSlotResult[],
): PlacementRound {
  if (previous.roundIndex >= previous.totalRounds - 1) {
    throw new PlacementBracketError(
      "PLACEMENT_BRACKET_COMPLETE",
      `Placement bracket is complete after ${previous.totalRounds} round(s) — call finalizePlacementBracket instead of generating round ${previous.roundIndex + 2}.`,
    );
  }

  const resultBySlot = indexResults(results);
  const subs: SubBracketSeed[] = [];

  for (const sub of previous.subBrackets) {
    const winners: SlotEntry[] = [];
    const losers: SlotEntry[] = [];
    for (let i = 0; i < sub.slots.length; i += 2) {
      const { winner, loser } = resolvePair(
        previous,
        sub.slots[i],
        sub.slots[i + 1],
        resultBySlot,
      );
      winners.push(winner);
      losers.push(loser);
    }
    subs.push(
      { path: [...sub.path, "W"], entries: winners },
      { path: [...sub.path, "L"], entries: losers },
    );
  }

  return buildRound({
    roundIndex: previous.roundIndex + 1,
    totalRounds: previous.totalRounds,
    bracketSize: previous.bracketSize,
    playerCount: previous.playerCount,
    subs,
  });
}

/**
 * Turn the results of the LAST placement round into the final ranking.
 *
 * Every sub-bracket of the last round holds two slots and decides two adjacent
 * places; the place itself is obtained by decoding the completed W/L path, so
 * the binary invariant is the single source of truth. Phantom slots are dropped
 * — by construction what remains is exactly the places 1..playerCount.
 */
export function finalizePlacementBracket(
  lastRound: PlacementRound,
  results: readonly PlacementSlotResult[],
): KoRankingEntry[] {
  if (lastRound.roundIndex !== lastRound.totalRounds - 1) {
    throw new PlacementBracketError(
      "PLACEMENT_BRACKET_INCOMPLETE",
      `Cannot finalize a placement bracket from round ${lastRound.roundIndex + 1} of ${lastRound.totalRounds}.`,
    );
  }

  const resultBySlot = indexResults(results);
  const entries: KoRankingEntry[] = [];

  for (const sub of lastRound.subBrackets) {
    const { winner, loser } = resolvePair(
      lastRound,
      sub.slots[0],
      sub.slots[1],
      resultBySlot,
    );
    const winnerPlace = decodePlacementPlace([...sub.path, "W"]);
    const loserPlace = decodePlacementPlace([...sub.path, "L"]);
    if (winner.playerId !== null) {
      entries.push({ playerId: winner.playerId, rank: winnerPlace });
    }
    if (loser.playerId !== null) {
      entries.push({ playerId: loser.playerId, rank: loserPlace });
    }
  }

  return entries.sort((a, b) => a.rank - b.rank);
}

// ─── Pairing emission ───────────────────────────────────

/**
 * Emit `Pairing`-shaped rows for a placement round, reusing the KO pairing
 * generator: slot pairs, `koBracketSlot` numbering, color alternation across
 * multi-game matches and colour-history balancing all behave identically.
 * Bye pairs produce a single auto-advance row; phantom-only pairs produce none.
 */
export function generatePlacementRoundPairings(
  round: PlacementRound,
  gamesPerMatch: number,
  opponentHistory?: OpponentHistory,
): KoRound {
  return generateKoRoundPairings(round.slots, gamesPerMatch, opponentHistory);
}

// ─── Whole-bracket planning ─────────────────────────────

/**
 * Play a whole placement bracket out from a complete result set — the one-shot
 * counterpart of {@link generatePlacementRound1} +
 * {@link generatePlacementNextRound} + {@link finalizePlacementBracket}
 * (identical output by construction).
 */
export function planPlacementBracket(input: PlacementBracketPlanInput): PlacementBracketPlan {
  const { bracketSize, totalRounds, playerCount } = placementBracketSize(
    input.playerIds.length,
    { nonPow2: input.nonPow2 },
  );
  if (input.results.length < totalRounds) {
    throw new PlacementBracketError(
      "PLACEMENT_MISSING_RESULT",
      `A ${playerCount}-player placement bracket needs results for ${totalRounds} round(s), received ${input.results.length}.`,
    );
  }

  const rounds: PlacementRound[] = [];
  let round = generatePlacementRound1(input.playerIds, { nonPow2: input.nonPow2 });
  for (;;) {
    rounds.push(round);
    if (round.roundIndex === totalRounds - 1) break;
    round = generatePlacementNextRound(round, input.results[round.roundIndex]);
  }

  return {
    playerCount,
    bracketSize,
    totalRounds,
    rounds,
    ranking: finalizePlacementBracket(round, input.results[totalRounds - 1]),
  };
}

/** Strip player identity from a round, leaving its result-independent shape. */
export function placementRoundStructure(round: PlacementRound): PlacementRoundStructure {
  return {
    roundIndex: round.roundIndex,
    subBrackets: round.subBrackets.map((sub) => ({
      index: sub.index,
      path: sub.path,
      placeFrom: sub.placeFrom,
      placeTo: sub.placeTo,
      effectivePlaceTo: sub.effectivePlaceTo,
      realPlayerCount: sub.realPlayerCount,
      label: sub.label,
      slotNumbers: sub.slots.map((s) => s.slotNumber),
      matchSlots: round.matches
        .filter((m) => m.subBracketIndex === sub.index)
        .map((m) => m.slotNumber),
      matchKinds: round.matches
        .filter((m) => m.subBracketIndex === sub.index)
        .map((m) => m.kind),
    })),
  };
}

/**
 * Plan the complete bracket skeleton for a field size — every round's
 * sub-brackets, place ranges, labels, slot numbers and which pairs are games,
 * byes or phantom-only. Result-independent (see the module doc comment): useful
 * for previews ("Bracketvorschau") and for validating a stage configuration
 * before any pairing exists.
 */
export function planPlacementBracketStructure(
  playerCount: number,
  options: PlacementBracketOptions = {},
): PlacementRoundStructure[] {
  const playerIds = Array.from({ length: playerCount }, (_, i) => `__seed${i + 1}__`);
  let round = generatePlacementRound1(playerIds, options);
  const structure: PlacementRoundStructure[] = [placementRoundStructure(round)];
  while (round.roundIndex < round.totalRounds - 1) {
    const results = round.matches
      .filter((m) => m.kind === "GAME")
      .map((m) => ({ slotNumber: m.slotNumber, winnerId: m.playerAId! }));
    round = generatePlacementNextRound(round, results);
    structure.push(placementRoundStructure(round));
  }
  return structure;
}
