/**
 * What a tournament backup carries, model by model and column by column
 * (altbach-day FINDING-25 / FINDING-33: the backup format lagged behind the
 * schema — e-mails, profile links, grades, registrations, `Round.wamPhase`
 * were silently lost on every restore).
 *
 * Every model that hangs off a tournament is listed in `BACKUP_MODELS`,
 * either with its column table (carried) or with the reason it is not, and
 * every scalar column of a carried model has exactly one policy here.
 * `__tests__/backup-fields.test.ts` compares both with Prisma (the
 * `<Model>ScalarFieldEnum`s and the relations in prisma/schema.prisma), so a
 * new column or a new tournament model fails the test until it is decided
 * here. The export (`buildBackupJson`, src/lib/backup.ts) and the restore /
 * import writer (`planBackupRows`, src/lib/backup-write.ts) are driven by the
 * same tables: a `carry` column is written and read back by name without
 * further code.
 *
 * Policies:
 * - `carry`: written under its own name and restored as it is. Absent in an
 *   older backup → the column's default (the key is left out of the insert).
 * - `carryJson`: the same for a nullable Json column (null → SQL NULL).
 * - `ref`: the id of another row of the tournament, written as a stable key
 *   (`as`: a starting rank, a stage index, a subgroup name, …) because every
 *   id is new after a restore.
 * - `sameTournament`: carried, but restored only onto the tournament the
 *   backup was taken of (see `BackupWriteContext`); elsewhere it is left
 *   empty, with the reason.
 * - `parent`: the owning row's id (the tournament, the round, the team, …),
 *   set by the writer.
 * - `fresh`: primary key and timestamps, written anew.
 * - `target` (Tournament only): kept from the target's row on a restore, the
 *   importer's / default value on an import.
 * - `skip`: deliberately not carried, with the reason.
 *
 * Pure: no database access.
 */
import { Prisma } from "@/generated/prisma/client";

export type BackupFieldPolicy =
  | { kind: "carry" }
  | { kind: "carryJson" }
  | { kind: "ref"; as: string }
  | { kind: "sameTournament"; why: string }
  | { kind: "parent" }
  | { kind: "fresh" }
  | { kind: "target"; why: string }
  | { kind: "skip"; why: string };

export type BackupFieldTable = Readonly<Record<string, BackupFieldPolicy>>;

const carry: BackupFieldPolicy = { kind: "carry" };
const carryJson: BackupFieldPolicy = { kind: "carryJson" };
const parent: BackupFieldPolicy = { kind: "parent" };
const fresh: BackupFieldPolicy = { kind: "fresh" };
const ref = (as: string): BackupFieldPolicy => ({ kind: "ref", as });
const target = (why: string): BackupFieldPolicy => ({ kind: "target", why });

/**
 * The columns of the Tournament row that are not settings
 * (`TOURNAMENT_NON_CLONEABLE_FIELDS`): every setting
 * (`TOURNAMENT_CLONEABLE_FIELDS`) is carried by `buildTournamentData`.
 */
