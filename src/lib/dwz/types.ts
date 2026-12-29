// src/lib/dwz/types.ts
// Types for the unofficial DWZ preview module.
// All math lives in formulas.ts; orchestration and per-round snapshots in calculator.ts.
// Reference: DSB Wertungsordnung §3.5 (established players) and Anhang 1.2 (E coefficient).

export interface OpponentGame {
  /** Opponent's DWZ at the start of the tournament (Ro). */
  opponentRating: number;
  /** Player's score in this game: 1, 0.5, or 0. */
  score: number;
  /** Forfeit win/loss/double-forfeit — excluded from W, We, n per §B.1. */
  isForfeit: boolean;
  /** BYE / HALF_POINT_BYE / ZERO_POINT_BYE / NOT_PLAYED — excluded as well. */
  isBye: boolean;
  /** Round number this game belongs to (1-indexed). */
  roundNumber: number;
  /** Opponent's display name — only used to enrich the chart tooltip. */
  opponentName?: string;
}

export interface DwzCalcInput {
  /** Player's previous DWZ Ro. 0 / null means "unrated". */
  ratingOld: number;
  /** Player's previous DWZ index N0 (number of prior evaluations). */
  indexOld: number;
  /**
   * Player age in years at tournament start. null when birth date unknown —
   * we then assume J=15 (adult bracket) and skip youth acceleration.
   */
  age: number | null;
  /** Per-game results, in any order. Calculator filters non-evaluable games. */
  games: OpponentGame[];
}

export interface DwzSnapshot {
  ratingOld: number;
  /** New DWZ rounded to integer (or performance rating for unrated players). */
  ratingNew: number;
  /** ratingNew - ratingOld. For first-DWZ assignments, equal to ratingNew. */
  delta: number;
  /** n — number of evaluable games this tournament. */
  gamesCounted: number;
  /** Index after the tournament: indexOld + 1 (the index counts evaluations, not games). */
  indexNew: number;
  /** Development coefficient E used. 0 for unrated/insufficient. */
  E: number;
  /** Expected score over evaluable games. */
  We: number;
  /** Actual score over evaluable games. */
  W: number;
  /**
   * "Erst-DWZ" — the player had no prior DWZ and earned a first one via the
   * tournament. Per §3.4 they need ≥5 opponents-with-DWZ to be assigned one.
   */
  isFirstDwz: boolean;
  /**
   * True when no rating could be computed yet:
   *  - unrated player with <5 evaluable games against rated opponents, or
   *  - rated player with no evaluable games.
   * UI shows "—" in this case.
   */
  insufficient: boolean;
}

/** Per-round entry for the history chart. */
export interface DwzHistoryRow {
  roundNumber: number;
  /** Cumulative snapshot at the end of this round. null until first evaluable game. */
  snapshot: DwzSnapshot | null;
  /** This round's game (for the tooltip). null on byes. */
  game: OpponentGame | null;
}
