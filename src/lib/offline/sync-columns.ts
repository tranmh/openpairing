/**
 * What an offline sync carries and what it never touches
 * (docs/plans/offline-single-binary.md, Phase 3, "Phase 3a result").
 *
 * Two pinned tables, both checked against Prisma by
 * `__tests__/sync-columns.test.ts` (a new column or tournament model fails
 * there until it is decided here):
 *
 * - `TOURNAMENT_PUSH_FIELDS`: every column of the Tournament row that is not
 *   a setting (`TOURNAMENT_NON_CLONEABLE_FIELDS`) — the settings
 *   (`TOURNAMENT_CLONEABLE_FIELDS`) always travel with the payload's
 *   `tournament` section. Per column: may a push change it, and why.
 * - `SYNC_MODELS`: every model below a tournament (`BACKUP_MODELS`): carried
 *   by the payload, kept online across the rewrite, or never touched.
 *
 * Pure: no database access.
 */
import type { Prisma } from "@/generated/prisma/client";

/**
 * The nine sync columns of `Tournament` and `Event` (migration
 * `20261217010023_offline_sync`). Finding 51: they must never reach an
 * answer of the hosted platform, so both Prisma clients (`src/lib/db.ts`:
 * PostgreSQL and the offline profile's PGlite client) omit them from every
 * result by default — `SYNC_COLUMNS_OMIT` is their global `omit`. A read that
 * needs one names it in an explicit `select` (the checkout guard, the
 * dashboard layout, the sync routes). Writes are unaffected: `create` /
 * `update` inputs still accept the columns. Raw SQL is not covered by the
 * omit: no raw `SELECT *` / `RETURNING *` / `to_jsonb` reads these tables
 * (checked in the Phase 3a fix round). Pinned against the Prisma model fields
 * by `__tests__/sync-columns.test.ts`.
 */
export const SYNC_COLUMN_NAMES = [
  "checkedOutAt",
  "checkedOutById",
  "checkedOutDevice",
  "syncRevision",
  "lastPushAt",
  "syncState",
  "remoteId",
  "remoteBaseUrl",
  "remoteRevision",
] as const;

const OMIT_SYNC_COLUMNS = {
  checkedOutAt: true,
  checkedOutById: true,
  checkedOutDevice: true,
  syncRevision: true,
  lastPushAt: true,
  syncState: true,
  remoteId: true,
  remoteBaseUrl: true,
  remoteRevision: true,
} as const;

/** The global `omit` of both Prisma clients (see `SYNC_COLUMN_NAMES`). */
export const SYNC_COLUMNS_OMIT = {
  // `remoteLeagueSeason` (Tournament only): a binary-side fact like the remote link; a read that needs it selects it.
  tournament: { ...OMIT_SYNC_COLUMNS, remoteLeagueSeason: true },
  event: OMIT_SYNC_COLUMNS,
} as const satisfies Prisma.GlobalOmitConfig;

export type TournamentPushPolicy =
  /** The payload's `tournament` section writes it (as the restore does). */
  | { kind: "payload" }
  /** The payload's `sync.tournament` section writes it (not in a backup). */
  | { kind: "pushed"; why: string }
  /** Must equal the server's value, else the push is refused. */
  | { kind: "identity"; why: string }
  /** The server's value stays; the push never changes it. */
  | { kind: "server"; why: string }
  /** Computed by the push writer (the completion clock). */
  | { kind: "derived"; why: string };

const payload: TournamentPushPolicy = { kind: "payload" };
const pushed = (why: string): TournamentPushPolicy => ({ kind: "pushed", why });
const server = (why: string): TournamentPushPolicy => ({ kind: "server", why });

const SYNC_STATE = "the server's checkout lock / sync state, written only by the sync routes";
const REMOTE = "the binary's link to its online original; unused on the server";
const INGEST = "ingest provenance of the online tournament";