export const TOURNAMENT_BACKUP_FIELDS: BackupFieldTable = {
  // Written as the backup's identity (restore-over-another-tournament check,
  // FINDING-26; the user-link rule); never written to a row.
  id: fresh,
  name: carry,
  status: carry,
  koTotalRounds: carry,
  // A backup from before the column: false when it has bracket rounds.
  koDropTogether: carry,
  chess960Sp: carry,
  // A test copy's backup imports as a test copy; a restore keeps the target's flag.
  isTestCopy: carry,
  rrHostPlayerId: ref("rrHostPlayerRank"),
  createdAt: fresh,
  updatedAt: fresh,
  createdById: target("ownership: the importer owns an import, a restore keeps the owner"),
  eventId: target("the event attachment is the target's (an import starts outside any event)"),
  publicSlug: target("the public URL is the target's (an import derives a new one)"),
  databaseKey: target("external identity of the source tournament"),
  fideEventCode: target("FIDE registration of the target event"),
  registrationOpen: target("registration lifecycle of the target"),
  registrationToken: target("secret; regenerated per tournament"),
  registrationDeadline: target("registration lifecycle of the target"),
  isInviteOnly: target("registration lifecycle of the target"),
  privacyVersion: target("consent versioning of the target"),
  fideMode: target("FIDE mode is enabled / revoked deliberately, never by a restore"),
  fideModeRevokedAt: target("belongs to the target's FIDE-mode history"),
  broadcastRevision: target("runtime counter of the live broadcast"),
  heroImageUrl: target("media lives outside the JSON backup"),
  externalSource: target("ingest provenance of the target"),
  externalRef: target("ingest provenance of the target"),
  sourceContentHash: target("ingest provenance of the target"),
  lastSyncedAt: target("ingest provenance of the target"),
  testCopyOfId: target("the copy route links a test copy to its source; never travels"),
  // Team leagues (Phase 2): the Ligenplan link to another tournament of the
  // season; an import is outside every season, a restore keeps the target's.
  parentDivisionId: target("the division above is another tournament: the target's link stays"),
  // Phase 2b: the play-off division is another tournament of the season, as above.
  playoffDivisionId: target("the play-off division is another tournament: the target's link stays"),
  // The completion mail's clock (src/lib/jobs/tournament-reminders.ts): an
  // import starts with none, so an imported finished tournament is never
  // mailed; a restore is not a finish and does not write it.
  completedAt: target("written only by the writers of COMPLETED; an import or a restore never sets it and clears it (completedAtFor imported)"),
  // Offline sync (docs/plans/offline-single-binary.md, Phase 3): the checkout
  // lock and the sync state are the target's. Never carried by a backup, a
  // copy, a test copy, an import or a restore; the sync payload's own
  // columns are decided in src/lib/offline/sync-columns.ts.
  checkedOutAt: target("offline sync: the checkout lock of the target"),
  checkedOutById: target("offline sync: the checkout lock of the target"),
  checkedOutDevice: target("offline sync: the checkout lock of the target"),
  syncRevision: target("offline sync: the target's push counter"),
  lastPushAt: target("offline sync: the target's last push"),
  syncState: target("offline sync: the target's stored push answer and sent registrations"),
  remoteId: target("offline sync (binary): the target's link to its online original"),
  remoteBaseUrl: target("offline sync (binary): the target's link to its online original"),
  remoteRevision: target("offline sync (binary): the target's link to its online original"),
  remoteLeagueSeason: target("offline sync (binary): the target's copy of its online original's season fact (team leagues, Phase 6 review m1); written by the checkout import from `sync.leagueSeason`"),
};

const PROFILE_LINK =
  "a link to a user account: valid only for the tournament it was made in (another tournament's / another server's users are not this one's players; the e-mail stays, so the usual e-mail match can link again)";

