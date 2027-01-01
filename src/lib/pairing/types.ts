export interface PairingEngine {
  generatePairings(input: PairingInput): Promise<PairingOutput>;
  generatePairingsWithTrf?(
    input: PairingInput,
    cumulativeScores: Map<string, number>
  ): Promise<PairingOutput>;
}

export interface PairingInput {
  players: PairingPlayer[];
  gameHistory: PastGame[][]; // gameHistory[0] = round 1, gameHistory[1] = round 2, etc.
  controls?: PairingControls;
  /**
   * The scores the rounds are paired by, when they are not the 1 / ½ / 0 sum
   * of `gameHistory` (encounters, src/lib/encounter/points.ts): entry r = the
   * table points before round r + 1, up to the round to pair. The TRF keeps
   * the 1 / ½ / 0 results — the engines check the points column against them —
   * and moves each player to their score group with virtual points (code 250).
   */
  scoreHistory?: readonly ReadonlyMap<string, number>[];
}

export interface PairingControls {
  /** Initial color for player 1 in round 1 */
  initialColor?: "W" | "B";
  /** Acceleration type — BAKU (FIDE C.04.7 Baku method, see `acceleration.ts`) or STANDARD (Haley: +1 game point to top half in rounds 1–2) */
  accelerationType?: "BAKU" | "STANDARD";
  /** Total tournament rounds — needed to compute acceleration range */
  totalRounds?: number;
  /** The participants of round 1 when round 1 itself is being paired: the
   *  active players, a player with a requested bye included (the TRF marks
   *  him absent). Baku fixes its group GA from them (C.04.7 Art. 1.2); from
   *  round 2 on the round-1 history says who they were. */
  roundOneParticipantIds?: ReadonlySet<string>;
  /** Manually defined forbidden player pairs (database IDs) */
  forbiddenPairs?: Array<[string, string]>;
  /** Groups of player IDs in same club (for club protection). When
   *  Vereinsschutz thresholds are configured, this set has already been
   *  pruned of released players for the round being paired. */
  clubGroups?: Array<string[]>;
  /** Player IDs released from club-protection for the round being paired.
   *  Computed by buildPairingControls. Carried through so trf-writer can
   *  ignore them when emitting the 260 prohibited-pairing block, and so
   *  diagnostics/logs can show who was released. */
  releasedPlayerIds?: Set<string>;
  /** Pairing algorithm — DUTCH (default) or BURSTEIN (bbpPairings only) */
  algorithm?: "DUTCH" | "BURSTEIN";
}

export interface PairingPlayer {
  id: string;
  rating: number;
  withdrawn?: boolean;
}

export interface PastGame {
  white: string; // player id
  black: string; // player id ("" for bye)
  result: number; // 1 = white win, 0.5 = draw, 0 = black win (from white's perspective)
  /** Black's points from the game. Defaults to 1 - result (zero-sum); must be
   *  set explicitly for non-zero-sum results like DOUBLE_FORFEIT / NOT_PLAYED
   *  where BOTH players score 0. */
  blackScore?: number;
  /** The scheduled game was not played over the board (a forfeit, a double
   *  forfeit, "½–½ without play"; not NOT_PLAYED, which the converter
   *  cannot tell from a game still to be played — `roundsToPastGames`). FIDE
   *  C.04.2 Art. 3.4 / 3.5: it gives neither player a colour, and the two may
   *  be paired again. The engine TRF writes it with the TRF16 codes `+` / `-`
   *  (`trf-writer.ts`). Absent = played. */
  unplayed?: boolean;
}

export interface PairingOutput {
  pairings: GeneratedPairing[];
  byes: GeneratedBye[];
}

export interface GeneratedPairing {
  white: string; // player id
  black: string; // player id
}

export interface GeneratedBye {
  player: string; // player id
}
