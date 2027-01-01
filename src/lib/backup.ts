import type {
  TournamentType, TournamentStatus, TimeControlType, SortingDisplay,
  ColorForHome, PairingsAccordingTo, PairingAlgorithm, Chess960Mode,
  RatingListType, PairingEngineType, FeeStatus, ResultEntryMode,
  WamGameForm, WamKoSeedingMethod, WamKoBracketMode, KoTiebreakPolicy, UnratedHandling,
  TournamentVisibility, EncounterMode, EncounterScoring, Prisma,
} from "@/generated/prisma/client";
import { ENCOUNTER_DEFAULTS } from "@/lib/encounter/config";
import { backupSquadSnapshot } from "@/lib/league/lineup-entries";
import { db } from "@/lib/db";
import {
  BOARD_PAIRING_BACKUP_FIELDS,
  CATEGORY_CONFIG_BACKUP_FIELDS,
  CHECK_IN_BACKUP_FIELDS,
  EXCLUDED_ROUND_BACKUP_FIELDS,
  FORBIDDEN_PAIR_BACKUP_FIELDS,
  ONLINE_GAME_BACKUP_FIELDS,
  MATCH_LINEUP_BACKUP_FIELDS,
  PAIRING_BACKUP_FIELDS,
  PLAYER_BACKUP_FIELDS,
  PRIZE_CONFIG_BACKUP_FIELDS,
  REGISTRATION_BACKUP_FIELDS,
  REPORT_LAYOUT_BACKUP_FIELDS,
  ROUND_BACKUP_FIELDS,
  ROUND_SCHEDULE_BACKUP_FIELDS,
  STAGE_BACKUP_FIELDS,
  STAGE_GROUP_BACKUP_FIELDS,
  STAGE_SLOT_BACKUP_FIELDS,
  SUBGROUP_BACKUP_FIELDS,
  TEAM_BACKUP_FIELDS,
  TEAM_MEMBER_BACKUP_FIELDS,
  TEAM_PENALTY_BACKUP_FIELDS,
  TEAM_PAIRING_BACKUP_FIELDS,
  TEAM_REGISTRATION_BACKUP_FIELDS,
  TIEBREAK_CONFIG_BACKUP_FIELDS,
  exportColumns,
  importColumns,
  type BackupFieldTable,
} from "@/lib/backup-fields";
import { backupReferenceKeys, exportResolutions } from "@/lib/backup-write";
import { cloneTournamentFields } from "@/lib/tournament-cloneable-fields";
import { TEAM_MATCH_ORDER } from "@/lib/team/match-order";
import { ONLINE_SETTINGS_DEFAULTS } from "@/lib/validations/online";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type BackupRecord = Record<string, any>;

/**
 * Ordered list of Prisma model names (camelCase) that must be deleted
 * when restoring a tournament backup. Order matters: models referencing
 * other child models must be deleted first to avoid FK violations.
 *
 * Key constraints:
 * - registration before player (Registration.playerId is non-cascading FK)
 * - teamRegistration before team (TeamRegistration.teamId likewise)
 * - checkIn before player (explicit ordering)
 * - forbiddenPair before player (FK to player1Id, player2Id)
 * - round before player (Pairing FK to whitePlayerId, blackPlayerId)
 * - team after round (TeamPairing cascades from round)
 * - stage AFTER round: `Round.stageId` is `onDelete: SetNull`, so dropping stages
 *   while rounds still exist would silently unstamp them. Rounds are gone by then.
 */
export const TOURNAMENT_CHILD_MODELS = [
  "round",           // cascades: Pairing, TeamPairing, BoardPairing, ExcludedRound, ResultSubmission
  "stage",           // cascades: StageGroup, StageSlot (see the ordering note above)
  "forbiddenPair",   // FK to player1Id, player2Id
  "registration",    // FK to playerId (non-cascading)
  "checkIn",         // FK to playerId (cascading, but explicit for safety)
  "magicLinkToken",  // FK to tournamentId only
  "teamRegistration", // FK to teamId (non-cascading)
  "team",            // cascades: TeamMember, TeamPenalty
  "player",          // cascades: remaining child refs
  "subgroup",        // Player.subgroupId is SetNull; the players are gone by now
  "tiebreakConfig",
  "categoryConfig",
  "roundSchedule",
  "reportLayout",
  "prizeConfig",
  // NOTE: broadcastSources and tournamentImages are intentionally EXCLUDED.
  // Both are external/transient assets (live PGN feeds; banner+gallery blobs
  // in S3/MinIO or the filesystem) with their own lifecycle — the JSON backup
  // captures tournament config + results, not binary media. A restore re-uses
  // whatever images still exist in storage; it neither backs them up nor wipes
  // them. This mirrors how broadcast data is handled. What the backup carries
  // and what it does not, model by model: BACKUP_MODELS (src/lib/backup-fields.ts).
] as const;