export const PLAYER_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  // The key every reference to a player is written with.
  startingRank: carry,
  name: carry,
  email: carry,
  title: carry,
  ratingNational: carry,
  ratingInternational: carry,
  ratingNationalAtStart: carry,
  ratingInternationalAtStart: carry,
  fideId: carry,
  nationalId: carry,
  birthDate: carry,
  federation: carry,
  sex: carry,
  club: carry,
  clubNumber: carry,
  klassenstufe: carry,
  publicRemark: carry,
  staffRemark: carry,
  pkz: carry,
  dwzIndex: carry,
  kFactor: carry,
  group: carry,
  type: carry,
  boardNumberPair: carry,
  rankCorrection: carry,
  pointsAdd: carry,
  koBracket: carry,
  subgroupId: ref("subgroupName"),
  active: carry,
  registeredBy: carryJson,
  preferredLocale: carry,
  profileConsent: carry,
  claimCode: {
    kind: "sameTournament",
    why: "unique across the server: the source tournament's row may still hold it",
  },
  entryFeeStatus: carry,
  feeAmount: carry,
  feeTier: carryJson,
  feeMethod: carry,
  feePaidAt: carry,
  withdrawnAt: carry,
  withdrawnReason: carry,
  acceptedRulesVersion: carry,
  acceptedPrivacyVersion: carry,
  photoConsent: carry,
  firstPortalVisitAt: carry,
  // Late entries and same-rank rows are listed in entry order.
  createdAt: carry,
  updatedAt: fresh,
  tournamentId: parent,
  userId: { kind: "sameTournament", why: PROFILE_LINK },
  // Team leagues, Phase 4: the squad entry the player was materialised from.
  // A value, not a link (no foreign key): it travels both ways with the
  // offline sync; on another server it names no entry (nothing counted).
  squadEntryId: carry,
  // WAM: counts for the group draw only (src/lib/wam/draw-groups.ts).
  wamRatingBoost: carry,
};

export const SUBGROUP_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  // Unique per tournament: the key a player's subgroup is written with.
  name: carry,
  createdAt: carry,
  tournamentId: parent,
};

export const TEAM_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  startingRank: carry,
  name: carry,
  shortName: carry,
  active: carry,
  // Team leagues (Phase 2): the club is a row outside the tournament. Onto
  // the same tournament the link comes back while the club exists
  // (`existingLeagueClubIds`); anywhere else (an import, another server, the
  // offline binary) it stays empty. The number within the club travels.
  leagueClubId: { kind: "sameTournament", why: "a link to a league club, a row outside the tournament: valid only on the server it was made on" },
  // League WTO port, phase 2: a joint team's second club, the same rule.
  secondLeagueClubId: { kind: "sameTournament", why: "a link to a league club (a joint team's second club), a row outside the tournament: valid only on the server it was made on" },
  clubTeamNumber: carry,
  // Final review B3: the director's delegation of the team to its club's
  // admins is a grant, server-kept like the officials: a same-tournament
  // restore gives it back to the matched team with the same club
  // (`relinkDelegations`), a push keeps the server's value.
  clubAdminsDelegated: { kind: "skip", why: "a grant to the club's admins (server-kept, like the officials): re-applied by a same-tournament restore, kept by a push" },
  // Phase 2b (P7): the round a withdrawn team's results stand up to.
  withdrawnAfterRound: carry,
  // Phase 3: the team's number in the Berger table.
  drawNumber: carry,
  // Phase 4: the participation confirmation, and the read-only squad
  // snapshot the offline binary validates lineups against.
  participationConfirmedAt: carry,
  squadSnapshot: carryJson,
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: parent,
};

export const TEAM_MEMBER_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  boardNumber: carry,
  playerId: ref("playerRank"),
  teamId: parent,
};

/**
 * A team's point deductions (Team leagues, Phase 2b, P5): written with the
 * team they belong to (`teams[].penalties`), as its roster is.
 */
export const TEAM_PENALTY_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  matchPoints: carry,
  boardPoints: carry,
  reason: carry,
  decidedOn: carry,
  fromRound: carry,
  createdAt: carry,
  updatedAt: fresh,
  tournamentId: parent,
  teamId: parent,
};

export const STAGE_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  // The key rounds, groups and playoff parents refer to.
  index: carry,
  name: carry,
  pairingSystem: carry,
  status: carry,
  rounds: carry,
  config: carry,
  transitionRule: carryJson,
  isPlayoff: carry,
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: parent,
  parentStageId: ref("parentStageIndex"),
};

export const STAGE_GROUP_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  index: carry,
  label: carry,
  stageId: parent,
};

export const STAGE_SLOT_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  seed: carry,
  entryRank: carry,
  createdAt: fresh,
  stageId: parent,
  groupId: ref("groupIndex"),
  playerId: ref("playerRank"),
  teamId: ref("teamRank"),
};