export const TOURNAMENT_PUSH_FIELDS: Readonly<Record<string, TournamentPushPolicy>> = {
  id: { kind: "identity", why: "the payload must be this tournament's (`tournament.id`)" },
  name: payload,
  status: payload,
  koTotalRounds: payload,
  koDropTogether: payload,
  chess960Sp: payload,
  rrHostPlayerId: payload,
  isTestCopy: {
    kind: "identity",
    why: "a test copy's random results must never become a real tournament's, nor a real one become a rehearsal",
  },
  createdAt: server("the online creation time stays"),
  updatedAt: server("timestamp (set by the write)"),
  createdById: server("ownership: the arbiter runs the tournament offline, they never change who owns it"),
  eventId: server("the event attachment is decided online (event checkout is Phase 3b)"),
  publicSlug: server("the public URL and the QR codes printed with it stay; the binary checks a slug only against its own database"),
  databaseKey: server(INGEST),
  fideEventCode: pushed("the arbiter enters the FIDE event code in the settings, offline as online"),
  registrationOpen: pushed("closing the registration on site applies online, where players register"),
  registrationDeadline: pushed("the registration's deadline, set in the settings"),
  isInviteOnly: pushed("the registration's mode, set in the settings"),
  registrationToken: server("secret of the online registration link; never leaves the server"),
  privacyVersion: server("consent versioning of the online platform"),
  fideMode: pushed("FIDE mode follows the games: a revocation offline (a break-glass) must not be undone online"),
  fideModeRevokedAt: pushed("belongs to the FIDE-mode history that travels with fideMode"),
  broadcastRevision: server("runtime counter of the live snapshots; the push bumps it after its commit"),
  heroImageUrl: server("images are files on the server, outside the payload"),
  externalSource: server(INGEST),
  externalRef: server(INGEST),
  sourceContentHash: server(INGEST),
  lastSyncedAt: server(INGEST),
  testCopyOfId: server("the link of a test copy to its original is the server's"),
  // Team leagues (Phase 2): the division's level and slots are settings and
  // travel with the payload; the tree is the season's, administered online.
  parentDivisionId: server("the Ligenplan tree is the season's, decided online; the division above is another tournament the laptop does not hold"),
  playoffDivisionId: server("the play-off division is another tournament of the season, decided online; the laptop does not hold it"),
  completedAt: {
    kind: "derived",
    why: "a push is the arbiter's own run, not an import: reaching COMPLETED stamps the clock (and fires what a finish fires online), staying COMPLETED keeps it, anything else clears it",
  },
  checkedOutAt: server(SYNC_STATE),
  checkedOutById: server(SYNC_STATE),
  checkedOutDevice: server(SYNC_STATE),
  syncRevision: server(SYNC_STATE),
  lastPushAt: server(SYNC_STATE),
  syncState: server(SYNC_STATE),
  remoteId: server(REMOTE),
  remoteBaseUrl: server(REMOTE),
  remoteRevision: server(REMOTE),
  remoteLeagueSeason: server(
    "the binary's copy of the season fact of the tournament it checked out (team leagues, Phase 6 review m1): written by the checkout import from the payload's `sync.leagueSeason`, never pushed; NULL and unused on the server",
  ),
};

/** The columns the payload's `sync.tournament` section carries. */
export const PUSHED_TOURNAMENT_COLUMNS = Object.entries(TOURNAMENT_PUSH_FIELDS)
  .filter(([, p]) => p.kind === "pushed")
  .map(([field]) => field);

export type SyncModelPolicy =
  /** The payload carries its rows, ids included; a push rewrites them. */
  | { kind: "carried"; why?: string }
  /**
   * The server's rows survive the rewrite: read before the delete, written
   * back (same ids) where the rows they hang on still exist.
   */
  | { kind: "kept"; why: string }
  /** Rows of another lifecycle the push never deletes or writes. */
  | { kind: "serverOnly"; why: string };

const carried: SyncModelPolicy = { kind: "carried" };