export function buildTournamentData(t: BackupRecord, rounds: unknown = []) {
  // Hand-written (unlike the export, which spreads cloneTournamentFields)
  // because every field needs a legacy-backup default: older backup files
  // simply don't carry the newer columns. The drift test in
  // src/lib/__tests__/tournament-cloneable-fields.test.ts asserts every
  // cloneable field is named here.
  return {
    name: t.name as string,
    type: t.type as TournamentType,
    status: t.status as TournamentStatus,
    remarks: t.remarks ?? null,
    descriptionDe: t.descriptionDe ?? null,
    descriptionEn: t.descriptionEn ?? null,
    organizer: t.organizer ?? null,
    website: t.website ?? null,
    email: t.email ?? null,
    timeControl: t.timeControl ?? null,
    timeControlType: (t.timeControlType ?? "STANDARD") as TimeControlType,
    director: t.director ?? null,
    chiefArbiter: t.chiefArbiter ?? null,
    chiefArbiterFideId: t.chiefArbiterFideId ?? null,
    deputyChiefArbiter: t.deputyChiefArbiter ?? null,
    arbiters: t.arbiters ?? null,
    federation: t.federation ?? null,
    location: t.location ?? null,
    latitude: (t.latitude ?? null) as number | null,
    longitude: (t.longitude ?? null) as number | null,
    rounds: t.rounds as number,
    boardCount: (t.boardCount ?? 1) as number,
    dateFrom: t.dateFrom ? new Date(t.dateFrom as string) : null,
    dateTo: t.dateTo ? new Date(t.dateTo as string) : null,
    cutoffDate: t.cutoffDate ? new Date(t.cutoffDate as string) : null,
    ageGroups: t.ageGroups ?? null,
    ratingMinForRtg0: (t.ratingMinForRtg0 ?? 1000) as number,
    sortingDisplay: (t.sortingDisplay ?? "NATIONAL_RATING") as SortingDisplay,
    colorForHome: (t.colorForHome ?? "WHITE") as ColorForHome,
    allBoardsSameColor: (t.allBoardsSameColor ?? false) as boolean,
    pairingsAccordingTo: (t.pairingsAccordingTo ?? "GAME_POINTS_1_HALF_0") as PairingsAccordingTo,
    ratedFide: t.ratedFide as boolean,
    ratedNational: t.ratedNational as boolean,
    fideRatingType: (t.fideRatingType ?? "FIDE_STANDARD") as RatingListType,
    pointsForBye: t.pointsForBye as number,
    pointsForRequestedBye: (t.pointsForRequestedBye ?? 0.5) as number,
    matchPointsForBye: (t.matchPointsForBye ?? 0) as number,
    replays: (t.replays ?? 1) as number,
    rrSortOrder: (t.rrSortOrder ?? "rank") as string,
    rrMode: (t.rrMode ?? "standard") as string,
    sortStartRankAuto: (t.sortStartRankAuto ?? true) as boolean,
    checkBoardOrder: (t.checkBoardOrder ?? true) as boolean,
    manualPairingAlways: (t.manualPairingAlways ?? false) as boolean,
    enterResultsExcluded: (t.enterResultsExcluded ?? false) as boolean,
    isSchoolTournament: (t.isSchoolTournament ?? false) as boolean,
    pairingEngine: (t.pairingEngine ?? "BBP_PAIRINGS") as PairingEngineType,
    accelerationType: (t.accelerationType ?? "NONE") as string,
    initialColor: (t.initialColor ?? "AUTO") as string,
    clubProtection: (t.clubProtection ?? false) as boolean,
    clubProtectionUntilRound: (t.clubProtectionUntilRound ?? null) as number | null,
    clubProtectionMinScore: (t.clubProtectionMinScore ?? null) as number | null,
    prizeCurrency: (t.prizeCurrency ?? "EUR") as string,
    prizeSplitMethod: (t.prizeSplitMethod ?? "HORT") as string,
    // A backup taken before D6.2 / D6.3: today's behaviour (cents; an old
    // backup has no category prize, so the double-prize rule has nothing to act on).
    prizeDoublePrizes: (t.prizeDoublePrizes ?? "NONE") as string,
    prizeRounding: (t.prizeRounding ?? "CENT") as string,
    pairingAlgorithm: (t.pairingAlgorithm ?? "DUTCH") as PairingAlgorithm,
    rulesText: t.rulesText ?? null,
    rulesUrl: t.rulesUrl ?? null,
    rulesVersion: t.rulesVersion ?? null,
    profileVisibilityDefault: (t.profileVisibilityDefault ?? true) as boolean,
    byeRequestCutoffHours: (t.byeRequestCutoffHours ?? 24) as number,
    disputeWindowMinutes: (t.disputeWindowMinutes ?? 60) as number,
    entryFeeAmount: t.entryFeeAmount ?? null,
    defaultFeeStatus: (t.defaultFeeStatus ?? "UNPAID") as FeeStatus,
    allowTeamRegistration: (t.allowTeamRegistration ?? false) as boolean,
    checkInEnabled: (t.checkInEnabled ?? false) as boolean,
    resultEntryMode: (t.resultEntryMode ?? "ARBITER_APPROVE") as ResultEntryMode,
    // A backup taken before online play: the column defaults.
    onlinePlay: (t.onlinePlay ?? ONLINE_SETTINGS_DEFAULTS.onlinePlay) as boolean,
    onlineBaseMinutes: (t.onlineBaseMinutes ?? ONLINE_SETTINGS_DEFAULTS.onlineBaseMinutes) as number,
    onlineIncrementSeconds: (t.onlineIncrementSeconds ?? ONLINE_SETTINGS_DEFAULTS.onlineIncrementSeconds) as number,
    onlineChatEnabled: (t.onlineChatEnabled ?? ONLINE_SETTINGS_DEFAULTS.onlineChatEnabled) as boolean,
    // Backups from before encounters: one game per round.
    encounterGames: (t.encounterGames ?? ENCOUNTER_DEFAULTS.encounterGames) as number,
    encounterMode: (t.encounterMode ?? ENCOUNTER_DEFAULTS.encounterMode) as EncounterMode,
    encounterDrawsAllowed: (t.encounterDrawsAllowed ?? ENCOUNTER_DEFAULTS.encounterDrawsAllowed) as boolean,
    encounterPointsWin: (t.encounterPointsWin ?? ENCOUNTER_DEFAULTS.encounterPointsWin) as number,
    encounterPointsDraw: (t.encounterPointsDraw ?? ENCOUNTER_DEFAULTS.encounterPointsDraw) as number,
    encounterPointsLoss: (t.encounterPointsLoss ?? ENCOUNTER_DEFAULTS.encounterPointsLoss) as number,
    encounterScoring: (t.encounterScoring ?? ENCOUNTER_DEFAULTS.encounterScoring) as EncounterScoring,
    wamKoEnabled: (t.wamKoEnabled ?? false) as boolean,
    wamKoGamesPerMatch: (t.wamKoGamesPerMatch ?? 1) as number,
    wamKoQualifyCount: (t.wamKoQualifyCount ?? null) as number | null,
    wamKoSeedingMethod: (t.wamKoSeedingMethod ?? "BY_GROUP_RANK") as WamKoSeedingMethod,
    wamKoBracketMode: (t.wamKoBracketMode ?? "BYES_TOP_SEEDS") as WamKoBracketMode,
    koBracketFormat: t.koBracketFormat ?? null,
    koGrandFinalMode: t.koGrandFinalMode ?? null,
    koGamesPerMatch: (t.koGamesPerMatch ?? 1) as number,
    koSeedingMethod: t.koSeedingMethod ?? null,
    koThirdPlaceMatch: (t.koThirdPlaceMatch ?? false) as boolean,
    koTotalRounds: (t.koTotalRounds ?? null) as number | null,
    // Not in an older backup: a bracket begun then goes on as it began.
    koDropTogether: (t.koDropTogether ?? !(Array.isArray(rounds) && rounds.some((r: BackupRecord) => r?.koBracketType))) as boolean,
    wamGameForm: (t.wamGameForm ?? "ROUND_ROBIN") as WamGameForm,
    registrationRequiredFields: (t.registrationRequiredFields ?? []) as string[],
    registrationMaxPlayers: (t.registrationMaxPlayers ?? null) as number | null,
    entryFeeTiers: (t.entryFeeTiers ?? null) as string | null,
    organizerAddress: (t.organizerAddress ?? null) as string | null,
    postalCode: (t.postalCode ?? null) as string | null,
    accommodations: (t.accommodations ?? null) as string | null,
    koTiebreakPolicy: (t.koTiebreakPolicy ?? "MANUAL") as KoTiebreakPolicy,
    koTiebreakRapidTime: (t.koTiebreakRapidTime ?? "15+10") as string,
    koTiebreakBlitzTime: (t.koTiebreakBlitzTime ?? "5+3") as string,
    koTiebreakArmageddonWhiteTime: (t.koTiebreakArmageddonWhiteTime ?? "5+0") as string,
    koTiebreakArmageddonBlackTime: (t.koTiebreakArmageddonBlackTime ?? "4+0") as string,
    ...(t.koRoundGames ? { koRoundGames: t.koRoundGames as Prisma.InputJsonValue } : {}),
    koPlayAllGames: (t.koPlayAllGames ?? false) as boolean,
    isMatch: (t.isMatch ?? false) as boolean,
    matchFirstWhite: (t.matchFirstWhite ?? "FIRST") as string,
    matchSections: (t.matchSections ?? null) as string | null,
    koRoundSections: (t.koRoundSections ?? null) as string | null,
    encounterSections: (t.encounterSections ?? null) as string | null,
    encounterInSchedule: (t.encounterInSchedule ?? false) as boolean,
    roundPhases: (t.roundPhases ?? null) as string | null,
    koAllStartUpper: (t.koAllStartUpper ?? true) as boolean,
    koUpperStartCount: (t.koUpperStartCount ?? null) as number | null,
    koLowerStartCount: (t.koLowerStartCount ?? null) as number | null,
    koArmageddonBidding: (t.koArmageddonBidding ?? false) as boolean,
    koArmageddonMaxSeconds: (t.koArmageddonMaxSeconds ?? 300) as number,
    unratedHandling: (t.unratedHandling ?? "ESTIMATE_REQUIRED") as UnratedHandling,
    unratedDefaultRating: (t.unratedDefaultRating ?? null) as number | null,
    visibility: (t.visibility ?? "PUBLISHED") as TournamentVisibility,
    autoBackup: (t.autoBackup ?? true) as boolean,
    // Team leagues (Phase 2): a division's settings; an older backup has none.
    leagueLevel: (t.leagueLevel ?? null) as number | null,
    promotionSlots: (t.promotionSlots ?? null) as number | null,
    relegationSlots: (t.relegationSlots ?? null) as number | null,
    leagueStrikeWithdrawnPercent: (t.leagueStrikeWithdrawnPercent ?? null) as number | null,
    // Phase 2b (league regulations); an older backup has none.
    leagueMatchPointsWin: (t.leagueMatchPointsWin ?? null) as number | null,
    leagueMatchPointsDraw: (t.leagueMatchPointsDraw ?? null) as number | null,
    leagueMatchPointsLoss: (t.leagueMatchPointsLoss ?? null) as number | null,
    leagueMatchPointsForfeitLoss: (t.leagueMatchPointsForfeitLoss ?? null) as number | null,
    leagueOutcomeHalfBoards: (t.leagueOutcomeHalfBoards ?? false) as boolean,
    leagueWithdrawnLast: (t.leagueWithdrawnLast ?? false) as boolean,
    leagueForfeitDeduction: (t.leagueForfeitDeduction ?? false) as boolean,
    leagueDeductionTitle: (t.leagueDeductionTitle ?? false) as boolean,
    promotionPlayoff: (t.promotionPlayoff ?? false) as boolean,
    relegationPlayoff: (t.relegationPlayoff ?? false) as boolean,
    targetSize: (t.targetSize ?? null) as number | null,
    // Phase 3 (schedule options, postponement rules); an older backup has none.
    scheduleSwapHomeAway: (t.scheduleSwapHomeAway ?? false) as boolean,
    scheduleLastRounds: (t.scheduleLastRounds ?? "standard") as string,
    scheduleReturnLeg: (t.scheduleReturnLeg ?? "fide") as string,
    postponeOnlyEarlier: (t.postponeOnlyEarlier ?? false) as boolean,
    postponeNoticeDays: (t.postponeNoticeDays ?? null) as number | null,
    // Phase 4 (league mode, lineup rules); an older backup has none.
    leagueLineups: (t.leagueLineups ?? false) as boolean,
    leagueLineupRules: (t.leagueLineupRules ?? null) as string | null,
    // Phase 5 (the captains' result workflow); an older backup has none.
    leagueReportEntrySide: (t.leagueReportEntrySide ?? "EITHER") as "EITHER" | "HOME",
    leagueEntryWindowHours: (t.leagueEntryWindowHours ?? null) as number | null,
    leagueReleaseLineups: (t.leagueReleaseLineups ?? false) as boolean,
    leagueReleaseResults: (t.leagueReleaseResults ?? true) as boolean,
    leagueStatsMinGames: (t.leagueStatsMinGames ?? null) as number | null,
    // League WTO port, phase 1; an older backup has none (the WTO defaults:
    // DIRECT, the WTO list rules, no relegation maximum).
    leagueReportMode: (t.leagueReportMode ?? "DIRECT") as "DIRECT" | "CONFIRM" | "DIRECTOR",
    leagueSquadRules: (t.leagueSquadRules ?? null) as string | null,
    relegationMax: (t.relegationMax ?? null) as number | null,
    chess960: (t.chess960 ?? false) as boolean,
    chess960Mode: (t.chess960Mode ?? "ROUND") as Chess960Mode,
    chess960Sp: (t.chess960Sp ?? null) as number | null,
  };
}