export const ROUND_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  roundNumber: carry,
  status: carry,
  wamPhase: carry,
  koBracketType: carry,
  koRoundIndex: carry,
  koTiebreakStage: carry,
  koParentRoundNumber: carry,
  // `[{ slotNumber, winnerId }]`: the winner written as a player / team rank.
  koManualResolutions: ref("koManualResolutions"),
  chess960Sp: carry,
  pairingSystem: carry,
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: parent,
  stageId: ref("stageIndex"),
};

export const PAIRING_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  boardNumber: carry,
  result: carry,
  isManual: carry,
  koBracketSlot: carry,
  koMatchNumber: carry,
  // Match formats: the game's own format, time control and weight.
  gameFormat: carry,
  gameTimeControl: carry,
  gameWeight: carry,
  chess960Sp: carry,
  encounterResults: carryJson,
  // Carried (players carry theirs): the TRF export tells a late entrant's
  // credited missed round from the pairing-allocated bye by comparing the
  // two (`trfRequestedByePlayerIds`); a fresh stamp made every entrant look
  // created before the round. Absent in an older backup → now.
  createdAt: carry,
  updatedAt: fresh,
  roundId: parent,
  whitePlayerId: ref("whitePlayerRank"),
  blackPlayerId: ref("blackPlayerRank"),
};

export const TEAM_PAIRING_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  homeScore: carry,
  awayScore: carry,
  isForfeit: carry,
  isManual: carry,
  matchNumber: carry,
  koBracketSlot: carry,
  koMatchNumber: carry,
  // Match formats: the game's own format, time control and weight.
  gameFormat: carry,
  gameTimeControl: carry,
  gameWeight: carry,
  // Team leagues, Phase 3: the match's date, its venue as a snapshot, the
  // postponement and the remarks travel. The venue and host-club links are
  // rows outside the tournament: restored onto the same tournament while the
  // venue / club exists (`existingVenueIds` / `existingLeagueClubIds`), empty
  // elsewhere (an import, another server, the offline binary — the snapshot
  // still names the venue).
  scheduledAt: carry,
  venueId: { kind: "sameTournament", why: "a link to a club venue, a row outside the tournament: valid only on the server it was made on (the snapshot travels)" },
  venueNumber: carry,
  venueName: carry,
  venueAddress: carry,
  hostClubId: { kind: "sameTournament", why: "a link to a league club, a row outside the tournament: valid only on the server it was made on" },
  postponedFrom: carry,
  clubRemark: carry,
  directorRemark: carry,
  factsChangedAt: carry,
  // Team leagues, Phase 5: the match report travels (its state is part of
  // the result: an approved report decides a no-show, `reportDecidesMatch`);
  // who entered / confirmed / approved are user ids of the server it was
  // made on — restored onto the same tournament only. The offline push
  // decides them itself (push-apply.ts, `applyPushedReports`).
  reportStatus: carry,
  reportedById: { kind: "sameTournament", why: "the reporting user's id: a user of the server it was made on" },
  reportedSide: carry,
  reportedAt: carry,
  reportLate: carry,
  confirmedById: { kind: "sameTournament", why: "the confirming user's id: a user of the server it was made on" },
  confirmedAt: carry,
  approvedById: { kind: "sameTournament", why: "the approving director's id: a user of the server it was made on" },
  approvedAt: carry,
  // League WTO port, phase 5: the match was scored lost by forfeit by a
  // team's withdrawal (SVW WTO § 8 (2)); carried with its results, so a
  // reinstatement after a restore still resets exactly what it wrote.
  withdrawalForfeit: carry,
  createdAt: fresh,
  updatedAt: fresh,
  roundId: parent,
  homeTeamId: ref("homeTeamRank"),
  awayTeamId: ref("awayTeamRank"),
};

