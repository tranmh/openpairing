// ─── Core Knockout Types ────────────────────────────────

/** A player in a standalone knockout tournament. */
export interface KoStandalonePlayer {
  playerId: string;
  rating: number;
  seed: number; // manual seed order (1 = top seed)
  /** BY_RATING tie-break: the starting-order key (`getSortKey`). */
  sortKey?: (number | string)[];
}

/** A bracket slot representing one position in the bracket. */
export interface KoBracketSlot {
  slotNumber: number; // 1-based position in bracket
  playerId: string | null; // null = bye
  seed: number; // seed number for display (1 = top seed)
}

/** A single game within a K.O. round. */
export interface KoMatch {
  slotNumber: number; // bracket slot (determines advancement path)
  whitePlayerId: string;
  blackPlayerId: string | null; // null = bye (auto-advance)
  boardNumber: number;
  matchNumber: number; // game number within multi-game match (1-based)
}

/** All matches in one K.O. round. */
export interface KoRound {
  matches: KoMatch[];
}

/**
 * Aggregated per-PLAYER result of a multi-game KO match.
 *
 * `playerAId`/`playerBId` are the white and black players of game 1 (the
 * smallest koMatchNumber for the slot). Subsequent games alternate
 * colors, so per-color aggregation is wrong — every game's score is
 * attributed to the correct player based on who was white THAT game.
 */
export interface KoMatchResult {
  slotNumber: number;
  playerAId: string;
  playerBId: string;
  playerAScore: number; // aggregate score for player A across all games
  playerBScore: number; // aggregate score for player B across all games
  /**
   * Who a match still level after its Armageddon goes to, when that is NOT
   * player B: the arbiter gave player A the black pieces of the Armageddon
   * game. Absent = player B (game 1's black, black in the Armageddon too).
   */
  levelGoesTo?: string;
}

/**
 * Winner of one decided match, keyed by the bracket slot it was played in.
 * The explicit slot attribution is load-bearing: manually resolved tied
 * matches are appended to the flat `winners` array AFTER the decisive ones,
 * so zipping `winners[i]` positionally against the match-result order
 * misattributes every later winner. Consumers that need to know WHICH slot
 * a winner advanced from must read `winnersBySlot`.
 */
export interface SlotWinner {
  slotNumber: number;
  winnerId: string;
}

/** Result of advancing players after a completed round. */
export interface AdvanceResult {
  winners: string[];
  losers: string[];
  /** Winners paired with the bracket slot they won — see `SlotWinner`. */
  winnersBySlot: SlotWinner[];
  nextSlots: KoBracketSlot[];
  /**
   * Matches that ended tied (aggregate score equal). These do NOT auto-
   * resolve by color — the caller must either generate a tiebreak round or
   * surface an error for manual resolution. Empty for fully-decisive rounds.
   */
  tiedMatches: KoMatchResult[];
}

/** Final ranking entry for a K.O. tournament. */
export interface KoRankingEntry {
  playerId: string;
  rank: number;
}

/** Round result input for ranking calculation. */
export interface KoRoundResultInput {
  roundIndex: number; // 0-based (0 = first K.O. round)
  losers: string[]; // players eliminated this round
}

/** Bracket type for distinguishing winner/loser brackets in double elimination. */
export type KoBracketType =
  | "WINNER"
  | "LOSER"
  | "GRAND_FINAL"
  | "GRAND_FINAL_RESET"
  | "THIRD_PLACE";

/**
 * Grand-final variant for DOUBLE_ELIMINATION. Mirrors the Prisma
 * `KoGrandFinalMode` enum.
 *
 *   SINGLE_FINAL  — GF1 winner is champion (no rematch).
 *   BRACKET_RESET — if the loser-bracket player wins GF1, schedule a single
 *                   reset round (GF2); reset winner is champion.
 */
export type KoGrandFinalMode = "SINGLE_FINAL" | "BRACKET_RESET";

/** State tracker for double elimination brackets. */
export interface DoubleElimState {
  winnerSlots: KoBracketSlot[];
  loserSlots: KoBracketSlot[];
  winnerRoundIndex: number;
  loserRoundIndex: number;
}

/** Result of double elimination advancement for one round. */
export interface DoubleElimAdvanceResult {
  /** Next winner bracket slots (empty if winner bracket is done). */
  nextWinnerSlots: KoBracketSlot[];
  /** Next loser bracket slots (empty if loser bracket is done). */
  nextLoserSlots: KoBracketSlot[];
  /** IDs eliminated this round (lost in loser bracket). */
  eliminated: string[];
  /** True if both brackets have exactly 1 player remaining → grand final. */
  grandFinal: boolean;
}