/**
 * A backup player as Player insert data (without the id): every carried
 * column of `PLAYER_BACKUP_FIELDS`; a key an older backup lacks keeps the
 * column default. References and profile links are the writer's
 * (`planBackupRows`, src/lib/backup-write.ts).
 */
export function buildPlayerData(p: BackupRecord, tournamentId: string): Record<string, unknown> {
  return { ...importColumns(p, PLAYER_BACKUP_FIELDS, { sameTournament: false }), tournamentId };
}

/** A backup team as Team insert data (without the id); see `buildPlayerData`. */
export function buildTeamData(team: BackupRecord, tournamentId: string): Record<string, unknown> {
  return { ...importColumns(team, TEAM_BACKUP_FIELDS, { sameTournament: false }), tournamentId };
}

/**
 * Restore a pre-pipeline backup: it carries no `stages`, so after the restore the
 * tournament has none and every round is stage-less. Reuse the existing
 * self-heal, which recreates the synthetic stage exactly as the Phase-1 backfill
 * migration did (`index 0`, system = `tournament.type`, one StageSlot per
 * entrant) and stamps every `stageId IS NULL` round with it.
 *
 * Runs AFTER the restore transaction commits (`ensureImplicitStage` opens its own)
 * and is a no-op when a stage already exists.
 *
 * Best-effort by design: the restore has already committed at this point, so a
 * failure here must not turn a successful restore into a 500. The same self-heal
 * runs on demand from the rounds route (`resolveOrCreateActiveStage`), which is
 * the safety net.
 */
