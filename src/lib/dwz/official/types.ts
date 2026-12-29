// src/lib/dwz/official/types.ts
//
// Types for the OFFICIAL DWZ evaluation engine — a 1:1 port of portal64godwz
// (`internal/utils/rating.go`). Deliberately kept separate from the unofficial
// preview engine in `src/lib/dwz/{types,formulas,calculator}.ts`: different
// algorithm, different rounding, different contract.
//
// Faithfulness note: the Go engine mutates `[]*PlayerGameData` in place across
// its calculation phases. The port keeps that shape — the calculator functions
// MUTATE the player objects you hand them (`newRating`, `points`,
// `expectedScore`, `gamesCount`, `jCoefficient`, `isIgnored`). Clone your input
// first if you need the originals.

/** Mirror of Go `utils.GameData`. */
export interface OfficialGameData {
  /** Opponent identity, used to resolve unrated opponents during iteration. */
  opponentId: number;
  /** Opponent rating; 0 means "unrated". */
  opponentRating: number;
  /** 1.0 = win, 0.5 = draw, 0.0 = loss. */
  result: number;
}

/** Mirror of Go `utils.PlayerGameData`. All fields default to Go zero values. */
export interface OfficialPlayerGameData {
  id: number;
  oldRating: number;
  newRating: number;
  age: number;
  jCoefficient: number;
  games: OfficialGameData[];
  points: number;
  expectedScore: number;
  gamesCount: number;
  averageOpponent: number;
  performanceRating: number;
  isIgnored: boolean;
}

/**
 * Builds an `OfficialPlayerGameData` with Go zero values for every field the
 * caller omits (Go struct literals do the same implicitly).
 */
export function createOfficialPlayerGameData(
  init: Partial<OfficialPlayerGameData> = {},
): OfficialPlayerGameData {
  return {
    id: 0,
    oldRating: 0,
    newRating: 0,
    age: 0,
    jCoefficient: 0,
    games: [],
    points: 0,
    expectedScore: 0,
    gamesCount: 0,
    averageOpponent: 0,
    performanceRating: 0,
    isIgnored: false,
    ...init,
  };
}

/** Mirror of Go `utils.RatingLookupTable`. */
export interface OfficialRatingLookupTable {
  /** rating difference → probability (rounded to 2 decimals). */
  probabilityMap: Map<number, number>;
  /** `"%.2f"`-formatted probability → rating difference. */
  peRatingMap: Map<string, number>;
}

/** Mirror of Go `utils.BotwinnikCalculator` / `utils.AljechinCalculator`. */
export interface OfficialCalculatorConfig {
  lookupTable: OfficialRatingLookupTable;
  maxIterations: number;
  roundTo: number;
  debugEnabled: boolean;
}
