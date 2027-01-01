// src/lib/tiebreak/types.ts
import type {
  GameResult,
  PairingsAccordingTo,
  SortingDisplay,
  TiebreakType,
  UnratedHandling,
} from "@/generated/prisma/client";
import type { DwzSnapshot } from "@/lib/dwz/types";
import type { EloSnapshot } from "@/lib/fide/elo-change";
import type { EncounterConfig } from "@/lib/encounter/config";

export interface PlayerData {
  id: string;
  name: string;
  ratingNational: number;
  ratingInternational: number;
  /** Snapshot taken at R1 generation; null pre-R1 or for legacy data. */
  ratingNationalAtStart: number | null;
  ratingInternationalAtStart: number | null;
  startingRank: number;
  rankCorrection: number | null;
  pointsAdd: number | null;
  /** DWZ index N0 — number of prior evaluations. Used for the unofficial DWZ preview. */
  dwzIndex: number | null;
  /**
   * FIDE K-factor — used for the unofficial Elo-change preview. Optional for
   * back-compat with callers/tests that pre-date it; null/absent → DEFAULT_K.
   */
  kFactor?: number | null;
  /** Birth date — used to derive age for the DWZ E-coefficient (J bracket, youth acceleration). */
  birthDate: Date | null;
  /**
   * Whether the player is currently active in the tournament. Optional for
   * backward compatibility (absent = active). A withdrawn player keeps every
   * game played at the board and the byes / forfeits scored before the
   * withdrawal; byes / forfeits of rounds after it credit nothing
   * (`tiebreak/withdrawal.ts`).
   */
  active?: boolean;
}

export interface RoundData {
  roundNumber: number;
  /**
   * Written with a whole schedule (round robin, WAM group phase), so a
   * withdrawn player has rows after the withdrawal (`isScheduledRound`).
   * Also the "pre-determined pairings" of FIDE C.07 art. 15.2: a forfeit
   * there counts as a game in Buchholz / Sonneborn-Berger / direct encounter
   * (`unplayed-rounds.ts`). Absent = paired on its own (Swiss, art. 16).
   */
  scheduled?: boolean;
  /**
   * A round of encounters: several games per pairing, scored by
   * `TournamentSettings.encounter` (`round-points.ts`). Absent = ordinary games.
   */
  encounter?: boolean;
  /**
   * The factor its points count with: the weight of the round's section
   * (`Tournament.roundPhases`, src/lib/round-phases/phases.ts). Absent = 1.
   */
  weight?: number;
  pairings: PairingData[];
}

/**
 * Optional narrowing for `calculateStandings` / `calculateTeamStandings`
 * (docs/plans/multi-stage-pipeline.md §Stage orchestration).
 *
 * A tournament's rounds are numbered continuously across stages, so a
 * pipeline's second and later stages cannot be isolated by `upToRound` alone —
 * without `stageId` the qualifier's games would be folded into the KO/final
 * stage's ranking. `entrantIds` mirrors the stage's frozen `StageSlot` roster
 * so eliminated players don't appear (on 0 points) in a later stage's table.
 *
 * Both fields are optional and default to "no narrowing": omitting the whole
 * argument reproduces the pre-stage behavior query-for-query, which every
 * existing caller (standings UI, exports, reports, stage-0 rankings) depends on.
 */
export interface StandingsScope {
  /** Only fold rounds belonging to this stage (`Round.stageId`). */
  stageId?: string;
  /**
   * Only rank these entrants (player ids for individual, team ids for team
   * standings). An empty array is treated as "not specified" — a stage whose
   * roster failed to load must fall back to the full field, never to nothing.
   */
  entrantIds?: string[];
}

export interface PairingData {
  whitePlayerId: string;
  blackPlayerId: string | null;
  /** The game's result; of an encounter its outcome. */
  result: GameResult;
  /** The single games of an encounter (`Pairing.encounterResults`). */
  encounterResults?: unknown;
}

export interface OpponentResult {
  opponentId: string;
  /**
   * Points on the tournament's scoring scale (1/0.5/0, 2/1/0 or 3/1/0 per
   * `pairingsAccordingTo`). Correct for standings / Buchholz / Sonneborn-Berger
   * / Koya, which are all scale-consistent.
   */
  score: number;
  /**
   * The chess game result normalized to 1/0.5/0, independent of the points
   * system. EVERY Elo-style consumer (DWZ preview, FIDE Elo preview,
   * PERFORMANCE tiebreak) MUST use this — feeding the tournament-scaled `score`
   * into the rating formulas inflates W and yields absurd previews.
   */
  gameScore: number;
  roundNumber: number;
  /** Not played at the board: a forfeit, or a game left NOT_PLAYED (`isGameNotPlayed`). */
  isForfeit: boolean;
  /**
   * An encounter's single games on the same normalized scale — what rating
   * math counts instead of the encounter itself. Absent = one game, this one.
   */
  games?: { gameScore: number; isForfeit: boolean }[];
}