export async function healStagesAfterRestore(tournament: {
  id: string;
  type: TournamentType;
  status: TournamentStatus;
  rounds: number;
}): Promise<void> {
  try {
    const { ensureImplicitStage } = await import("@/lib/stages/ensure-stage");
    await ensureImplicitStage(tournament);
  } catch (err) {
    console.error(
      `[Backup] Implicit-stage heal failed after restoring tournament ${tournament.id}:`,
      err,
    );
  }
}

/**
 * `{ onlineGame }` — the game played online on this pairing / board, its
 * carried columns (`ONLINE_GAME_BACKUP_FIELDS`) — when there is one, else
 * nothing (a tournament without online play writes the file as before).
 */
function onlineGameField(game: { id?: unknown } | null | undefined, sync = false): { onlineGame?: Partial<object> } {
  return game
    ? { onlineGame: { ...syncIdField(sync, game, ONLINE_GAME_BACKUP_FIELDS), ...exportColumns(game, ONLINE_GAME_BACKUP_FIELDS) } }
    : {};
}

/**
 * A lineup's entries as the file writes them: each player id as its starting
 * rank (`playerRank`; null for a squad entry not yet a player).
 */
export function exportLineupEntries(entries: unknown, playerIdToRank: ReadonlyMap<string, number>): unknown[] {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) => {
    if (e === null || typeof e !== "object") return e;
    const { playerId, ...rest } = e as Record<string, unknown>;
    return { ...rest, playerRank: typeof playerId === "string" ? (playerIdToRank.get(playerId) ?? null) : null };
  });
}