/**
 * A side's lineup of a league match (team leagues, Phase 4), nested in its
 * match (`teamPairings[].lineups`). `entries` is JSON whose player ids are
 * written as starting ranks (`playerRank`, src/lib/backup.ts
 * `exportLineupEntries`) and mapped back by the writer; the squad entry ids
 * in it are values (no foreign key), as `Player.squadEntryId`.
 */
export const MATCH_LINEUP_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  side: carry,
  entries: ref("entries"),
  acceptedRules: carry,
  // Phase 5: the rules a captain's lineup breaks, open for the director.
  openBlocks: carry,
  // League WTO port, phase 4: the rule findings (rule, board, the name the
  // lineup shows; no contact data or identity keys). Carried: a restore keeps
  // what the director saw; a push keeps the server's for an unchanged lineup
  // and the server judges a changed one again (push-apply.ts,
  // `recheckPushedLineups`).
  findings: carryJson,
  submittedById: { kind: "sameTournament", why: "the submitting user's id: a user of the server it was made on" },
  submittedAt: carry,
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: parent,
  teamPairingId: parent,
};

export const BOARD_PAIRING_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  boardNumber: carry,
  result: carry,
  // Team leagues, Phase 5: the director's official score of the board.
  officialResult: carry,
  // League WTO port, phase 5: the forfeit was written by a team's withdrawal.
  withdrawalForfeit: carry,
  chess960Sp: carry,
  whiteIsHome: carry,
  teamPairingId: parent,
  whitePlayerId: ref("whitePlayerRank"),
  blackPlayerId: ref("blackPlayerRank"),
};

/**
 * A game played online (docs/plans/online-play.md, "Saved games"): carried
 * inside its pairing / board pairing (`onlineGame` of the backup's game), so
 * a finished game stays replayable after a restore. A game that was running
 * (ACTIVE / PAUSED) is restored ABORTED, without a running clock
 * (`restoredOnlineGameState`, backup-write.ts).
 */
export const ONLINE_GAME_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  status: carry,
  startFen: carry,
  currentFen: carry,
  moves: carry,
  clocks: carry,
  ply: carry,
  whiteMs: carry,
  blackMs: carry,
  incrementMs: carry,
  turnStartedAt: carry,
  deadlineAt: carry,
  drawOfferBy: carry,
  termination: carry,
  result: carry,
  settledAt: carry,
  version: carry,
  startedAt: carry,
  finishedAt: carry,
  updatedAt: fresh,
  tournamentId: parent,
  roundId: parent,
  // The pairing or board pairing the game is nested in (exactly one).
  pairingId: parent,
  boardPairingId: parent,
};

/** Announced byes / missed rounds of a round. */
export const EXCLUDED_ROUND_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  status: carry,
  requestedBy: carry,
  requestedAt: carry,
  note: carry,
  playerId: ref("playerRank"),
  roundId: parent,
};

export const REGISTRATION_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  email: carry,
  status: carry,
  // Its `_userId` (the registrant's account) is a profile link: dropped
  // outside the source tournament, like `Player.userId`.
  playerData: carry,
  rejectionNote: carry,
  fideCheck: carry,
  manageTokenHash: { kind: "sameTournament", why: "unique across the server: the source tournament's row may still hold it" },
  waitlistPosition: carry,
  promotedAt: carry,
  promotionMail: carry,
  promotionTokenHash: { kind: "sameTournament", why: "unique across the server: the source tournament's row may still hold it" },
  feeAmount: carry,
  feeTier: carryJson,
  registeredByUserId: { kind: "sameTournament", why: PROFILE_LINK },
  createdAt: carry,
  updatedAt: fresh,
  tournamentId: parent,
  playerId: ref("playerRank"),
};

export const TEAM_REGISTRATION_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  email: carry,
  status: carry,
  // `_userId` as in `Registration.playerData`.
  teamData: carry,
  rejectionNote: carry,
  createdAt: carry,
  updatedAt: fresh,
  tournamentId: parent,
  teamId: ref("teamRank"),
};

