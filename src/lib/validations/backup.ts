import { normalizeSquadRulesText } from "./league-squad-rules";
import { z } from "zod";
import { normalizeLineupRulesText } from "./lineup-rules";
import { CategoryType, GameResult, TiebreakType } from "@/generated/prisma/enums";
import { STAGE_SYSTEMS, TOURNAMENT_TYPES } from "@/lib/tournament-types";
import { ENCOUNTER_MODES, ENCOUNTER_SCORINGS, MAX_ENCOUNTER_GAMES } from "@/lib/encounter/config";
import { storedEncounterSchema } from "@/lib/validations/match-sections";
import { MATCH_FIRST_WHITE } from "@/lib/match-format/sections";
import { koRoundGamesSchema } from "@/lib/validations/tournament";
import { DOUBLE_PRIZES, PRIZE_ROUNDINGS } from "@/lib/prizes/calculator";

/**
 * The key references to a player / team are written with in the backup file:
 * its `refRank` when the backup carries one (two rows of one starting rank,
 * `backupReferenceKeys` in src/lib/backup-write.ts), else its starting rank.
 */
export function referenceKey(raw: Readonly<Record<string, unknown>>): unknown {
  return raw.refRank !== undefined ? raw.refRank : raw.startingRank;
}

/**
 * The reference keys that name more than one row of a section — a backup
 * written before `refRank` existed, of a tournament with two players (or
 * teams) of one starting rank. Its games cannot be told apart, so the schema
 * below refuses it rather than give every game of that rank to one of them.
 */
export function ambiguousReferenceKeys(rows: readonly Readonly<Record<string, unknown>>[]): number[] {
  const seen = new Set<unknown>();
  const dup = new Set<number>();
  for (const raw of rows) {
    const key = referenceKey(raw);
    if (seen.has(key) && typeof key === "number") dup.add(key);
    seen.add(key);
  }
  return [...dup].sort((a, b) => a - b);
}

// The enum columns a restore writes as they are (Pairing.result,
// BoardPairing.result, TiebreakConfig.tiebreakType, CategoryConfig.type): a
// value outside the Postgres enum used to pass here and fail the insert —
// a 500 with nothing restored instead of the 400 naming the field (RISK-023).
const gameResult = z.enum(GameResult);

// Knockout fields are documented in the schema (rather than relying on
// `.passthrough()` to carry them silently) so the contract is explicit.
// All optional — backups predating KO support don't have these keys.
const koTournamentFields = {
  koBracketFormat: z.enum(["SINGLE_ELIMINATION", "DOUBLE_ELIMINATION"]).nullable().optional(),
  koGrandFinalMode: z.enum(["SINGLE_FINAL", "BRACKET_RESET"]).nullable().optional(),
  koGamesPerMatch: z.number().int().nullable().optional(),
  koSeedingMethod: z.enum(["BY_RATING", "RANDOM", "MANUAL"]).nullable().optional(),
  koThirdPlaceMatch: z.boolean().nullable().optional(),
  koTotalRounds: z.number().int().nullable().optional(),
  koDropTogether: z.boolean().optional(),
  wamGameForm: z.enum(["ROUND_ROBIN", "KNOCKOUT"]).optional(),
  registrationRequiredFields: z.array(z.string().max(40)).max(20).optional(),
  registrationMaxPlayers: z.number().int().nullable().optional(),
  entryFeeTiers: z.string().max(8000).nullable().optional(),
  organizerAddress: z.string().max(500).nullable().optional(),
  postalCode: z.string().max(10).nullable().optional(),
  accommodations: z.string().max(20_000).nullable().optional(),
  koTiebreakPolicy: z.enum(["MANUAL", "ARMAGEDDON", "BLITZ_ARMAGEDDON", "FIDE_FULL", "DRAW"]).nullable().optional(),
  koTiebreakRapidTime: z.string().nullable().optional(),
  koTiebreakBlitzTime: z.string().nullable().optional(),
  koTiebreakArmageddonWhiteTime: z.string().nullable().optional(),
  koTiebreakArmageddonBlackTime: z.string().nullable().optional(),
  koRoundGames: koRoundGamesSchema.nullable().optional(),
  koPlayAllGames: z.boolean().nullable().optional(),
  isMatch: z.boolean().optional(),
  matchFirstWhite: z.enum(MATCH_FIRST_WHITE).optional(),
  // JSON text as stored; what cannot be read counts as "no sections".
  matchSections: z.string().max(4000).nullable().optional(),
  koRoundSections: z.string().max(40_000).nullable().optional(),
  encounterSections: z.string().max(4000).nullable().optional(),
  encounterInSchedule: z.boolean().optional(),
  roundPhases: z.string().max(4000).nullable().optional(),
  koAllStartUpper: z.boolean().nullable().optional(),
  koUpperStartCount: z.number().int().nullable().optional(),
  koLowerStartCount: z.number().int().nullable().optional(),
  koArmageddonBidding: z.boolean().nullable().optional(),
  koArmageddonMaxSeconds: z.number().int().nullable().optional(),
};

