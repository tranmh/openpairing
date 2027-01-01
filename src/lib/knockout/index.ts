// Core types
export type {
  KoStandalonePlayer,
  KoBracketSlot,
  KoMatch,
  KoRound,
  KoMatchResult,
  AdvanceResult,
  SlotWinner,
  KoRankingEntry,
  KoRoundResultInput,
  KoBracketType,
  KoGrandFinalMode,
  DoubleElimState,
  DoubleElimAdvanceResult,
} from "./types";

// Bracket operations
export {
  nearestPowerOf2,
  nextPowerOf2,
  standardBracketSeeding,
  buildBracketOrder,
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  buildOpponentHistory,
  resolveByes,
  buildNextRoundSlots,
  type OpponentHistory,
} from "./bracket";

// Placement bracket (Platzierungsbracket — nobody eliminated, every place decided)
export {
  PlacementBracketError,
  decodePlacementPlace,
  encodePlacementPath,
  placementBracketSize,
  generatePlacementRound1,
  generatePlacementNextRound,
  finalizePlacementBracket,
  generatePlacementRoundPairings,
  planPlacementBracket,
  planPlacementBracketStructure,
  placementRoundStructure,
  type PlacementBracketErrorCode,
  type PlacementResult,
  type PlacementNonPow2Policy,
  type PlacementBracketOptions,
  type PlacementLabel,
  type PlacementMatchKind,
  type PlacementMatchPlan,
  type PlacementSubBracket,
  type PlacementRound,
  type PlacementSlotResult,
  type PlacementBracketSizing,
  type PlacementBracketPlanInput,
  type PlacementBracketPlan,
  type PlacementSubBracketStructure,
  type PlacementRoundStructure,
} from "./placement-bracket";

// Seeding
export {
  seedByRating,
  toKoSeedingPlayers,
  seedRandomly,
  seedManually,
  seedPlayers,
} from "./seeding";

// Advancement
export {
  advancePlayers,
  createThirdPlaceSlots,
  advanceDoubleElimination,
  createGrandFinalSlots,
} from "./advancement";

// Double-elim round dispatcher
export {
  loserBracketHistory,
  planDoubleElimRounds,
  planGrandFinalAdvancement,
  type PrevDoubleElimRound,
  type NewDoubleElimRound,
  type DoubleElimDispatch,
  type GrandFinalAdvanceResult,
} from "./round-dispatch";

// Ranking
export {
  calculateKoRanking,
  calculateDoubleElimRanking,
  getKoRoundLabel,
  resolveKoTotalRounds,
} from "./ranking";
export type { KoTranslator, KoRoundsSources } from "./ranking";

// Round-label builder (knows about koBracketType + koTiebreakStage)
export { buildKoRoundLabel, doubleElimLabels, type DoubleElimLabels } from "./round-label";
// Placement per-match place-range label ("Platz 5–8", "Spiel um Platz 3", …)
export { buildPlacementLabel } from "./placement-label";

// Team knockout
export {
  type KoTeam,
  type KoTeamMatch,
  type KoTeamRound,
  type KoTeamMatchResult,
  type TeamKoGameRow,
  seedTeams,
  generateTeamBracket,
  generateTeamKoRoundPairings,
  buildTeamOpponentHistory,
  advanceTeams,
  aggregateTeamMatchResults,
} from "./team-knockout";

// A level team match: chain aggregation, Berlin count, unplayed matches, tiebreak matches (D3.5)
export {
  aggregateTeamAcrossTiebreakChain,
  berlinCount,
  teamUnplayedTiedSlots,
  teamTiebreakGames,
  type BerlinBoard,
  type BerlinMatch,
  type TeamTiebreakGame,
} from "./team-tiebreak";

// Tiebreak playoff system
export {
  nextTiebreakStage,
  gamesForStage,
  applyArmageddonScoring,
} from "./tiebreak-policy";

export {
  buildIndividualTiebreakPairings,
  buildTeamTiebreakPairings,
  type TiebreakPairingDraft,
} from "./tiebreak-round";

export {
  applyManualResolutions,
  applyManualTeamResolutions,
  resolveTiedResults,
  unplayedTiedSlots,
  withdrawnTieWalkovers,
  type ManualResolutionEntry,
} from "./manual-resolutions";

// Match-decided detection for multi-game KO matches
export {
  classifyMatch,
  summarizeKoRoundStatus,
  type MatchStatus,
  type KoRoundStatusSummary,
} from "./match-status";

// Tiebreak-chain aggregation: walks parent → child rounds when a
// tied match has spawned tiebreak sub-rounds.
export { aggregateAcrossTiebreakChain, armageddonSlots, latestGamesBySlot } from "./tiebreak-chain";

// Standings elimination outcome: folds tiebreak sub-rounds into their
// parent bracket round so ranks are keyed on true bracket depth.
export {
  buildKoEliminationOutcome,
  buildTeamKoEliminationOutcome,
  type KoStandingsRound,
  type TeamKoStandingsRound,
  type KoEliminationOutcome,
} from "./ko-standings-core";