export const CHECK_IN_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  method: carry,
  checkedAt: carry,
  playerId: ref("playerRank"),
  tournamentId: parent,
};

export const TIEBREAK_CONFIG_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  tiebreakType: carry,
  priority: carry,
  parameters: carryJson,
  tournamentId: parent,
};

export const CATEGORY_CONFIG_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  type: carry,
  name: carry,
  maxValue: carry,
  minValue: carry,
  priority: carry,
  genderFilter: carry,
  // Absent in a backup taken before D6.3 → the default, no prize.
  prizeAmounts: carry,
  tournamentId: parent,
};

export const ROUND_SCHEDULE_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  roundNumber: carry,
  dateTime: carry,
  // Team leagues, Phase 3: a central round and its venue (snapshot carried;
  // the link only onto the same tournament while the venue exists).
  isCentral: carry,
  centralVenueId: { kind: "sameTournament", why: "a link to a club venue, a row outside the tournament: valid only on the server it was made on (the snapshot travels)" },
  centralVenueNumber: carry,
  centralVenueName: carry,
  centralVenueAddress: carry,
  graceMinutes: carry,
  pausedAt: carry,
  updatedAt: fresh,
  tournamentId: parent,
};

export const REPORT_LAYOUT_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  name: carry,
  reportType: carry,
  isDefault: carry,
  columns: carry,
  fontSize: carry,
  fontFamily: carry,
  linesPerPage: carry,
  createdAt: fresh,
  updatedAt: fresh,
  tournamentId: parent,
};

export const FORBIDDEN_PAIR_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  tournamentId: parent,
  player1Id: ref("player1Rank"),
  player2Id: ref("player2Rank"),
};

export const PRIZE_CONFIG_BACKUP_FIELDS: BackupFieldTable = {
  id: fresh,
  place: carry,
  amount: carry,
  tournamentId: parent,
};

/**
 * Every model below a tournament (a relation chain to Tournament): carried
 * with its column table, or not carried with the reason.
 */