// Chess960 fields — all optional; backups predating 960 support lack them.
const chess960TournamentFields = {
  chess960: z.boolean().nullable().optional(),
  chess960Mode: z.enum(["TOURNAMENT", "ROUND", "GAME"]).nullable().optional(),
  chess960Sp: z.number().int().nullable().optional(),
  // Several games per Swiss round (absent in older backups: one game).
  encounterGames: z.number().int().min(1).max(MAX_ENCOUNTER_GAMES).nullable().optional(),
  encounterMode: z.enum(ENCOUNTER_MODES).nullable().optional(),
  encounterDrawsAllowed: z.boolean().nullable().optional(),
  encounterPointsWin: z.number().nullable().optional(),
  encounterPointsDraw: z.number().nullable().optional(),
  encounterPointsLoss: z.number().nullable().optional(),
  encounterScoring: z.enum(ENCOUNTER_SCORINGS).nullable().optional(),
};

const koRoundFields = {
  koBracketType: z
    .enum(["WINNER", "LOSER", "GRAND_FINAL", "GRAND_FINAL_RESET", "THIRD_PLACE"])
    .nullable()
    .optional(),
  koRoundIndex: z.number().int().nullable().optional(),
  koTiebreakStage: z.enum(["RAPID", "BLITZ", "ARMAGEDDON"]).nullable().optional(),
  koParentRoundNumber: z.number().int().nullable().optional(),
  koManualResolutions: z.unknown().optional(),
  chess960Sp: z.number().int().nullable().optional(),
  // The system that paired the round (Phase 3); absent in older backups.
  pairingSystem: z.enum(STAGE_SYSTEMS).nullable().optional(),
};

const koPairingFields = {
  koBracketSlot: z.number().int().nullable().optional(),
  koMatchNumber: z.number().int().nullable().optional(),
  gameFormat: z.enum(["STANDARD", "RAPID", "BLITZ"]).nullable().optional(),
  gameTimeControl: z.string().nullable().optional(),
  gameWeight: z.number().positive().nullable().optional(),
  chess960Sp: z.number().int().nullable().optional(),
  // The single games of an encounter (docs/plans/swiss-encounters.md); absent in older backups.
  encounterResults: storedEncounterSchema.nullable().optional(),
};

// Child-collection item shapes below cover sections that used to be
// `z.array(z.any())` — i.e. completely unvalidated JSON feeding straight into
// `createMany`/`create` calls via `as X` casts in the restore helper. Each
// schema requires only the scalar fields the restore code reads WITHOUT a
// `??` fallback (a missing one there is a hard restore-time error today, so
// requiring it here just moves that failure earlier with a clearer message);
// fields the restore code already defaults via `??` stay `.optional()`. All
// stay `.passthrough()` so older/newer backup versions keep restoring.

const boardPairingSchema = z.object({
  boardNumber: z.number().int(),
  whitePlayerRank: z.number().int(),
  blackPlayerRank: z.number().int().nullable(),
  result: gameResult,
  // The side white sat for (BoardPairing.whiteIsHome); absent in older backups.
  whiteIsHome: z.boolean().nullable().optional(),
  // Team leagues, Phase 5: the official score (absent in older backups).
  officialResult: gameResult.nullable().optional(),
  // League WTO port, phase 5 (absent in older backups): written by a withdrawal.
  withdrawalForfeit: z.boolean().optional(),
  ...koPairingFields,
}).passthrough();

