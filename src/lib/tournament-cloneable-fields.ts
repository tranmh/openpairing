import type { Prisma } from "@/generated/prisma/client";

/**
 * Single source of truth for which Tournament columns are *settings* that
 * must survive every duplication surface: POST /tournaments/[id]/copy,
 * POST /tournaments/[id]/split, and the JSON backup export/restore
 * (src/lib/backup.ts).
 *
 * Background: each of those surfaces used to enumerate fields by hand and
 * they drifted independently — `pairingEngine` was missing from all three,
 * so copying, splitting, or restoring a backup silently reverted the pairing
 * engine to bbpPairings (user-reported: "JaVaFo eingestellt und gespeichert,
 * aber er speichert es nicht wirklich"). `pairingAlgorithm`, the WAM-KO
 * block, unrated handling, and the self-service settings had the same
 * problem on at least one surface.
 *
 * Every scalar/enum column of the Tournament model must be classified in
 * exactly one of the two lists below — the drift test
 * (src/lib/__tests__/tournament-cloneable-fields.test.ts) parses
 * prisma/schema.prisma and fails when a new column is left unclassified.
 */
export const TOURNAMENT_CLONEABLE_FIELDS = [
  "type",
  "remarks",
  "descriptionDe",
  "descriptionEn",
  "organizer",
  "website",
  "email",
  "timeControl",
  "timeControlType",
  "director",
  "chiefArbiter",
  "chiefArbiterFideId",
  "deputyChiefArbiter",
  "arbiters",
  "federation",
  "location",
  "latitude",
  "longitude",
  "rounds",
  "boardCount",
  "dateFrom",
  "dateTo",
  "cutoffDate",
  "ageGroups",
  "ratingMinForRtg0",
  "sortingDisplay",
  "colorForHome",
  "allBoardsSameColor",
  "pairingsAccordingTo",
  "ratedFide",
  "ratedNational",
  "fideRatingType",
  "pointsForBye",
  "pointsForRequestedBye",
  "matchPointsForBye",
  "replays",
  "rrSortOrder",
  "rrMode",
  "sortStartRankAuto",
  "checkBoardOrder",
  "manualPairingAlways",
  "enterResultsExcluded",
  "isSchoolTournament",
  "pairingEngine",
  "pairingAlgorithm",
  "accelerationType",
  "initialColor",
  "clubProtection",
  "clubProtectionUntilRound",
  "clubProtectionMinScore",
  "chess960",
  "chess960Mode",
  "prizeCurrency",
  "prizeSplitMethod",
  "prizeDoublePrizes",
  "prizeRounding",
  "rulesText",
  "rulesUrl",
  "rulesVersion",
  "profileVisibilityDefault",
  "byeRequestCutoffHours",
  "disputeWindowMinutes",
  "entryFeeAmount",
  "defaultFeeStatus",
  // A setting, not registration lifecycle: the captain-registration
  // preference is carried over (mirrors checkInEnabled).
  "allowTeamRegistration",
  "checkInEnabled",
  "resultEntryMode",
  // Online play (docs/plans/online-play.md): settings, not games — the
  // duplicate plays online with the same time control and chat switch.
  "onlinePlay",
  "onlineBaseMinutes",
  "onlineIncrementSeconds",
  "onlineChatEnabled",
  // Encounters: several games per Swiss round (docs/plans/swiss-encounters.md).
  "encounterGames",
  "encounterMode",
  "encounterDrawsAllowed",
  "encounterPointsWin",
  "encounterPointsDraw",
  "encounterPointsLoss",
  "encounterScoring",
  "wamKoEnabled",
  "wamKoGamesPerMatch",
  "wamKoQualifyCount",
  "wamKoSeedingMethod",
  "wamKoBracketMode",
  "koBracketFormat",
  "koGrandFinalMode",
  "koGamesPerMatch",
  "koSeedingMethod",
  "koThirdPlaceMatch",
  "koTiebreakPolicy",
  "koTiebreakRapidTime",
  "koTiebreakBlitzTime",
  "koTiebreakArmageddonWhiteTime",
  "koTiebreakArmageddonBlackTime",
  "koRoundGames",
  "koPlayAllGames",
  "isMatch",
  "matchFirstWhite",
  "matchSections",
  "koRoundSections",
  "encounterSections",
  "encounterInSchedule",
  "roundPhases",
  "koAllStartUpper",
  "wamGameForm",
  // Self-registration: what it must state and how many players fit.
  "registrationRequiredFields",
  "registrationMaxPlayers",
  "entryFeeTiers",
  "organizerAddress",
  "postalCode",
  "accommodations",
  "koUpperStartCount",
  "koLowerStartCount",
  "koArmageddonBidding",
  "koArmageddonMaxSeconds",
  "unratedHandling",
  "unratedDefaultRating",
  "visibility",
  "autoBackup",
  // Team leagues (docs/plans/team-leagues.md, Phase 2): a division's level,
  // its promotion / relegation slots and its regulation option are settings —
  // a copied division (and the season rollover, which copies them) keeps them.
  "leagueLevel",
  "promotionSlots",
  "relegationSlots",
  "leagueStrikeWithdrawnPercent",
  // Phase 2b (league regulations): the division's scoring, its regulation
  // options, its play-off places and its target size are settings too.
  "leagueMatchPointsWin",
  "leagueMatchPointsDraw",
  "leagueMatchPointsLoss",
  "leagueMatchPointsForfeitLoss",
  "leagueOutcomeHalfBoards",
  "leagueWithdrawnLast",
  "leagueForfeitDeduction",
  "leagueDeductionTitle",
  "promotionPlayoff",
  "relegationPlayoff",
  "targetSize",
  // Phase 3: the schedule options of a division and its postponement rules.
  "scheduleSwapHomeAway",
  "scheduleLastRounds",
  "scheduleReturnLeg",
  "postponeOnlyEarlier",
  "postponeNoticeDays",
  "leagueReportEntrySide",
  "leagueEntryWindowHours",
  "leagueReleaseLineups",
  "leagueReleaseResults",
  // Phase 6: the minimum games of the public statistics.
  "leagueStatsMinGames",
  // Phase 4: lineups from the season's squad lists and the division's lineup rules.
  "leagueLineups",
  "leagueLineupRules",
  // League WTO port, phase 1: the report mode, the squad-list rules and the
  // relegation maximum (a rollover copies the source division's).
  "leagueReportMode",
  "leagueSquadRules",
  "relegationMax",
] as const satisfies readonly (keyof Prisma.TournamentUncheckedCreateInput)[];