export const BACKUP_MODELS: Readonly<Record<string, BackupFieldTable | { notCarried: string }>> = {
  Tournament: TOURNAMENT_BACKUP_FIELDS,
  Player: PLAYER_BACKUP_FIELDS,
  Subgroup: SUBGROUP_BACKUP_FIELDS,
  Team: TEAM_BACKUP_FIELDS,
  TeamMember: TEAM_MEMBER_BACKUP_FIELDS,
  TeamPenalty: TEAM_PENALTY_BACKUP_FIELDS,
  Stage: STAGE_BACKUP_FIELDS,
  StageGroup: STAGE_GROUP_BACKUP_FIELDS,
  StageSlot: STAGE_SLOT_BACKUP_FIELDS,
  Round: ROUND_BACKUP_FIELDS,
  Pairing: PAIRING_BACKUP_FIELDS,
  TeamPairing: TEAM_PAIRING_BACKUP_FIELDS,
  BoardPairing: BOARD_PAIRING_BACKUP_FIELDS,
  MatchLineup: MATCH_LINEUP_BACKUP_FIELDS,
  OnlineGame: ONLINE_GAME_BACKUP_FIELDS,
  ExcludedRound: EXCLUDED_ROUND_BACKUP_FIELDS,
  Registration: REGISTRATION_BACKUP_FIELDS,
  TeamRegistration: TEAM_REGISTRATION_BACKUP_FIELDS,
  CheckIn: CHECK_IN_BACKUP_FIELDS,
  TiebreakConfig: TIEBREAK_CONFIG_BACKUP_FIELDS,
  CategoryConfig: CATEGORY_CONFIG_BACKUP_FIELDS,
  RoundSchedule: ROUND_SCHEDULE_BACKUP_FIELDS,
  ReportLayout: REPORT_LAYOUT_BACKUP_FIELDS,
  ForbiddenPair: FORBIDDEN_PAIR_BACKUP_FIELDS,
  PrizeConfig: PRIZE_CONFIG_BACKUP_FIELDS,
  ResultSubmission: {
    notCarried: "a pending portal submission of a game: the result itself is on the pairing; a restore rewinds to games the submission may not fit",
  },
  ResultDispute: {
    notCarried: "a portal dispute workflow of a game (or a captain's of a league match, Phase 5): the decided result is on the pairing / board",
  },
  ArmageddonBid: {
    notCarried: "the players' bids before an Armageddon: who has Black is on the pairing; a restore rewinds to games the bids may not fit",
  },
  TeamOfficial: {
    // Team leagues, Phase 5, decided: a grant is personal (an account's
    // access, its e-mail), not a tournament record — a backup carries none (an
    // import elsewhere must not hand another server's accounts a team). A
    // restore onto the same tournament re-links the officials of a team of
    // the same name (backup-restore.ts, `relinkTeamOfficials`); the offline
    // push keeps them (push-apply.ts, kept rows).
    notCarried: "a person's access to a team (captain, deputy, mail recipient): personal, not a tournament record; re-linked by team name on a same-tournament restore",
  },
  PostponementRequest: {
    // Review finding 19, decided: a same-tournament restore drops the requests
    // (its delete cascades them), as ResultDispute — a restore rewinds to
    // matches an open request may not fit; the offline push keeps them
    // (push-apply.ts, kept rows) — a push is the server's own state plus the
    // laptop's changes, not a rewind.
    notCarried: "a postponement workflow between two clubs and the director (team leagues, Phase 3): the decided date is on the match; a restore drops the requests as it drops disputes",
  },
  BroadcastSource: { notCarried: "live PGN feed configuration with its own lifecycle (external)" },
  BroadcastGame: {
    notCarried: "ingested live game data, refetched from the feed; the ONLINE source's rows are rebuilt from the restored OnlineGame rows (rebuildOnlineMirror)",
  },
  OnlineChatMessage: {
    notCarried: "private chat between the two players and the arbiters during a game: conversation, not a tournament record; the game's moves and result are carried with the OnlineGame",
  },
  TournamentImage: { notCarried: "banner / gallery media in object storage, outside the JSON backup" },
  MagicLinkToken: { notCarried: "login secret; never leaves the server" },
  Highlight: { notCarried: "derived feed items, recomputed from results" },
  TournamentCollaborator: {
    notCarried: "access rights of the target tournament: a restore keeps them, an import is the importer's",
  },
  ClubTournament: {
    notCarried: "the club rating a tournament belongs to: the club's record, not the tournament's; a restore keeps it, an import belongs to no club",
  },
  ClubTournamentPlayer: {
    notCarried: "a club admin's assignment of players to club members (by player id): kept by a restore, which gives the rows their ids back",
  },
  TournamentBackup: { notCarried: "the backups themselves" },
  TournamentAuditEvent: { notCarried: "the audit trail survives every restore and is the target's" },
  WaitlistEvent: { notCarried: "the history of the target tournament's waiting list; the entries themselves are registrations" },
  PlayerReport: { notCarried: "a player's word to the arbiter about a running game: what followed is on the game and the player" },
  ScoreSheet: { notCarried: "the players' own score sheets: a restore of the same tournament keeps them (score-sheets/relink.ts); their photos are private and outside the JSON" },
  ScoreSheetPhoto: { notCarried: "as ScoreSheet" },
  Survey: { notCarried: "kept by a restore; the answers must not leave the server one by one" },
  SurveyParticipant: { notCarried: "who took part is shown to nobody; kept by a restore (score-sheets/relink.ts)" },
  SurveyAnswer: { notCarried: "anonymous answers, shown only from five on: a backup would show each of them" },
  HallPlan: { notCarried: "where the tables stand in the hall: kept by a restore; for another tournament there are templates" },
  ReminderSent: { notCarried: "mail bookkeeping of the target tournament" },
  PushFollow: { notCarried: "device subscriptions of the target tournament" },
  TournamentFollowUp: { notCarried: "the link between two tournaments (a stage and its final): a restore keeps the target's, an import has none" },
  TournamentFollowUpPlan: { notCarried: "which places go into which final: names other tournaments; a restore keeps the target's" },
};