/** Every model of `BACKUP_MODELS`, by its sync policy. */
export const SYNC_MODELS: Readonly<Record<string, SyncModelPolicy>> = {
  Tournament: { kind: "carried", why: "its settings and state; the columns per TOURNAMENT_PUSH_FIELDS" },
  Player: { kind: "carried", why: "profile links (userId) and claim codes are the server's: kept from the server's row of the same id, empty for a player made offline" },
  Subgroup: carried,
  Team: {
    kind: "carried",
    why: "its club links (leagueClubId, a joint team's secondLeagueClubId) and its delegation to the club's admins (clubAdminsDelegated) are the server's: kept from the server's row of the same id, empty / off offline (club tables stay online; the team name carries the club's name); clubTeamNumber travels",
  },
  TeamMember: carried,
  TeamPenalty: { kind: "carried", why: "a team's point deductions (Phase 2b) are part of its table: decided on site or online, they travel with the team" },
  Stage: carried,
  StageGroup: carried,
  StageSlot: carried,
  Round: carried,
  Pairing: carried,
  TeamPairing: {
    kind: "carried",
    why: "its match report (Phase 5) is the server's for a match whose boards the push leaves unchanged; a match changed offline arrives APPROVED by the pushing director (push-apply.ts, `applyPushedReports`); the laptop's user ids never land; the withdrawal flag (league WTO port, phase 5) travels with the results and counts as one of them: a boardless withdrawal forfeit arrives APPROVED by rule, and a match whose result the push changed is judged again after the commit (`recheckPushedLineups`, `resultMatchIds`)",
  },
  BoardPairing: { kind: "carried", why: "its results, official score and withdrawal flag (league WTO port, phase 5) travel; the report of its match follows TeamPairing" },
  MatchLineup: {
    kind: "carried",
    why: "a league match's lineups (Phase 4) are entered on site: they travel with the match; who submitted is the server's for an unchanged lineup, the pushing user's otherwise (push-apply.ts); the server re-checks the cross-team rules and answers `lineupNotices`; the rule findings (league WTO port, phase 4) are the server's for an unchanged lineup and judged again for a changed one under the violation mode WARN (`recheckPushedLineups`)",
  },
  OnlineGame: carried,
  ExcludedRound: carried,
  Registration: {
    kind: "carried",
    why: "plus the registrations made online during the checkout, which the push keeps and returns once (push-plan.ts, `splitRegistrations`)",
  },
  TeamRegistration: { kind: "carried", why: "as Registration" },
  CheckIn: carried,
  TiebreakConfig: carried,
  CategoryConfig: carried,
  RoundSchedule: carried,
  ReportLayout: carried,
  ForbiddenPair: carried,
  PrizeConfig: carried,
  ResultSubmission: {
    kind: "kept",
    why: "a portal / feed submission made before the checkout (new ones are refused during it, a venue feed's suggestions are not) stays while its game does",
  },
  ResultDispute: { kind: "kept", why: "a dispute raised before the checkout stays while its game and player do" },
  ArmageddonBid: { kind: "kept", why: "the players' bids before an Armageddon stay while its game and player do" },
  PostponementRequest: {
    kind: "kept",
    why: "postponement requests are online only (team leagues, Phase 3; offline the arbiter sets the date directly): a request stays while its match does",
  },
  BroadcastSource: { kind: "serverOnly", why: "live feed configuration; its round link is restored when the round still exists" },
  BroadcastGame: {
    kind: "kept",
    why: "a venue feed's games stay while their round does; the ONLINE source's mirror is rebuilt from the pushed games",
  },
  OnlineChatMessage: { kind: "kept", why: "the players' chat of a game stays while the game does" },
  TournamentImage: { kind: "serverOnly", why: "media files on the server; the uploading player's link is restored when the player still exists" },
  MagicLinkToken: { kind: "kept", why: "portal sign-ins: players stay signed in while their player row does" },
  Highlight: { kind: "kept", why: "feed items of a player stay while the player does" },
  TournamentCollaborator: { kind: "serverOnly", why: "access rights online" },
  ClubTournament: { kind: "serverOnly", why: "the club rating the tournament counts for (club tables stay online)" },
  ClubTournamentPlayer: { kind: "serverOnly", why: "a club admin's player assignments, by player id: a push keeps the ids" },
  TournamentBackup: { kind: "serverOnly", why: "the backups themselves (the push adds its safety backup)" },
  TournamentAuditEvent: { kind: "serverOnly", why: "the audit trail" },
  WaitlistEvent: { kind: "serverOnly", why: "the history of the waiting list, written online" },
  PlayerReport: { kind: "kept", why: "a player's report stays while the player does" },
  ScoreSheet: { kind: "serverOnly", why: "the players' own score sheets, by player and game id (a push keeps the ids)" },
  ScoreSheetPhoto: { kind: "serverOnly", why: "as ScoreSheet; the files are on the server" },
  Survey: { kind: "serverOnly", why: "the survey runs online" },
  SurveyParticipant: { kind: "serverOnly", why: "as Survey, by player id" },
  SurveyAnswer: { kind: "serverOnly", why: "as Survey, by nobody's name" },
  HallPlan: { kind: "serverOnly", why: "the plan of the hall as drawn on this server" },
  ReminderSent: { kind: "serverOnly", why: "mail bookkeeping online" },
  TournamentFollowUp: { kind: "serverOnly", why: "the link between a stage and its finals (tournaments of their own) stays online" },
  TournamentFollowUpPlan: { kind: "serverOnly", why: "which places go into which final: decided online" },
  PushFollow: { kind: "kept", why: "followers' devices stay subscribed while the player / team they follow does" },
  TeamOfficial: {
    kind: "kept",
    why: "team officials (captain, deputy, mail recipient; team leagues, Phase 5) are online grants: they stay while their team does; the captain routes are online only",
  },
};