/**
 * The format version `buildBackupJson` writes (the backup file's `version`).
 * 1.2 (league WTO port): a TEAM_BERLIN tiebreak without a parameter means the
 * direct encounters of the tie group (SVW WTO § 15 (2)); in a file before
 * 1.2 it meant every match — `planBackupRows` translates it
 * (`legacyTeamBerlinParameters`).
 */
export const BACKUP_FORMAT_VERSION = "1.2";

/** What `buildBackupJson` reads with: the app's client by default. */
export type BackupReadClient = Pick<typeof db, "tournament">;

export interface BuildBackupOptions {
  /**
   * The offline sync's payload (docs/plans/offline-single-binary.md, Phase 3):
   * every row also carries its own `id` (the column its table names as the
   * primary key), so the id-keeping writers of src/lib/offline/ write it back
   * under the same id. Off (default): the file is exactly the backup.
   */
  syncIds?: boolean;
  /** The database to read; default the app's (`db`). */
  client?: BackupReadClient;
}

/**
 * `{ id }` of a row for the sync payload: only when asked (`syncIds`) and only
 * for a model whose column table names `id` as its fresh primary key.
 */
function syncIdField(on: boolean, row: { id?: unknown }, table: BackupFieldTable): { id?: string } {
  return on && table.id?.kind === "fresh" && typeof row.id === "string" ? { id: row.id } : {};
}

/** `{ refRank }` when the row has one, else nothing (the file stays as before). */
function refRankField(refRank: number | undefined): { refRank?: number } {
  return refRank === undefined ? {} : { refRank };
}

/**
 * Build a complete JSON backup of a tournament.
 * Shared between the export API route and auto-backup system.
 *
 * What is written, model by model and column by column, is decided in
 * src/lib/backup-fields.ts (`BACKUP_MODELS`): every `carry` column by its
 * own name (`exportColumns`), every reference by a stable key (a starting
 * rank, a stage index, a subgroup name) because ids are new after a restore.
 * `planBackupRows` (src/lib/backup-write.ts) reads the same tables back.
 */