export interface TournamentSettings {
  pairingsAccordingTo: PairingsAccordingTo;
  sortingDisplay: SortingDisplay;
  pointsForBye: number;
  /**
   * Policy for players without a usable rating. Optional for back-compat with
   * legacy callers (tests, WAM group standings) that pre-date the field; when
   * absent the calculator behaves as if `ESTIMATE_REQUIRED` were configured,
   * i.e. no substitution and no column-level drop.
   */
  unratedHandling?: UnratedHandling;
  unratedDefaultRating?: number | null;
  /** The encounter rules (several games per pairing); absent / null = one game per round. */
  encounter?: EncounterConfig | null;
}

export interface TournamentContext {
  players: Map<string, PlayerData>;
  rounds: RoundData[];
  playerScores: Map<string, number>;
  playerOpponents: Map<string, OpponentResult[]>;
  tournament: TournamentSettings;
  /**
   * Withdrawn player → last round whose byes / forfeits count
   * (`tiebreak/withdrawal.ts`). Absent in hand-built contexts: everything counts.
   */
  creditCutoffs?: ReadonlyMap<string, number>;
}

export type TiebreakFn = (
  ctx: TournamentContext,
  playerId: string,
  params?: Record<string, unknown>,
) => number;

export interface BuchholzParams {
  cutBest: number;
  cutWorst: number;
  unplayedAs: "opponent_score" | "own_score" | "fixed";
  fixedValue?: number;
}

export interface StandingsRow {
  rank: number;
  playerId: string;
  name: string;
  /** Frozen (FIDE-conform) rating used for sorting + tiebreaks. */
  rating: number;
  /** Live rating (mid-tournament editable). When equal to `rating` no delta is shown. */
  currentRating: number;
  startingRank: number;
  score: number;
  tiebreaks: { type: TiebreakType; value: number }[];
  withdrawn?: boolean;
  /** Unofficial DWZ preview snapshot. Absent when the player has no DWZ inputs. */
  dwz?: DwzSnapshot;
  /** Unofficial FIDE Elo-change preview snapshot. Absent when no Elo inputs. */
  elo?: EloSnapshot;
}

/**
 * Which rating-change estimate to show first in the standings preview column.
 * Driven by the tournament's `sortingDisplay`: Elo-leaning displays show the
 * FIDE Elo change first, everything else shows the DWZ change first.
 */
export type RatingPreviewOrder = "ELO_FIRST" | "DWZ_FIRST";

export interface StandingsResult {
  rows: StandingsRow[];
  tiebreakColumns: { type: TiebreakType; abbreviation: string }[];
  /** Display order for the dual rating-change preview column. */
  ratingPreviewOrder: RatingPreviewOrder;
  /**
   * Tiebreak types configured for the tournament but dropped from this run
   * because the field contains unrated players and the tournament's
   * UnratedHandling policy is not BLANKET_DEFAULT (FIDE C.07 Art. 10).
   * Absent / empty array when nothing was dropped.
   */
  droppedTiebreaks?: TiebreakType[];
}

/**
 * Tiebreak types whose computation depends on opponent ratings. When the
 * field contains a player whose rating is 0 (unrated) and the tournament
 * policy is anything other than BLANKET_DEFAULT, these tiebreaks MUST be
 * dropped per FIDE C.07 Art. 10.
 */
export const RATING_BASED_TIEBREAKS: TiebreakType[] = [
  "PERFORMANCE",
  "RATING_SUM_OPPONENTS",
  "RATING_AVG_OPPONENTS",
  "AVG_RECURSIVE_PERFORMANCE",
];

export const TIEBREAK_LABELS: Record<string, string> = {
  POINTS: "Points",
  BUCHHOLZ: "Buchholz",
  BUCHHOLZ_CUT1: "Buchholz Cut 1",
  SONNEBORN_BERGER: "Sonneborn-Berger",
  PROGRESSIVE_SCORE: "Progressive Score",
  DIRECT_ENCOUNTER: "Direct Encounter",
  PERFORMANCE: "Performance Rating",
  GREATER_NUMBER_OF_VICTORIES: "Number of Victories",
  MOST_GAMES_AS_BLACK: "Games as Black",
  RATING_SUM_OPPONENTS: "Rating Sum of Opponents",
  RATING_AVG_OPPONENTS: "Rating Average of Opponents",
  KOYA: "Koya System",
  MANUALLY_INPUT: "Manually Input",
  SUM_BUCHHOLZ_VARIABLE: "Sum of Buchholz",
  AVG_RECURSIVE_PERFORMANCE: "Avg. Opponent Performance",
  TEAM_MATCH_POINTS: "Match Points",
  TEAM_GAME_POINTS: "Game Points",
  TEAM_BUCHHOLZ: "Buchholz (Team)",
  TEAM_SONNEBORN_BERGER: "Sonneborn-Berger (Team)",
  TEAM_DIRECT_ENCOUNTER: "Direct Encounter (Team)",
  TEAM_BERLIN: "Berlin Count (Team)",
  ENCOUNTER_GAME_DIFFERENCE: "Game Difference",
};