/**
 * Where a backup is written: onto the tournament it was taken of (an undo),
 * or anywhere else (an import as a new tournament, or — after the arbiter
 * accepted RESTORE_OTHER_TOURNAMENT — another tournament's backup).
 *
 * The user-link rule (`sameTournament` columns, the `_userId` of the
 * registration envelopes): restored onto the same tournament the profile
 * links come back — for every user that still exists — and the server-unique
 * claim codes with them; anywhere else they stay empty, because the people
 * of the source tournament are not players of this one (and on another
 * server the ids name nobody). The e-mails always travel: the usual e-mail
 * match links a profile again where it belongs.
 */
export interface BackupWriteContext {
  sameTournament: boolean;
  /** The users among the backup's `userId`s that exist (read by the caller). */
  existingUserIds: ReadonlySet<string>;
  /**
   * Claim codes of the backup a player of another tournament holds now (read
   * by the caller, `heldClaimCodes`): left empty, as `claimCode` is unique.
   */
  heldClaimCodes?: ReadonlySet<string>;
  /**
   * The league clubs among the backup's `Team.leagueClubId`s that exist (read
   * by the caller, `existingLeagueClubIds`): a link to a club deleted meanwhile
   * is left empty. Absent: the links are written as they are.
   */
  existingLeagueClubIds?: ReadonlySet<string>;
  /**
   * The club venues among the backup's venue links (`TeamPairing.venueId`,
   * `RoundSchedule.centralVenueId`) that exist (read by the caller,
   * `existingVenueIds`): a link to a venue deleted meanwhile is left empty
   * (the snapshot still names it). Absent: the links are written as they are.
   */
  existingVenueIds?: ReadonlySet<string>;
  /**
   * League WTO port: the tournament written is a division of a league season
   * (the restore's target; an import is in no season). A bare TEAM_BERLIN of
   * a backup before format 1.2 keeps its old "every match" meaning unless
   * written into a division (`legacyTeamBerlinParameters`), as the migration
   * `20261221000000_league_wto_defaults` did for the stored rows.
   */
  leagueDivision?: boolean;
}

/**
 * The carried columns of one row, by name, for the backup file. Typed as a
 * part of the row (the table decides which part at run time).
 */
export function exportColumns<R extends object>(row: R, table: BackupFieldTable): Partial<R> {
  const source = row as Readonly<Record<string, unknown>>;
  const out: Record<string, unknown> = {};
  for (const [field, policy] of Object.entries(table)) {
    if (policy.kind !== "carry" && policy.kind !== "carryJson" && policy.kind !== "sameTournament") continue;
    // A database row has every column (null when empty); a key a caller's
    // row does not hold is left out rather than invented.
    if (source[field] !== undefined) out[field] = source[field];
  }
  return out as Partial<R>;
}

/**
 * The carried columns of one backup row as insert data: a key absent from an
 * older backup stays absent (the column default applies); `sameTournament`
 * columns only onto the same tournament.
 */
export function importColumns(
  raw: Readonly<Record<string, unknown>>,
  table: BackupFieldTable,
  ctx: Pick<BackupWriteContext, "sameTournament">,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [field, policy] of Object.entries(table)) {
    const value = raw[field];
    if (value === undefined) continue;
    if (policy.kind === "carry") out[field] = value;
    else if (policy.kind === "carryJson") out[field] = value === null ? Prisma.DbNull : value;
    else if (policy.kind === "sameTournament" && ctx.sameTournament) out[field] = value;
  }
  return out;
}
