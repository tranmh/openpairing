// src/lib/dwz/official/index.ts
//
// The OFFICIAL DWZ evaluation engine — a faithful TypeScript port of the Go
// implementation in portal64godwz (`internal/utils/rating.go` plus the pure
// helpers from `internal/services/evaluation_service.go`).
//
// This is a SEPARATE engine from the unofficial DWZ preview in
// `src/lib/dwz/{formulas,calculator}.ts`. Nothing here imports from or
// overrides that module; names are prefixed (`official*`, `botwinnik*`,
// `aljechin*`) so both can be used side by side.
//
// Typical use:
//
//   const table = buildOfficialLookupTable();
//   const calculator = createBotwinnikCalculator(table);
//   botwinnikCalculate(calculator, players); // mutates `players` in place
//
// See lookup-table.ts for the (important) caveat that the shipped table is a
// generated logistic approximation, not the DSB cmapValues table.

export {
  createOfficialLookupTable,
  loadOfficialLookupTable,
  buildOfficialLookupTable,
  getOfficialProbability,
  getOfficialPERating,
  OFFICIAL_RATING_DIFF_CLAMP,
  OFFICIAL_PE_EXTREME,
} from "./lookup-table";

export {
  createBotwinnikCalculator,
  botwinnikPrepare,
  botwinnikStage1,
  botwinnikStage2,
  botwinnikMainIteration,
  botwinnikHandleIgnoredPlayers,
  botwinnikCalculateNewRatings,
  botwinnikCalculate,
} from "./botwinnik";

export {
  createAljechinCalculator,
  aljechinPrepare,
  aljechinStage1,
  aljechinStage2,
  aljechinMainIteration,
  aljechinHandleIgnoredPlayers,
  aljechinCalculateNewRatings,
  aljechinCalculate,
  calculateAljechinDampening,
} from "./aljechin";

export {
  calculateOfficialPerformanceRating,
  OfficialPerformanceRatingError,
} from "./performance";

export {
  officialGetPlayerRating,
  officialCalculateDevelopmentCoefficient,
  officialCalculateAljechinChangeFactor,
  OFFICIAL_DEFAULT_RATING,
} from "./coefficients";
export type {
  OfficialPlayerRatings,
  OfficialRatingSystem,
} from "./coefficients";

export { goFormatFixed, goRound, goTruncToInt } from "./go-numerics";

export { createOfficialPlayerGameData } from "./types";
export type {
  OfficialGameData,
  OfficialPlayerGameData,
  OfficialRatingLookupTable,
  OfficialCalculatorConfig,
} from "./types";

export {
  evaluateOfficialDwz,
  runOfficialEvaluation,
  parseOfficialDwzAlgorithm,
  OFFICIAL_DWZ_ALGORITHMS,
  DEFAULT_OFFICIAL_DWZ_ALGORITHM,
  OFFICIAL_FIRST_RATING_MIN_GAMES,
} from "./evaluate-tournament";
export type {
  OfficialDwzAlgorithm,
  OfficialDwzEvaluation,
  OfficialDwzInput,
  OfficialDwzPlayerInput,
  OfficialDwzReason,
  OfficialDwzRow,
} from "./evaluate-tournament";