const teamPairingSchema = z.object({
  homeTeamRank: z.number().int(),
  awayTeamRank: z.number().int().nullable().optional(),
  homeScore: z.number().optional(),
  awayScore: z.number().optional(),
  isForfeit: z.boolean().optional(),
  isManual: z.boolean().optional(),
  // Absent in backups taken before TeamPairing.matchNumber: the order in the file.
  matchNumber: z.number().int().positive().optional(),
  koBracketSlot: z.number().int().nullable().optional(),
  koMatchNumber: z.number().int().nullable().optional(),
  gameFormat: z.enum(["STANDARD", "RAPID", "BLITZ"]).nullable().optional(),
  gameTimeControl: z.string().nullable().optional(),
  gameWeight: z.number().positive().nullable().optional(),
  // Team leagues, Phase 3 (absent in older backups): the match's date, venue
  // (link + snapshot), host club, postponement and remarks.
  scheduledAt: z.union([z.string(), z.date()]).nullable().optional(),
  venueId: z.string().nullable().optional(),
  venueNumber: z.number().int().nullable().optional(),
  venueName: z.string().nullable().optional(),
  venueAddress: z.string().nullable().optional(),
  hostClubId: z.string().nullable().optional(),
  postponedFrom: z.union([z.string(), z.date()]).nullable().optional(),
  clubRemark: z.string().nullable().optional(),
  directorRemark: z.string().nullable().optional(),
  factsChangedAt: z.union([z.string(), z.date()]).nullable().optional(),
  // Team leagues, Phase 5 (absent in older backups): the match report.
  reportStatus: z.enum(["OPEN", "ENTERED", "CONFIRMED", "DISPUTED", "APPROVED"]).optional(),
  reportedById: z.string().nullable().optional(),
  reportedSide: z.enum(["HOME", "AWAY"]).nullable().optional(),
  reportedAt: z.union([z.string(), z.date()]).nullable().optional(),
  reportLate: z.boolean().optional(),
  confirmedById: z.string().nullable().optional(),
  confirmedAt: z.union([z.string(), z.date()]).nullable().optional(),
  approvedById: z.string().nullable().optional(),
  approvedAt: z.union([z.string(), z.date()]).nullable().optional(),
  // League WTO port, phase 5 (absent in older backups): scored by a withdrawal.
  withdrawalForfeit: z.boolean().optional(),
  boardPairings: z.array(boardPairingSchema).optional(),
  // Team leagues, Phase 4 (league matches only): the two lineups.
  lineups: z
    .array(
      z
        .object({
          side: z.enum(["HOME", "AWAY"]),
          entries: z.array(z.record(z.string(), z.unknown())).max(60),
          acceptedRules: z.array(z.string().max(64)).max(30).optional(),
          openBlocks: z.array(z.string().max(64)).max(30).optional(),
          // League WTO port, phase 4: the lineup's findings (src/lib/league/lineup-findings.ts; read leniently).
          findings: z.array(z.record(z.string(), z.unknown())).max(200).nullable().optional(),
          submittedById: z.string().nullable().optional(),
          submittedAt: z.union([z.string(), z.date()]).optional(),
        })
        .passthrough(),
    )
    .max(2)
    .optional(),
}).passthrough();

const tiebreakConfigSchema = z.object({
  tiebreakType: z.enum(TiebreakType),
  priority: z.number().int(),
  parameters: z.unknown().optional(),
}).passthrough();

const categoryConfigSchema = z.object({
  type: z.enum(CategoryType),
  name: z.string(),
  maxValue: z.number().int(),
  // Lower bound of RATING / GRADE ranges and the gender modifier; absent in
  // backups written before they were exported.
  minValue: z.number().int().nullable().optional(),
  priority: z.number().int(),
  genderFilter: z.string().nullable().optional(),
  // Category prizes (D6.3); absent in backups written before them.
  prizeAmounts: z.array(z.number().min(0)).nullable().optional(),
}).passthrough();