export async function buildBackupJson(tournamentId: string, options: BuildBackupOptions = {}) {
  const sync = options.syncIds === true;
  const client = options.client ?? db;
  const tournament = await client.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      subgroups: { orderBy: [{ createdAt: "asc" }, { name: "asc" }] },
      // The WAM boost is left out of whole-row reads (src/lib/db.ts); a backup carries it.
      players: { orderBy: [{ startingRank: "asc" }, { createdAt: "asc" }, { id: "asc" }], omit: { wamRatingBoost: false } },
      teams: {
        orderBy: { startingRank: "asc" },
        // The squad snapshot is left out of whole-row Team reads (the global
        // omit, src/lib/db.ts); a backup carries it, trimmed (below).
        omit: { squadSnapshot: false },
        include: {
          members: { orderBy: { boardNumber: "asc" } },
          // Team leagues, Phase 2b (P5): the team's point deductions.
          penalties: { orderBy: [{ decidedOn: "asc" }, { createdAt: "asc" }, { id: "asc" }] },
        },
      },
      roundsList: {
        orderBy: { roundNumber: "asc" },
        include: {
          // Online play: each game's stored game (docs/plans/online-play.md, "Saved games").
          pairings: { orderBy: [{ boardNumber: "asc" }, { koMatchNumber: "asc" }], include: { onlineGame: true } },
          teamPairings: {
            orderBy: TEAM_MATCH_ORDER,
            include: {
              boardPairings: { orderBy: { boardNumber: "asc" }, include: { onlineGame: true } },
              // Team leagues, Phase 4: the two lineups of a league match.
              lineups: { orderBy: { side: "asc" } },
            },
          },
          excludedRounds: true,
        },
      },
      tiebreakConfigs: { orderBy: { priority: "asc" } },
      categoryConfigs: { orderBy: { priority: "asc" } },
      roundSchedules: { orderBy: { roundNumber: "asc" } },
      reportLayouts: true,
      forbiddenPairs: true,
      prizeConfigs: { orderBy: { place: "asc" } },
      registrations: { orderBy: [{ createdAt: "asc" }, { email: "asc" }] },
      teamRegistrations: { orderBy: [{ createdAt: "asc" }, { email: "asc" }] },
      checkIns: true,
      // Stage pipeline (docs/plans/multi-stage-pipeline.md). Without this a
      // restore recreated every Round with `stageId = NULL` and left the old
      // Stage rows pointing at deleted players.
      stages: {
        orderBy: { index: "asc" },
        include: {
          groups: { orderBy: { index: "asc" } },
          slots: { orderBy: { seed: "asc" } },
        },
      },
    },
  });

  if (!tournament) return null;

  // `?? []` is defensive only: the include above always yields an array. It
  // keeps callers that hand-build a tournament row (unit tests predating a
  // section) working instead of crashing the whole export.
  const players = tournament.players ?? [];
  const teams = tournament.teams ?? [];
  // The key every reference is written with: the starting rank, or — two
  // rows of one rank (older data) — a `refRank` per row (backupReferenceKeys).
  const playerKeys = backupReferenceKeys(players);
  const teamKeys = backupReferenceKeys(teams);
  const playerIdToRank = playerKeys.idToKey;
  const teamIdToRank = teamKeys.idToKey;
  const subgroupIdToName = new Map((tournament.subgroups ?? []).map((g) => [g.id, g.name]));
  const playerRank = (id: string | null) => (id !== null ? (playerIdToRank.get(id) ?? 0) : null);
  // Stages/groups are referenced by POSITION, never by id: ids are regenerated on
  // restore, exactly like players (referenced by `startingRank`).
  const stages = tournament.stages ?? [];
  const stageIdToIndex = new Map(stages.map((s) => [s.id, s.index]));
  const groupIdToIndex = new Map(
    stages.flatMap((s) => (s.groups ?? []).map((g) => [g.id, g.index] as const)),
  );
  const byRank = <T extends { playerRank: number | null }>(rows: T[]) =>
    rows.sort((a, b) => (a.playerRank ?? 0) - (b.playerRank ?? 0));

  return {
    version: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    tournament: {
      // Every setting column via the shared cloneable set, plus the
      // full-state fields a backup must additionally carry (name/status,
      // koTotalRounds, chess960Sp — see TOURNAMENT_BACKUP_FIELDS).
      ...cloneTournamentFields(tournament),
      // The tournament the backup was taken of: a restore onto it is an
      // undo (profile links come back), onto another tournament it is asked
      // first (RESTORE_OTHER_TOURNAMENT).
      id: tournament.id,
      name: tournament.name,
      status: tournament.status,
      koTotalRounds: tournament.koTotalRounds,
      koDropTogether: tournament.koDropTogether,
      chess960Sp: tournament.chess960Sp,
      // A test copy's backup imports as a test copy again (Phase 6); the
      // link to the original does not travel.
      isTestCopy: tournament.isTestCopy,
      rrHostPlayerRank: tournament.rrHostPlayerId ? (playerIdToRank.get(tournament.rrHostPlayerId) ?? null) : null,
    },
    subgroups: (tournament.subgroups ?? []).map((g) => ({
      ...syncIdField(sync, g, SUBGROUP_BACKUP_FIELDS),
      ...exportColumns(g, SUBGROUP_BACKUP_FIELDS),
    })),
    players: players.map((p, i) => ({
      ...syncIdField(sync, p, PLAYER_BACKUP_FIELDS),
      ...exportColumns(p, PLAYER_BACKUP_FIELDS),
      ...refRankField(playerKeys.refRankOf(i)),
      subgroupName: p.subgroupId ? (subgroupIdToName.get(p.subgroupId) ?? null) : null,
    })),
    teams: teams.map((t, i) => ({
      ...syncIdField(sync, t, TEAM_BACKUP_FIELDS),
      // Team leagues, Phase 5 review m21: the team's id when backed up — not a
      // column (a restored team gets a new id), only what a same-tournament
      // restore matches the team officials and open invitations by
      // (`matchRestoredTeam`, backup-restore.ts). Opaque; ignored elsewhere.
      sourceId: t.id,
      ...exportColumns(t, TEAM_BACKUP_FIELDS),
      // Team leagues, review finding M2: the snapshot's entries without the
      // club's contact data (`backupSquadSnapshot`).
      squadSnapshot: backupSquadSnapshot(t.squadSnapshot),
      ...refRankField(teamKeys.refRankOf(i)),
      members: t.members.map((m) => ({
        ...syncIdField(sync, m, TEAM_MEMBER_BACKUP_FIELDS),
        ...exportColumns(m, TEAM_MEMBER_BACKUP_FIELDS),
        playerRank: playerIdToRank.get(m.playerId) ?? 0,
      })),
      penalties: (t.penalties ?? []).map((p) => ({
        ...syncIdField(sync, p, TEAM_PENALTY_BACKUP_FIELDS),
        ...exportColumns(p, TEAM_PENALTY_BACKUP_FIELDS),
      })),
    })),
    stages: stages.map((s) => ({
      ...syncIdField(sync, s, STAGE_BACKUP_FIELDS),
      ...exportColumns(s, STAGE_BACKUP_FIELDS),
      // Playoff mini-stages point at the stage whose cut they resolve.
      parentStageIndex:
        s.parentStageId !== null ? (stageIdToIndex.get(s.parentStageId) ?? null) : null,
      groups: (s.groups ?? []).map((g) => ({
        ...syncIdField(sync, g, STAGE_GROUP_BACKUP_FIELDS),
        ...exportColumns(g, STAGE_GROUP_BACKUP_FIELDS),
      })),
      slots: (s.slots ?? []).map((slot) => ({
        ...syncIdField(sync, slot, STAGE_SLOT_BACKUP_FIELDS),
        ...exportColumns(slot, STAGE_SLOT_BACKUP_FIELDS),
        groupIndex:
          slot.groupId !== null ? (groupIdToIndex.get(slot.groupId) ?? null) : null,
        // Exactly one of the two is set (individual vs team stage). A ghost
        // reference degrades to rank 0, which matches no real entrant, so the
        // restore drops the slot rather than mis-linking it — same convention as
        // pairings (see backup-ghost-references.test.ts).
        playerRank: playerRank(slot.playerId),
        teamRank: slot.teamId !== null ? (teamIdToRank.get(slot.teamId) ?? 0) : null,
      })),
    })),
    rounds: tournament.roundsList.map((r) => ({
      ...syncIdField(sync, r, ROUND_BACKUP_FIELDS),
      ...exportColumns(r, ROUND_BACKUP_FIELDS),
      // Which stage this round belongs to, by pipeline position.
      stageIndex: r.stageId !== null ? (stageIdToIndex.get(r.stageId) ?? null) : null,
      koManualResolutions: exportResolutions(r.koManualResolutions, playerIdToRank, teamIdToRank),
      pairings: r.pairings.map((p) => ({
        ...syncIdField(sync, p, PAIRING_BACKUP_FIELDS),
        ...exportColumns(p, PAIRING_BACKUP_FIELDS),
        whitePlayerRank: playerIdToRank.get(p.whitePlayerId) ?? 0,
        blackPlayerRank: p.blackPlayerId ? (playerIdToRank.get(p.blackPlayerId) ?? null) : null,
        ...onlineGameField(p.onlineGame, sync),
      })),
      teamPairings: r.teamPairings.map((tp) => ({
        ...syncIdField(sync, tp, TEAM_PAIRING_BACKUP_FIELDS),
        ...exportColumns(tp, TEAM_PAIRING_BACKUP_FIELDS),
        homeTeamRank: teamIdToRank.get(tp.homeTeamId) ?? 0,
        awayTeamRank: tp.awayTeamId ? (teamIdToRank.get(tp.awayTeamId) ?? null) : null,
        boardPairings: tp.boardPairings.map((bp) => ({
          ...syncIdField(sync, bp, BOARD_PAIRING_BACKUP_FIELDS),
          ...exportColumns(bp, BOARD_PAIRING_BACKUP_FIELDS),
          whitePlayerRank: playerIdToRank.get(bp.whitePlayerId) ?? 0,
          blackPlayerRank: bp.blackPlayerId ? (playerIdToRank.get(bp.blackPlayerId) ?? null) : null,
          ...onlineGameField(bp.onlineGame, sync),
        })),
        // Only a league match has lineups: other files stay as they were.
        ...(tp.lineups && tp.lineups.length > 0
          ? {
              lineups: tp.lineups.map((l) => ({
                ...syncIdField(sync, l, MATCH_LINEUP_BACKUP_FIELDS),
                ...exportColumns(l, MATCH_LINEUP_BACKUP_FIELDS),
                entries: exportLineupEntries(l.entries, playerIdToRank),
              })),
            }
          : {}),
      })),
      // Announced byes / missed rounds, by player.
      excludedRounds: byRank(
        (r.excludedRounds ?? []).map((e) => ({
          ...syncIdField(sync, e, EXCLUDED_ROUND_BACKUP_FIELDS),
          ...exportColumns(e, EXCLUDED_ROUND_BACKUP_FIELDS),
          playerRank: playerRank(e.playerId),
        })),
      ),
    })),
    tiebreakConfigs: tournament.tiebreakConfigs.map((c) => ({
      ...syncIdField(sync, c, TIEBREAK_CONFIG_BACKUP_FIELDS),
      ...exportColumns(c, TIEBREAK_CONFIG_BACKUP_FIELDS),
    })),
    categoryConfigs: tournament.categoryConfigs.map((c) => ({
      ...syncIdField(sync, c, CATEGORY_CONFIG_BACKUP_FIELDS),
      ...exportColumns(c, CATEGORY_CONFIG_BACKUP_FIELDS),
    })),
    roundSchedules: tournament.roundSchedules.map((s) => ({
      ...syncIdField(sync, s, ROUND_SCHEDULE_BACKUP_FIELDS),
      ...exportColumns(s, ROUND_SCHEDULE_BACKUP_FIELDS),
    })),
    reportLayouts: tournament.reportLayouts.map((l) => ({
      ...syncIdField(sync, l, REPORT_LAYOUT_BACKUP_FIELDS),
      ...exportColumns(l, REPORT_LAYOUT_BACKUP_FIELDS),
    })),
    forbiddenPairs: tournament.forbiddenPairs.map((fp) => ({
      ...syncIdField(sync, fp, FORBIDDEN_PAIR_BACKUP_FIELDS),
      player1Rank: playerIdToRank.get(fp.player1Id) ?? 0,
      player2Rank: playerIdToRank.get(fp.player2Id) ?? 0,
    })),
    prizeConfigs: tournament.prizeConfigs.map((p) => ({
      ...syncIdField(sync, p, PRIZE_CONFIG_BACKUP_FIELDS),
      ...exportColumns(p, PRIZE_CONFIG_BACKUP_FIELDS),
    })),
    registrations: (tournament.registrations ?? []).map((reg) => ({
      ...syncIdField(sync, reg, REGISTRATION_BACKUP_FIELDS),
      ...exportColumns(reg, REGISTRATION_BACKUP_FIELDS),
      playerRank: playerRank(reg.playerId),
    })),
    teamRegistrations: (tournament.teamRegistrations ?? []).map((reg) => ({
      ...syncIdField(sync, reg, TEAM_REGISTRATION_BACKUP_FIELDS),
      ...exportColumns(reg, TEAM_REGISTRATION_BACKUP_FIELDS),
      teamRank: reg.teamId !== null ? (teamIdToRank.get(reg.teamId) ?? 0) : null,
    })),
    checkIns: byRank(
      (tournament.checkIns ?? []).map((c) => ({
        ...syncIdField(sync, c, CHECK_IN_BACKUP_FIELDS),
        ...exportColumns(c, CHECK_IN_BACKUP_FIELDS),
        playerRank: playerRank(c.playerId),
      })),
    ),
  };
}