export type TournamentCloneableField =
  (typeof TOURNAMENT_CLONEABLE_FIELDS)[number];

/**
 * Columns that deliberately do NOT follow a tournament through copy/split/
 * restore, with the reason. Keys must cover every remaining scalar/enum
 * column of the model (enforced by the drift test).
 */
export const TOURNAMENT_NON_CLONEABLE_FIELDS: Record<string, string> = {
  id: "primary key",
  name: "set by each caller (copy suffix / split group name / backup value)",
  status: "copy + split start fresh at SETUP; backup restores its own value",
  completedAt: "when the tournament reached COMPLETED (the completion mail's clock): a copy, split or test copy starts unfinished and never inherits it",
  createdAt: "timestamp",
  updatedAt: "timestamp",
  createdById: "ownership is assigned by the acting session, not inherited",
  eventId: "event attachment is a deliberate act on the new tournament",
  publicSlug: "must be unique — each surface derives its own",
  databaseKey: "external identity of the source tournament",
  fideEventCode: "FIDE registration identifies ONE event; a copy is a new one",
  registrationOpen: "registration lifecycle — each surface sets its own (a plain duplicate starts open, like any new tournament)",
  registrationToken: "secret; regenerated per tournament",
  registrationDeadline: "registration lifecycle, tied to the original dates",
  isInviteOnly: "registration lifecycle — duplicates start public",
  privacyVersion: "consent versioning — new tournaments get the current one",
  fideMode: "FIDE-mode status is per-event: ACTIVE must be re-enabled deliberately on the copy (enable rules re-check), and a REVOKED original must not taint a fresh tournament",
  fideModeRevokedAt: "belongs to the original's revocation, not the copy",
  rrHostPlayerId: "player-row FK; remapped/cleared by each surface",
  chess960Sp: "a copied tournament draws a fresh starting position",
  koDropTogether: "how a double elimination was begun: a new bracket follows the current rule (a copy with rounds and the backup carry it separately)",
  koTotalRounds: "derived at bracket generation (backup carries it separately)",
  broadcastRevision: "runtime counter",
  heroImageUrl: "media lifecycle is external to the JSON backup/copy",
  externalSource: "ingest provenance of the source tournament",
  externalRef: "ingest provenance of the source tournament",
  sourceContentHash: "ingest provenance of the source tournament",
  lastSyncedAt: "ingest provenance of the source tournament",
  isTestCopy: "set only by the copy route's test option; a copy of a test copy is a real tournament unless asked again (docs/plans/arbiter-flexibility.md, Phase 6)",
  testCopyOfId: "the copy route links a test copy to its source; never inherited",
  parentDivisionId: "the Ligenplan link to another tournament of the season: a copy, split or restore is not in that tree; the season rollover maps it to the next season's division itself",
  playoffDivisionId: "the play-off division is another tournament of the season: a copy, split or restore is not in that season; the rollover planner reads it, the director sets it per season",
  // Offline sync (docs/plans/offline-single-binary.md, Phase 3): a copy of a
  // checked-out tournament is not checked out, and has its own sync state.
  checkedOutAt: "offline sync: the checkout lock belongs to the original only",
  checkedOutById: "offline sync: the checkout lock belongs to the original only",
  checkedOutDevice: "offline sync: the checkout lock belongs to the original only",
  syncRevision: "offline sync: the original's push counter",
  lastPushAt: "offline sync: the original's last push",
  syncState: "offline sync: the original's stored push answer and sent registrations",
  remoteId: "offline sync (binary): the link to the online original; a copy is a new tournament",
  remoteBaseUrl: "offline sync (binary): the link to the online original",
  remoteRevision: "offline sync (binary): the link to the online original",
  remoteLeagueSeason: "offline sync (binary): the online original's season fact; a copy is in no season on the binary",
};

/**
 * Picks all cloneable setting columns off a loaded Tournament row, ready to
 * spread into `tx.tournament.create({ data: { ...here, name, ... } })`.
 * Callers add/override the non-cloneable fields explicitly.
 */
export function cloneTournamentFields<
  T extends Record<TournamentCloneableField, unknown>,
>(source: T): Omit<Pick<T, TournamentCloneableField>, "koRoundGames"> & { koRoundGames?: Prisma.InputJsonValue } {
  return Object.fromEntries(
    // An empty JSON column is left out: null is no value for it (and its default anyway).
    TOURNAMENT_CLONEABLE_FIELDS.filter((field) => field !== "koRoundGames" || source[field] != null).map((field) => [field, source[field]]),
  ) as Omit<Pick<T, TournamentCloneableField>, "koRoundGames"> & { koRoundGames?: Prisma.InputJsonValue };
}