const roundScheduleSchema = z.object({
  roundNumber: z.number().int(),
  // Real backup JSON carries an ISO string (post JSON.parse); `buildBackupJson`
  // called in-process (see the schema-roundtrip test) hands back a live `Date`.
  // Accept both rather than forcing a serialize/deserialize round-trip on callers.
  dateTime: z.union([z.string(), z.date()]),
  // Team leagues, Phase 3 (absent in older backups): a central round and its venue.
  isCentral: z.boolean().optional(),
  centralVenueId: z.string().nullable().optional(),
  centralVenueNumber: z.number().int().nullable().optional(),
  centralVenueName: z.string().nullable().optional(),
  centralVenueAddress: z.string().nullable().optional(),
}).passthrough();

const reportLayoutSchema = z.object({
  name: z.string(),
  reportType: z.string(),
  isDefault: z.boolean(),
  columns: z.unknown(),
  fontSize: z.number().int(),
  fontFamily: z.string(),
  linesPerPage: z.number().int(),
}).passthrough();

const forbiddenPairSchema = z.object({
  player1Rank: z.number().int(),
  player2Rank: z.number().int(),
}).passthrough();

const prizeConfigSchema = z.object({
  place: z.number().int(),
  amount: z.number(),
}).passthrough();

const REGISTRATION_STATUSES = ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN", "WAITLISTED"] as const;

const excludedRoundSchema = z.object({
  playerRank: z.number().int().nullable(),
  status: z.enum(["AUTO", "PENDING", "APPROVED", "REJECTED"]).optional(),
  requestedBy: z.enum(["PLAYER", "ARBITER", "SYSTEM"]).optional(),
}).passthrough();

const registrationSchema = z.object({
  email: z.string(),
  status: z.enum(REGISTRATION_STATUSES),
  playerData: z.unknown(),
  playerRank: z.number().int().nullable().optional(),
}).passthrough();

const teamRegistrationSchema = z.object({
  email: z.string(),
  status: z.enum(REGISTRATION_STATUSES),
  teamData: z.unknown(),
  teamRank: z.number().int().nullable().optional(),
}).passthrough();

const checkInSchema = z.object({
  playerRank: z.number().int().nullable(),
  method: z.string(),
}).passthrough();