export const TIEBREAK_ABBREVIATIONS: Record<string, string> = {
  POINTS: "Pts",
  BUCHHOLZ: "Buc",
  BUCHHOLZ_CUT1: "BuC1",
  SONNEBORN_BERGER: "SB",
  PROGRESSIVE_SCORE: "Prog",
  DIRECT_ENCOUNTER: "DE",
  PERFORMANCE: "Perf",
  GREATER_NUMBER_OF_VICTORIES: "Wins",
  MOST_GAMES_AS_BLACK: "BlkG",
  RATING_SUM_OPPONENTS: "RtgS",
  RATING_AVG_OPPONENTS: "RtgA",
  KOYA: "Koya",
  MANUALLY_INPUT: "Corr",
  SUM_BUCHHOLZ_VARIABLE: "BucS",
  AVG_RECURSIVE_PERFORMANCE: "AOP",
  TEAM_MATCH_POINTS: "MP",
  TEAM_GAME_POINTS: "GP",
  TEAM_BUCHHOLZ: "BucT",
  TEAM_SONNEBORN_BERGER: "SBT",
  TEAM_DIRECT_ENCOUNTER: "DET",
  TEAM_BERLIN: "BCT",
  ENCOUNTER_GAME_DIFFERENCE: "GDiff",
};

/** Tier 1 tiebreak types shown in the config UI */
export const TIER1_TIEBREAK_TYPES: string[] = [
  "POINTS",
  "BUCHHOLZ",
  "BUCHHOLZ_CUT1",
  "SONNEBORN_BERGER",
  "PROGRESSIVE_SCORE",
  "DIRECT_ENCOUNTER",
  "PERFORMANCE",
  "GREATER_NUMBER_OF_VICTORIES",
  "MOST_GAMES_AS_BLACK",
  "RATING_SUM_OPPONENTS",
  "RATING_AVG_OPPONENTS",
  "KOYA",
  "MANUALLY_INPUT",
  "SUM_BUCHHOLZ_VARIABLE",
  "AVG_RECURSIVE_PERFORMANCE",
];

/** Team tiebreak types shown in config UI for team tournaments */
export const TEAM_TIEBREAK_TYPES: string[] = [
  "TEAM_MATCH_POINTS",
  "TEAM_GAME_POINTS",
  "TEAM_BUCHHOLZ",
  "TEAM_SONNEBORN_BERGER",
  "TEAM_DIRECT_ENCOUNTER",
  "TEAM_BERLIN",
];

/**
 * Recommended tiebreak sets per tournament type (priority order).
 *
 * FIDE C.02/C.07 guidance in short: Buchholz-family tiebreaks are meaningful
 * only for SWISS events (opponents differ in strength); in a ROUND-ROBIN
 * everyone plays everyone, so Buchholz degenerates and Direct Encounter /
 * Sonneborn-Berger / most wins apply instead. Consumed by tournament
 * creation (default seeding) and by the type-conversion dialog to warn when
 * the configured tiebreaks no longer fit the new mode.
 *
 * KNOCKOUT types resolve by bracket, not tiebreak — they get the minimal
 * points-only set; WAM follows the Swiss recommendation (Swiss-style groups).
 */
export const RECOMMENDED_TIEBREAKS_BY_TYPE: Record<string, TiebreakType[]> = {
  SWISS: ["POINTS", "BUCHHOLZ", "SONNEBORN_BERGER"],
  WAM: ["POINTS", "BUCHHOLZ", "SONNEBORN_BERGER"],
  ROUND_ROBIN: ["POINTS", "DIRECT_ENCOUNTER", "SONNEBORN_BERGER", "GREATER_NUMBER_OF_VICTORIES"],
  KNOCKOUT: ["POINTS"],
  SWISS_TEAM: ["TEAM_MATCH_POINTS", "TEAM_GAME_POINTS", "TEAM_BUCHHOLZ"],
  RR_TEAM: ["TEAM_MATCH_POINTS", "TEAM_GAME_POINTS", "TEAM_DIRECT_ENCOUNTER", "TEAM_SONNEBORN_BERGER"],
  KNOCKOUT_TEAM: ["TEAM_MATCH_POINTS", "TEAM_GAME_POINTS"],
};

export function recommendedTiebreaksFor(type: string): TiebreakType[] {
  // Object.hasOwn: `type` can be attacker-adjacent (request body) — a bare
  // index would return Object.prototype members for "constructor" etc.
  return Object.hasOwn(RECOMMENDED_TIEBREAKS_BY_TYPE, type)
    ? RECOMMENDED_TIEBREAKS_BY_TYPE[type]
    : ["POINTS"];
}