/**
 * Create an automatic backup of a tournament before a critical action.
 * Returns the backup ID, or null if autoBackup is disabled or the tournament doesn't exist.
 * Never throws — backup failure must not block the critical action.
 */
export async function createAutoBackup(
  tournamentId: string,
  trigger: string,
  roundNumber?: number,
): Promise<string | null> {
  try {
    const tournament = await db.tournament.findUnique({
      where: { id: tournamentId },
      select: { autoBackup: true },
    });

    if (!tournament?.autoBackup) return null;

    return await writeSnapshot(tournamentId, trigger, roundNumber);
  } catch (error) {
    console.error(`[Backup] Auto-backup failed for tournament ${tournamentId}:`, error);
    return null;
  }
}

/**
 * The snapshot a restore takes of the state it replaces (trigger
 * BEFORE_RESTORE), so that every restore can be undone by restoring this
 * backup. Unlike `createAutoBackup` it ignores the tournament's `autoBackup`
 * switch — that governs the routine snapshots before pairings and overrides;
 * a restore replaces every row at once — and it throws when the snapshot
 * cannot be written (or the tournament is gone): the restore must not go on
 * without a way back. Used by both restore routes.
 */
export async function createRestoreSafetyBackup(
  tournamentId: string,
  /**
   * `BEFORE_SWT_OVERWRITE`: the snapshot before an `.SWT` overwrite;
   * `BEFORE_SYNC_PUSH`: before an offline push (src/lib/offline/push-apply.ts);
   * `RESULT_OVERRIDDEN`: before an administrator simulates a round of a real tournament.
   * Same guarantees.
   */
  trigger: "BEFORE_RESTORE" | "BEFORE_SWT_OVERWRITE" | "BEFORE_SYNC_PUSH" | "RESULT_OVERRIDDEN" = "BEFORE_RESTORE",
): Promise<string> {
  const id = await writeSnapshot(tournamentId, trigger);
  if (!id) throw new Error(`[Backup] No snapshot before the restore: tournament ${tournamentId} not found`);
  return id;
}

/** Store the tournament's current state as a backup row; null when it is gone. Throws on a failed write. */
async function writeSnapshot(
  tournamentId: string,
  trigger: string,
  roundNumber?: number,
): Promise<string | null> {
  const data = await buildBackupJson(tournamentId);
  if (!data) return null;

  const backup = await db.tournamentBackup.create({
    data: { tournamentId, trigger, roundNumber, data: data as object },
  });

  // Audit the auto-backup under a SYSTEM actor so the activity feed shows
  // why the row appeared without an arbiter touching anything. Best-effort
  // — the snapshot exists, the action that triggered it goes on.
  try {
    const { logAudit, systemActor } = await import("@/lib/audit");
    await logAudit({
      tournamentId,
      actor: systemActor("auto-backup"),
      type: "SYSTEM_AUTO_BACKUP",
      entity: { type: "backup", id: backup.id },
      meta: { trigger, roundNumber: roundNumber ?? null },
    });
  } catch (auditErr) {
    console.error(`[Backup] Audit row failed for tournament ${tournamentId}:`, auditErr);
  }

  console.log(`[Backup] Auto-backup created: ${trigger} for tournament ${tournamentId}`);
  return backup.id;
}