export const backupSchema = z.object({
  version: z.string(),
  exportedAt: z.string(),
  tournament: z.object({
    name: z.string(),
    type: z.enum(TOURNAMENT_TYPES),
    status: z.enum(["SETUP", "IN_PROGRESS", "COMPLETED"]),
    remarks: z.string().nullable().optional(),
    organizer: z.string().nullable().optional(),
    website: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
    timeControl: z.string().nullable().optional(),
    timeControlType: z.enum(["STANDARD", "RAPID", "BLITZ"]),
    rounds: z.number().int(),
    boardCount: z.number().int().optional(),
    ratedFide: z.boolean(),
    ratedNational: z.boolean(),
    pointsForBye: z.number(),
    // The tournament the backup was taken of (absent in older backups).
    id: z.string().optional(),
    rrHostPlayerRank: z.number().int().nullable().optional(),
    // D6.3 / D6.2: absent in older backups (restored as NONE / CENT).
    prizeDoublePrizes: z.enum(DOUBLE_PRIZES).optional(),
    prizeRounding: z.enum(PRIZE_ROUNDINGS).optional(),
    // Team leagues (Phase 2): a division's settings (absent in older backups).
    leagueLevel: z.number().int().nullable().optional(),
    promotionSlots: z.number().int().nullable().optional(),
    relegationSlots: z.number().int().nullable().optional(),
    leagueStrikeWithdrawnPercent: z.number().int().nullable().optional(),
    // Phase 2b (league regulations; absent in older backups).
    leagueMatchPointsWin: z.number().nullable().optional(),
    leagueMatchPointsDraw: z.number().nullable().optional(),
    leagueMatchPointsLoss: z.number().nullable().optional(),
    leagueMatchPointsForfeitLoss: z.number().nullable().optional(),
    leagueOutcomeHalfBoards: z.boolean().optional(),
    leagueWithdrawnLast: z.boolean().optional(),
    leagueForfeitDeduction: z.boolean().optional(),
    leagueDeductionTitle: z.boolean().optional(),
    promotionPlayoff: z.boolean().optional(),
    relegationPlayoff: z.boolean().optional(),
    targetSize: z.number().int().nullable().optional(),
    // Phase 3 (schedule options, postponement rules; absent in older backups).
    scheduleSwapHomeAway: z.boolean().optional(),
    scheduleLastRounds: z.enum(["standard", "swapped", "central"]).optional(),
    scheduleReturnLeg: z.enum(["fide", "mirrored"]).optional(),
    postponeOnlyEarlier: z.boolean().optional(),
    postponeNoticeDays: z.number().int().nullable().optional(),
    leagueReportEntrySide: z.enum(["EITHER", "HOME"]).optional(),
    leagueEntryWindowHours: z.number().int().nullable().optional(),
    leagueReleaseLineups: z.boolean().optional(),
    leagueReleaseResults: z.boolean().optional(),
    // Phase 6 (absent in older backups).
    leagueStatsMinGames: z.number().int().min(1).nullable().optional(),
    // Phase 4 (league mode, lineup rules; absent in older backups).
    leagueLineups: z.boolean().optional(),
    // Normalised (review finding m10): an invalid value is dropped, not stored.
    leagueLineupRules: z.string().max(4000).nullable().optional().transform((v) => (v === undefined ? undefined : normalizeLineupRulesText(v))),
    // League WTO port, phase 1 (absent in older backups). The squad-list
    // rules normalised like the lineup rules: an invalid value is dropped.
    leagueReportMode: z.enum(["DIRECT", "CONFIRM", "DIRECTOR"]).optional(),
    leagueSquadRules: z.string().max(4000).nullable().optional().transform((v) => (v === undefined ? undefined : normalizeSquadRulesText(v))),
    relegationMax: z.number().int().min(0).nullable().optional(),
    ...koTournamentFields,
    ...chess960TournamentFields,
  }).passthrough(),
  // Every column of PLAYER_BACKUP_FIELDS (src/lib/backup-fields.ts) travels;
  // the ones typed here are the identity and portal columns a restore must
  // not take in a wrong type. All optional: older backups lack them.
  players: z.array(z.object({
    startingRank: z.number().int(),
    // The key references to this player are written with, when two players
    // share a starting rank (src/lib/backup-write.ts, backupReferenceKeys).
    refRank: z.number().int().optional(),
    name: z.string(),
    active: z.boolean().optional(),
    email: z.string().nullable().optional(),
    userId: z.string().nullable().optional(),
    claimCode: z.string().nullable().optional(),
    klassenstufe: z.string().nullable().optional(),
    publicRemark: z.string().nullable().optional(),
    staffRemark: z.string().nullable().optional(),
    subgroupName: z.string().nullable().optional(),
    withdrawnAt: z.union([z.string(), z.date()]).nullable().optional(),
    withdrawnReason: z.string().nullable().optional(),
    profileConsent: z.enum(["NONE", "OPT_IN", "OPT_OUT"]).optional(),
    entryFeeStatus: z.enum(["WAIVED", "PAID", "UNPAID", "REFUNDED"]).optional(),
  }).passthrough()),
  // Swiss subgroups, by name (absent in older backups).
  subgroups: z.array(z.object({ name: z.string() }).passthrough()).optional(),
  teams: z.array(z.object({
    startingRank: z.number().int(),
    refRank: z.number().int().optional(),
    // Team leagues, Phase 5 review m21: the team's id when backed up (the
    // same-tournament restore re-links its officials by it; not a column).
    sourceId: z.string().optional(),
    name: z.string(),
    active: z.boolean().optional(),
    // Team leagues (Phase 2): the club link and the number within the club.
    leagueClubId: z.string().nullable().optional(),
    // League WTO port, phase 2: a joint team's second club (same rule as the club).
    secondLeagueClubId: z.string().nullable().optional(),
    clubTeamNumber: z.number().int().nullable().optional(),
    // Phase 2b: the stored withdrawal round (P7) and the point deductions (P5).
    withdrawnAfterRound: z.number().int().nullable().optional(),
    // Phase 3: the team's number in the Berger table.
    drawNumber: z.number().int().nullable().optional(),
    members: z.array(z.object({
      boardNumber: z.number().int(),
      playerRank: z.number().int(),
    })),
    // A deduction takes points off (never adds them) from a round ≥ 1, as
    // the penalty routes write it (review finding 17).
    penalties: z.array(z.object({
      matchPoints: z.number().min(0),
      boardPoints: z.number().min(0),
      reason: z.string().max(500),
      decidedOn: z.union([z.string(), z.date()]),
      fromRound: z.number().int().min(1).nullable().optional(),
    }).passthrough()).optional(),
  }).passthrough()).optional(),
  // Stage pipeline (docs/plans/multi-stage-pipeline.md). Optional: every backup
  // taken before the pipeline shipped lacks it, and those must still restore (the
  // implicit-stage self-heal runs afterwards). Shapes stay loose here for the same
  // reason the other child collections do — `restoreStages` reads them defensively
  // and drops anything it cannot remap.
  stages: z.array(z.object({
    index: z.number().int(),
    name: z.string(),
    pairingSystem: z.enum([
      "SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT", "PLACEMENT_BRACKET",
      "SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM",
    ]),
    status: z.enum(["PENDING", "ACTIVE", "COMPLETED"]).optional(),
    rounds: z.number().int().optional(),
    config: z.unknown().optional(),
    transitionRule: z.unknown().optional(),
    isPlayoff: z.boolean().optional(),
    parentStageIndex: z.number().int().nullable().optional(),
    groups: z.array(z.object({
      index: z.number().int(),
      label: z.string(),
    }).passthrough()).optional(),
    slots: z.array(z.object({
      seed: z.number().int(),
      entryRank: z.number().int().nullable().optional(),
      groupIndex: z.number().int().nullable().optional(),
      playerRank: z.number().int().nullable().optional(),
      teamRank: z.number().int().nullable().optional(),
    }).passthrough()).optional(),
  }).passthrough()).optional(),
  rounds: z.array(z.object({
    roundNumber: z.number().int(),
    status: z.enum(["PENDING", "PAIRED", "IN_PROGRESS", "COMPLETED"]),
    /** Pipeline position of the stage this round belongs to. */
    stageIndex: z.number().int().nullable().optional(),
    pairings: z.array(z.object({
      boardNumber: z.number().int(),
      whitePlayerRank: z.number().int(),
      blackPlayerRank: z.number().int().nullable(),
      result: gameResult,
      isManual: z.boolean().optional(),
      ...koPairingFields,
    }).passthrough()),
    teamPairings: z.array(teamPairingSchema).optional(),
    // WAM phase of the round (GROUP / KO); absent in older backups.
    wamPhase: z.string().nullable().optional(),
    // Announced byes / missed rounds; absent in older backups.
    excludedRounds: z.array(excludedRoundSchema).optional(),
    ...koRoundFields,
  }).passthrough()).optional(),
  tiebreakConfigs: z.array(tiebreakConfigSchema).optional(),
  categoryConfigs: z.array(categoryConfigSchema).optional(),
  roundSchedules: z.array(roundScheduleSchema).optional(),
  reportLayouts: z.array(reportLayoutSchema).optional(),
  forbiddenPairs: z.array(forbiddenPairSchema).optional(),
  prizeConfigs: z.array(prizeConfigSchema).optional(),
  // Self-service state (absent in older backups): registrations, team
  // registrations and check-ins, each pointing at its player / team by rank.
  registrations: z.array(registrationSchema).optional(),
  teamRegistrations: z.array(teamRegistrationSchema).optional(),
  checkIns: z.array(checkInSchema).optional(),
}).superRefine((data, ctx) => {
  // A backup whose games cannot be told apart (two players / teams under one
  // reference key: an older backup of a tournament with a duplicate starting
  // rank) is refused, never restored with every game of that rank given to
  // one of them.
  for (const section of ["players", "teams"] as const) {
    const rows = (data[section] ?? []) as Record<string, unknown>[];
    for (const key of ambiguousReferenceKeys(rows)) {
      ctx.addIssue({
        code: "custom",
        path: [section],
        message: `Two ${section} share starting rank ${key}: the backup cannot tell their games apart. Take a new backup of the tournament (it names each one separately) and restore that.`,
      });
    }
  }
});

/** Zod-inferred shape of a fully-validated backup payload — the type both
 * restore routes hand to `restoreTournamentFromBackup` after `safeParse`. */
export type BackupPayload = z.infer<typeof backupSchema>;
