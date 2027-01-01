/**
 * The id-keeping push writer of the offline sync (docs/plans/offline-single-
 * binary.md, Phase 3, "Audit result" and "Phase 3a result").
 *
 * A push replaces the tournament's rows with the laptop's — like a restore,
 * but every row keeps its id (public player links, portal sign-ins and
 * follows stay valid), the rows players made online survive, and the
 * server's own columns (ownership, slug, profile links) are kept:
 *
 * 1. One transaction in the global lock order: `lockTournamentWide` as the
 *    restore takes it (rounds → players, stages, teams → Tournament row →
 *    round-set re-read; re-run when a round appeared meanwhile).
 * 2. The decision on the locked row (`planPush`: replay / refuse / apply),
 *    then the payload's identity, test-copy flag, FIDE mode and ids (an id of
 *    another tournament's row refuses the push, nothing written).
 * 3. Read what survives: the `kept` models of `SYNC_MODELS` (./sync-columns.ts),
 *    the players' profile links and claim codes, the registrations made
 *    online since the last checkout / push.
 * 4. Delete the children (`deleteTournamentChildren`, the restore's, scoped:
 *    online-made registrations and the portal sign-ins stay), write the
 *    payload's rows with their ids (`planBackupRows` + `writeBackupRows`),
 *    the Tournament row (`TOURNAMENT_PUSH_FIELDS`), then the kept rows where
 *    what they hang on still exists.
 * 5. `syncRevision` + 1, the answer stored under the push's id.
 *
 * Writers take `tx` and do no audit or backup (src/lib/CLAUDE.md, "Route
 * logic split"); `runPush` opens the transaction itself, as
 * `restoreTournamentFromBackup` does, so the binary, the routes and the tests
 * share one entry. The route passes its audit through `beforeWrite`.
 */
import type { Prisma, PrismaClient, TournamentStatus } from "@/generated/prisma/client";
import { Prisma as PrismaNs } from "@/generated/prisma/client";
import { buildTournamentData } from "@/lib/backup";
import { deleteTournamentChildren } from "@/lib/backup-restore";
import {
  REGISTRATION_BACKUP_FIELDS,
  TEAM_REGISTRATION_BACKUP_FIELDS,
  exportColumns,
} from "@/lib/backup-fields";
import { planBackupRows, writeBackupRows, type BackupRowPlan } from "@/lib/backup-write";
import { fillMaterialisedPlayers, recheckPushedLineups } from "@/lib/league/lineup-recheck";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { logReport, settleCaptainDisputes } from "@/lib/league/match-report-apply";
import type { ReportStatus } from "@/lib/league/match-report";
import { userActor } from "@/lib/audit";
import { fireMatchResult } from "@/lib/push/change";
import { completedAtFor } from "@/lib/completion-clock";
import { bumpBroadcastRevision, rebuildOnlineMirror } from "@/lib/online/mirror";
import { fireTournamentCompleted } from "@/lib/tournament-completed-hooks";
import { createManyInChunks } from "@/lib/row-id";
import { anonymizedPlayerFields } from "@/lib/profile/erasure";
import { eraseLeagueTraces } from "@/lib/league/erasure";
import { derivePlayerProfileKey } from "@/lib/profile/key";
import { lockTournamentWide, rerunOnRoundSetChange, RERUN } from "@/lib/rounds/tournament-wide";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import {
  clientIdRefusal,
  fideModePushRefusal,
  parseSyncState,
  planPush,
  serializeSyncState,
  splitRegistrations,
  syncBackupsToPrune,
  type ClientVersion,
  storePushAnswer,
  type PushAnswer,
  type StoredPushAnswer,
  type SyncRefusal,
  type SyncState,
} from "./push-plan";
import { clientIdProblem, foreignIdCollision, payloadIds, readSyncVersion, type SyncPayload } from "./sync-payload";
import { everyBoardHasResult } from "@/lib/league/match-decided";

type Tx = Prisma.TransactionClient;
type Rec = Record<string, unknown>;

/** The trigger of the snapshot every push takes first (`createRestoreSafetyBackup`). */
export const SYNC_SAFETY_BACKUP_TRIGGER = "BEFORE_SYNC_PUSH" as const;

export interface PushArgs {
  tournamentId: string;
  /** The laptop's state; null = a check-in without changes. */
  payload: SyncPayload | null;
  userId: string;
  pushId: string;
  baseRevision: number;
  client: ClientVersion;
  /** Release the checkout in the same transaction (check-in). */
  release: boolean;
  now?: Date;
  /** Phase 3b: pushed as part of this event's push (the tournament keeps its event marker until the check-in). */
  eventId?: string;
}

export type PushOutcome =
  | {
      kind: "applied";
      answer: PushAnswer;
      becameCompleted: boolean;
      /** When the checkout this push belonged to began (bounds the safety backups after a check-in too). */
      checkedOutAt: Date | null;
      /**
       * Team leagues, Phase 4 (review finding m8): what the re-check after
       * the commit looks at — the matches whose lineups this push brought new
       * or changed, and the time since which a squad change made online is
       * news (the previous push, else the checkout). Absent when the push
       * carries no lineup: nothing to re-check, no query. `resultMatchIds`
       * (league WTO port): the matches whose result the push changed or
       * approved — their reports are judged again (`recordReportFindings`)
       * even when their lineups came back unchanged.
       */
      lineupRecheck?: { matchIds: string[]; since: Date | null; resultMatchIds?: string[] };
      /** Team leagues, Phase 5 review m16: the matches the push approved (the approval push after the commit). */
      reportApprovals?: PushedApproval[];
    }
  | { kind: "replay"; answer: PushAnswer }
  | { kind: "refuse"; refusal: SyncRefusal };

/**
 * The answer of a repeated push, rebuilt from the stored ids: the same
 * registrations (read again; one deleted since is no longer listed).
 */
export async function replayPushAnswer(client: Pick<Tx, "registration" | "teamRegistration">, stored: StoredPushAnswer): Promise<PushAnswer> {
  const rows = await unsentRegistrations(client, stored.registrationIds, stored.teamRegistrationIds);
  return { syncRevision: stored.syncRevision, ...rows, checkedIn: stored.checkedIn };
}

export interface PushHooks {
  /** Inside the transaction, after every check, before the first write (the route's audit entry). */
  beforeWrite?: (tx: Tx) => Promise<void>;
  /** Test seam: inside the transaction after the delete, before the writes. */
  afterDelete?: (tx: Tx) => Promise<void>;
}

/** The sync columns and what a push decides on, read under the lock. */
const ROW_SELECT = {
  status: true,
  completedAt: true,
  isTestCopy: true,
  fideMode: true,
  checkedOutAt: true,
  checkedOutById: true,
  checkedOutDevice: true,
  syncRevision: true,
  syncState: true,
  lastPushAt: true,
} as const;

/** One push or check-in: checks, writes and the stored answer, all or nothing. */
export async function runPush(client: PrismaClient, args: PushArgs, hooks: PushHooks = {}): Promise<PushOutcome> {
  const server = await readSyncVersion(client);
  return rerunOnRoundSetChange((finalAttempt) =>
    client.$transaction(async (tx): Promise<PushOutcome | typeof RERUN> => {
      const lock = await lockTournamentWide(tx, args.tournamentId, {
        players: { mode: "delete", playerId: null },
        stagesAndTeams: true,
      });
      if (lock.roundsChanged && !finalAttempt) return RERUN;
      const row = await tx.tournament.findUnique({ where: { id: args.tournamentId }, select: ROW_SELECT });
      if (!row) return { kind: "refuse", refusal: { code: "NOT_CHECKED_OUT", status: 409 } };
      const state = parseSyncState(row.syncState);
      const decision = planPush(
        { ...row, syncState: state },
        { userId: args.userId, pushId: args.pushId, baseRevision: args.baseRevision, client: args.client },
        server,
      );
      if (decision.kind === "replay") return { kind: "replay", answer: await replayPushAnswer(tx, decision.answer) };
      if (decision.kind !== "apply") return decision;
      if (args.payload) {
        const refusal = await payloadRefusal(tx, args.tournamentId, args.payload, row);
        if (refusal) return { kind: "refuse", refusal };
      }
      await hooks.beforeWrite?.(tx);
      const now = args.now ?? new Date();
      if (!args.payload) {
        const answer = await releaseWithoutChanges(tx, args, row.syncRevision, state, now);
        return { kind: "applied", answer, becameCompleted: false, checkedOutAt: row.checkedOutAt };
      }
      return applyPayload(tx, args, args.payload, row, state, now, hooks);
    }, TOURNAMENT_WRITE_TX),
  );
}

/**
 * One tournament of an event push (Phase 3b, ./event-sync.ts), inside the
 * event's transaction and under its locks: the payload checks of a push and
 * the same writer (`applyPayload`), without the tournament's own revision
 * decision — the event's revision decides for the unit.
 */
export async function applyEventTournamentPushTx(
  tx: Tx,
  args: PushArgs & { eventId: string; payload: SyncPayload },
): Promise<Extract<PushOutcome, { kind: "applied" | "refuse" }>> {
  const row = await tx.tournament.findUnique({ where: { id: args.tournamentId }, select: ROW_SELECT });
  if (!row) return { kind: "refuse", refusal: { code: "SYNC_EVENT_TOURNAMENT_MISSING", status: 409 } };
  const refusal = await payloadRefusal(tx, args.tournamentId, args.payload, row);
  if (refusal) return { kind: "refuse", refusal };
  return applyPayload(tx, args, args.payload, row, parseSyncState(row.syncState), args.now ?? new Date(), {}) as Promise<
    Extract<PushOutcome, { kind: "applied" }>
  >;
}

/** The payload is this tournament's, keeps its test-copy flag and FIDE history, and names no foreign row. */
async function payloadRefusal(
  tx: Tx,
  tournamentId: string,
  payload: SyncPayload,
  row: { isTestCopy: boolean; fideMode: string },
): Promise<SyncRefusal | null> {
  const t = payload.tournament as Rec;
  if (t.id !== tournamentId) return { code: "SYNC_PAYLOAD_OTHER_TOURNAMENT", status: 409 };
  if ((t.isTestCopy === true) !== row.isTestCopy) {
    return { code: "SYNC_TEST_COPY_MISMATCH", status: 409 };
  }
  const fide = fideModePushRefusal(row.fideMode, payload.sync.tournament.fideMode);
  if (fide) return fide;
  const model = await foreignIdCollision(tx, tournamentId, payload as unknown as Rec);
  if (model) return { code: "SYNC_ID_COLLISION", status: 409, params: { model } };
  // A row new to the server gets the client's id: it must be record-id shaped (finding 70).
  const problem = await clientIdProblem(tx, tournamentId, payload as unknown as Rec);
  if (problem) return clientIdRefusal(problem);
  return null;
}

/** A registration row as the payload carries it (the answer hands these down). */
function registrationRow(reg: Rec, table: typeof REGISTRATION_BACKUP_FIELDS, ref: Rec): Rec {
  return { id: reg.id, ...exportColumns(reg, table), ...ref };
}

/** The registrations made online that the laptop has not been sent (with no player / team yet). */
async function unsentRegistrations(tx: Pick<Tx, "registration" | "teamRegistration">, ids: string[], teamIds: string[]) {
  const [regs, teamRegs] = await Promise.all([
    ids.length ? tx.registration.findMany({ where: { id: { in: ids } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }) : [],
    teamIds.length ? tx.teamRegistration.findMany({ where: { id: { in: teamIds } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }) : [],
  ]);
  return {
    registrations: regs.map((r) => registrationRow(r as Rec, REGISTRATION_BACKUP_FIELDS, { playerRank: null })),
    teamRegistrations: teamRegs.map((r) => registrationRow(r as Rec, TEAM_REGISTRATION_BACKUP_FIELDS, { teamRank: null })),
  };
}

const RELEASE = { checkedOutAt: null, checkedOutById: null, checkedOutDevice: null } as const;

/** A check-in without changes: the lock goes, nothing else is written. */
async function releaseWithoutChanges(tx: Tx, args: PushArgs, revision: number, state: SyncState, now: Date): Promise<PushAnswer> {
  const sent = new Set(state.registrationIds);
  const sentTeams = new Set(state.teamRegistrationIds);
  const [regs, teamRegs] = await Promise.all([
    tx.registration.findMany({ where: { tournamentId: args.tournamentId }, select: { id: true } }),
    tx.teamRegistration.findMany({ where: { tournamentId: args.tournamentId }, select: { id: true } }),
  ]);
  const fresh = await unsentRegistrations(
    tx,
    regs.map((r) => r.id).filter((id) => !sent.has(id)),
    teamRegs.map((r) => r.id).filter((id) => !sentTeams.has(id)),
  );
  const answer: PushAnswer = { syncRevision: revision, ...fresh, checkedIn: true };
  await tx.tournament.update({
    where: { id: args.tournamentId },
    data: {
      ...RELEASE,
      lastPushAt: now,
      syncState: serializeSyncState({ ...state, lastPush: { pushId: args.pushId, userId: args.userId, answer: storePushAnswer(answer) } }),
    },
  });
  return answer;
}

/** A date column of the `sync` section (a string over the wire). */
const dateOrNull = (v: unknown): Date | null => (v === null || v === undefined || v === "" ? null : new Date(v as string));

/** The rows of the `kept` models (sync-columns.ts), read before the delete. */
async function readKeptRows(tx: Tx, tournamentId: string) {
  const [submissions, disputes, feedGames, chat, tokens, highlights, follows, sources, images, postponements, matchLinks, centralVenues, teamOfficials, bids, playerReports] = await Promise.all([
    tx.resultSubmission.findMany({ where: { pairing: { round: { tournamentId } } } }),
    // A portal player's disputes, and (team leagues, Phase 5) a captain's,
    // raised by a user against a board of a league match.
    tx.resultDispute.findMany({
      where: { OR: [{ raisedBy: { tournamentId } }, { raisedByUserId: { not: null }, boardPairing: { teamPairing: { round: { tournamentId } } } }] },
    }),
    tx.broadcastGame.findMany({ where: { round: { tournamentId }, source: { kind: { not: "ONLINE" } } } }),
    tx.onlineChatMessage.findMany({ where: { game: { tournamentId } } }),
    tx.magicLinkToken.findMany({ where: { player: { tournamentId } } }),
    tx.highlight.findMany({ where: { player: { tournamentId } } }),
    tx.pushFollow.findMany({ where: { tournamentId, OR: [{ playerId: { not: null } }, { teamId: { not: null } }] } }),
    tx.broadcastSource.findMany({ where: { tournamentId, roundId: { not: null } }, select: { id: true, roundId: true } }),
    tx.tournamentImage.findMany({ where: { tournamentId, uploadedByPlayerId: { not: null } }, select: { id: true, uploadedByPlayerId: true } }),
    // Team leagues (Phase 3): postponement requests are online only; a match's
    // venue / host-club link and a central round's venue link are the
    // server's (club tables stay online; the snapshot travels).
    tx.postponementRequest.findMany({ where: { tournamentId } }),
    tx.teamPairing.findMany({
      where: { round: { tournamentId }, OR: [{ venueId: { not: null } }, { hostClubId: { not: null } }] },
      select: { id: true, venueId: true, venueName: true, hostClubId: true },
    }),
    tx.roundSchedule.findMany({
      where: { tournamentId, centralVenueId: { not: null } },
      select: { roundNumber: true, centralVenueId: true, centralVenueName: true },
    }),
    // Team leagues (Phase 5): the teams' officials are online grants.
    tx.teamOfficial.findMany({ where: { team: { tournamentId } } }),
    tx.armageddonBid.findMany({ where: { player: { tournamentId } } }),
    tx.playerReport.findMany({ where: { tournamentId } }),
  ]);
  return { submissions, disputes, feedGames, chat, tokens, highlights, follows, sources, images, postponements, matchLinks, centralVenues, teamOfficials, bids, playerReports };
}

/**
 * The server's club links of the matches and central rounds (sync-columns.ts,
 * TeamPairing / RoundSchedule): kept for the same match id / round number —
 * the binary has no club tables, so a pushed row never carries one. A venue
 * link is kept only while the pushed snapshot still names the server's venue
 * (review finding 19): a venue cleared or retyped offline drops the link —
 * the pages show a linked venue's live row, which would hide the offline
 * change.
 */
export function keepServerMatchLinks(kept: Pick<KeptRows, "matchLinks" | "centralVenues">, plan: Pick<BackupRowPlan, "teamPairing" | "roundSchedule">): void {
  const links = new Map(kept.matchLinks.map((m) => [m.id, m]));
  const sameVenue = (pushedName: unknown, serverName: string | null | undefined) =>
    typeof pushedName === "string" && pushedName !== "" && pushedName === serverName;
  for (const tp of plan.teamPairing) {
    const server = links.get(tp.id as string);
    tp.venueId = server?.venueId && sameVenue(tp.venueName, server.venueName) ? server.venueId : null;
    tp.hostClubId = server?.hostClubId ?? null;
  }
  const central = new Map(kept.centralVenues.map((r) => [r.roundNumber, r]));
  for (const rs of plan.roundSchedule) {
    // A round no longer central offline drops the link; one made central
    // offline has only its snapshot; a central venue retyped offline too.
    const server = central.get(rs.roundNumber as number);
    rs.centralVenueId =
      rs.isCentral === true && server?.centralVenueId && sameVenue(rs.centralVenueName, server.centralVenueName) ? server.centralVenueId : null;
  }
}

type KeptRows = Awaited<ReturnType<typeof readKeptRows>>;

/** The server's match reports with their board results (the push compares them). */
async function readServerReports(tx: Tx, tournamentId: string) {
  return tx.teamPairing.findMany({
    where: { round: { tournamentId } },
    select: {
      id: true,
      reportStatus: true,
      reportedById: true,
      reportedSide: true,
      reportedAt: true,
      reportLate: true,
      confirmedById: true,
      confirmedAt: true,
      approvedById: true,
      approvedAt: true,
      // League WTO port, phase 5: a withdrawal's forfeit rest (a lineup
      // division's match may carry it as its score alone, without boards).
      homeScore: true,
      awayScore: true,
      withdrawalForfeit: true,
      boardPairings: { select: { id: true, result: true, officialResult: true } },
    },
  });
}

export type ServerReport = Awaited<ReturnType<typeof readServerReports>>[number];

const REPORT_COLUMNS = [
  "reportStatus",
  "reportedById",
  "reportedSide",
  "reportedAt",
  "reportLate",
  "confirmedById",
  "confirmedAt",
  "approvedById",
  "approvedAt",
] as const;

/**
 * Whether a pushed match carries the server's result: the same boards with
 * the same results and official scores, the same withdrawal flag (league WTO
 * port, phase 5) and — a match without boards, whose score is its only
 * result (a withdrawal's forfeit rest in a lineup division) — the same score.
 */
function sameMatchResult(tp: Rec, boards: readonly Rec[], srv: ServerReport): boolean {
  const officialOf = (b: Rec) => (b.officialResult === undefined ? null : b.officialResult);
  if (srv.boardPairings.length !== boards.length) return false;
  if ((srv.withdrawalForfeit === true) !== (tp.withdrawalForfeit === true)) return false;
  if (boards.length === 0 && (Number(srv.homeScore ?? 0) !== Number(tp.homeScore ?? 0) || Number(srv.awayScore ?? 0) !== Number(tp.awayScore ?? 0))) return false;
  return boards.every((b) => {
    const s = srv.boardPairings.find((x) => x.id === b.id);
    return s !== undefined && s.result === b.result && s.officialResult === officialOf(b);
  });
}

/**
 * The pushed matches whose result differs from the server's (`sameMatchResult`;
 * a match made offline included). The server judges their reports again after
 * the commit (`recheckPushedLineups`, `resultMatchIds`), as it does after a
 * result entered online (`recordReportFindings`). Pure on the plan rows.
 */
export function changedResultMatchIds(plan: Pick<BackupRowPlan, "teamPairing" | "boardPairing">, server: readonly ServerReport[]): string[] {
  const serverById = new Map(server.map((s) => [s.id, s]));
  const boardsOf = new Map<string, Rec[]>();
  for (const b of plan.boardPairing) {
    const key = b.teamPairingId as string;
    boardsOf.set(key, [...(boardsOf.get(key) ?? []), b]);
  }
  return plan.teamPairing
    .filter((tp) => {
      const srv = serverById.get(tp.id as string);
      return tp.awayTeamId !== null && (srv === undefined || !sameMatchResult(tp, boardsOf.get(tp.id as string) ?? [], srv));
    })
    .map((tp) => tp.id as string);
}

/** A match the push approved (Phase 5 review m15 / m16): the trail, the captains' disputes and the approval push follow. */
export interface PushedApproval {
  id: string;
  roundId: string;
  homeTeamId: string;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  /** The server's status before the push (OPEN for a match made offline). */
  before: string;
}

/**
 * The match report of a pushed match (team leagues, Phase 5; sync-columns.ts,
 * TeamPairing). The laptop's user ids never land online, and the report is
 * the server's: a match whose boards (results and official scores) the push
 * leaves as the server has them keeps the server's report columns as they
 * are — unless the director approved it offline (review m15: the binary's
 * report route works): then it is APPROVED by the pushing user. A match whose
 * boards the arbiter changed offline is the pushing director's entry:
 * APPROVED by the pushing user at the push — when every board is decided;
 * otherwise its report goes back to OPEN (nobody named). Who entered or
 * confirmed online stays named on an approved match (the trail). League WTO
 * port, phase 5: "the same result" includes the match's `withdrawalForfeit`
 * flag and, for a match without boards, its score (`sameMatchResult`); a
 * withdrawal's boardless forfeit (APPROVED with the flag on the binary)
 * arrives APPROVED by rule, nobody named, as online.
 *
 * Outside league mode (`lineupDivision` false) no match has a report (review
 * M6): every pushed match is OPEN, nobody named.
 *
 * Pure on the plan rows; returns the matches the push approved (the caller
 * settles their captains' disputes, writes their trail and, after the
 * commit, sends the approval push — review m16).
 */
export function applyPushedReports(
  plan: Pick<BackupRowPlan, "teamPairing" | "boardPairing">,
  server: readonly ServerReport[],
  input: { userId: string; now: Date; lineupDivision: boolean },
): PushedApproval[] {
  const approvals: PushedApproval[] = [];
  if (!input.lineupDivision) {
    for (const tp of plan.teamPairing) {
      tp.reportStatus = "OPEN";
      for (const c of REPORT_COLUMNS) if (c !== "reportStatus") tp[c] = c === "reportLate" ? false : null;
    }
    return approvals;
  }
  const serverById = new Map(server.map((s) => [s.id, s]));
  const boardsOf = new Map<string, Rec[]>();
  for (const b of plan.boardPairing) {
    const key = b.teamPairingId as string;
    boardsOf.set(key, [...(boardsOf.get(key) ?? []), b]);
  }
  const approve = (tp: Rec, srv: ServerReport | undefined) => {
    tp.reportStatus = "APPROVED";
    tp.reportedById = srv?.reportedById ?? null;
    tp.reportedSide = srv?.reportedSide ?? null;
    tp.reportedAt = srv?.reportedAt ?? null;
    tp.reportLate = srv?.reportLate ?? false;
    tp.confirmedById = srv?.confirmedById ?? null;
    tp.confirmedAt = srv?.confirmedAt ?? null;
    tp.approvedById = input.userId;
    tp.approvedAt = input.now;
    approvals.push({
      id: tp.id as string,
      roundId: tp.roundId as string,
      homeTeamId: tp.homeTeamId as string,
      awayTeamId: (tp.awayTeamId as string | null) ?? null,
      homeScore: Number(tp.homeScore ?? 0),
      awayScore: Number(tp.awayScore ?? 0),
      before: srv?.reportStatus ?? "OPEN",
    });
  };
  for (const tp of plan.teamPairing) {
    const srv = serverById.get(tp.id as string);
    const boards = boardsOf.get(tp.id as string) ?? [];
    const same = srv !== undefined && sameMatchResult(tp, boards, srv);
    const complete = tp.awayTeamId !== null && everyBoardHasResult(boards);
    if (same) {
      // Approved offline without a board change (review m15): the pushing
      // director's approval; anything else stays the server's report.
      if (complete && tp.reportStatus === "APPROVED" && srv.reportStatus !== "APPROVED") approve(tp, srv);
      else for (const c of REPORT_COLUMNS) tp[c] = srv[c];
      continue;
    }
    if (complete) approve(tp, srv);
    else if (tp.withdrawalForfeit === true && tp.awayTeamId !== null && tp.reportStatus === "APPROVED") {
      // League WTO port, phase 5 (SVW WTO § 8 (2) S. 6): a withdrawal written
      // offline scored a lineup division's match without boards (neither side
      // had a lineup in). Its report is APPROVED by rule, as online
      // (`applyWithdrawalForfeits`; and `restoredReportStatus`): nobody
      // approved it, no trail, no approval push.
      tp.reportStatus = "APPROVED";
      tp.reportedById = srv?.reportedById ?? null;
      tp.reportedSide = srv?.reportedSide ?? null;
      tp.reportedAt = srv?.reportedAt ?? null;
      tp.reportLate = srv?.reportLate ?? false;
      tp.confirmedById = srv?.confirmedById ?? null;
      tp.confirmedAt = srv?.confirmedAt ?? null;
      tp.approvedById = null;
      tp.approvedAt = input.now;
    } else {
      tp.reportStatus = "OPEN";
      for (const c of REPORT_COLUMNS) if (c !== "reportStatus") tp[c] = c === "reportLate" ? false : null;
    }
  }
  return approvals;
}

/**
 * The push's approvals, written after the kept rows (review m16): the
 * captains' open disputes of each approved match are settled (resolution
 * `pushApproved`, the pushing director), and each approval gets its trail
 * row (`meta.report` "approved", via "push"). Under the push transaction.
 */
async function writePushedApprovals(tx: Tx, tournamentId: string, plan: Pick<BackupRowPlan, "round">, approvals: readonly PushedApproval[], input: { userId: string; now: Date }): Promise<void> {
  if (approvals.length === 0) return;
  await settleCaptainDisputes(tx, approvals.map((a) => a.id), { userId: input.userId, now: input.now, resolution: "pushApproved" });
  const roundNumberOf = new Map(plan.round.map((r) => [r.id as string, Number(r.roundNumber)]));
  for (const a of approvals) {
    await logReport(tx, {
      tournamentId,
      actor: userActor(input.userId),
      matchId: a.id,
      roundNumber: roundNumberOf.get(a.roundId) ?? 0,
      step: "approved",
      action: "approve",
      before: a.before as ReportStatus,
      after: "APPROVED",
      via: "push",
    });
  }
}

const ids = (rows: readonly Rec[]): Set<string> => new Set(rows.map((r) => r.id as string));
const present = (set: Set<string>, id: string | null | undefined): boolean => id === null || id === undefined || set.has(id);

/** Write the kept rows back where what they hang on still exists (same ids). */
async function writeKeptRows(tx: Tx, tournamentId: string, kept: KeptRows, plan: BackupRowPlan): Promise<void> {
  const pairings = ids(plan.pairing);
  const boards = ids(plan.boardPairing);
  const rounds = ids(plan.round);
  const players = ids(plan.player);
  const teams = ids(plan.team);
  const games = ids(plan.onlineGame);
  // The ONLINE source's mirror first (from the pushed games); a venue feed's
  // game then gives up a pairing the mirror holds (mirrorGame takes it over too).
  const mirrored = new Set<string>();
  if (plan.onlineGame.length > 0) {
    await rebuildOnlineMirror(tx, tournamentId);
    for (const g of plan.onlineGame) {
      if (typeof g.pairingId === "string") mirrored.add(g.pairingId);
      if (typeof g.boardPairingId === "string") mirrored.add(g.boardPairingId);
    }
  }
  const write = <T>(delegate: { createMany(args: { data: T[] }): Promise<unknown> }, rows: T[]) =>
    rows.length ? createManyInChunks((a) => delegate.createMany(a), rows) : Promise.resolve();
  await write(tx.resultSubmission, kept.submissions.filter((r) => pairings.has(r.pairingId)));
  await write(
    tx.resultDispute,
    kept.disputes.filter((r) => present(players, r.raisedByPlayerId) && present(pairings, r.pairingId) && present(boards, r.boardPairingId)),
  );
  await write(
    tx.broadcastGame,
    kept.feedGames
      .filter((r) => rounds.has(r.roundId))
      .map((r) => ({
        ...r,
        pairingId: r.pairingId && pairings.has(r.pairingId) && !mirrored.has(r.pairingId) ? r.pairingId : null,
        boardPairingId: r.boardPairingId && boards.has(r.boardPairingId) && !mirrored.has(r.boardPairingId) ? r.boardPairingId : null,
      })),
  );
  await write(tx.onlineChatMessage, kept.chat.filter((r) => games.has(r.gameId)));
  await write(tx.magicLinkToken, kept.tokens.filter((r) => present(players, r.playerId)));
  await write(
    tx.highlight,
    kept.highlights.filter((r) => players.has(r.playerId)).map((r) => ({ ...r, payload: r.payload ?? PrismaNs.JsonNull })),
  );
  await write(tx.pushFollow, kept.follows.filter((r) => present(players, r.playerId) && present(teams, r.teamId)));
  await write(tx.armageddonBid, kept.bids.filter((r) => players.has(r.playerId) && pairings.has(r.pairingId)));
  await write(tx.playerReport, kept.playerReports.filter((r) => players.has(r.playerId)));
  await write(tx.teamOfficial, kept.teamOfficials.filter((r) => teams.has(r.teamId)));
  const matches = ids(plan.teamPairing);
  await write(tx.postponementRequest, kept.postponements.filter((r) => matches.has(r.teamPairingId)));
  for (const s of kept.sources) {
    if (s.roundId && rounds.has(s.roundId)) await tx.broadcastSource.update({ where: { id: s.id }, data: { roundId: s.roundId } });
  }
  for (const img of kept.images) {
    if (img.uploadedByPlayerId && players.has(img.uploadedByPlayerId)) {
      await tx.tournamentImage.update({ where: { id: img.id }, data: { uploadedByPlayerId: img.uploadedByPlayerId } });
    }
  }
}

/** The `_userId` of a registration envelope (the registrant's account online). */
function envelopeUser(envelope: unknown): string | undefined {
  if (envelope === null || typeof envelope !== "object" || Array.isArray(envelope)) return undefined;
  const u = (envelope as Rec)._userId;
  return typeof u === "string" ? u : undefined;
}

/** The registration envelope of the plan, with the server row's `_userId` back. */
function withServerUser(envelope: unknown, userId: string | undefined): unknown {
  if (!userId || envelope === null || typeof envelope !== "object" || Array.isArray(envelope)) return envelope;
  return { ...(envelope as Rec), _userId: userId };
}

async function applyPayload(
  tx: Tx,
  args: PushArgs,
  payload: SyncPayload,
  row: { status: TournamentStatus; completedAt: Date | null; isTestCopy: boolean; syncRevision: number; checkedOutAt: Date | null; lastPushAt: Date | null },
  state: SyncState,
  now: Date,
  hooks: PushHooks,
): Promise<PushOutcome> {
  const tournamentId = args.tournamentId;
  const data = payload as unknown as Rec;
  const pIds = payloadIds(data);

  // Registrations: rewritten from the payload, deleted where the laptop
  // dropped one it had, kept (and handed down) where made online meanwhile.
  const [onlineRegs, onlineTeamRegs, serverPlayers, serverTeams] = await Promise.all([
    tx.registration.findMany({ where: { tournamentId }, select: { id: true, playerId: true, playerData: true } }),
    tx.teamRegistration.findMany({ where: { tournamentId }, select: { id: true, teamId: true, teamData: true } }),
    tx.player.findMany({ where: { tournamentId }, select: { id: true, userId: true, claimCode: true } }),
    tx.team.findMany({ where: { tournamentId }, select: { id: true, leagueClubId: true, secondLeagueClubId: true, clubAdminsDelegated: true } }),
  ]);
  // Team leagues, Phase 4: who submitted a lineup is the server's for an
  // unchanged lineup (same id, same submission time); a lineup made or
  // changed offline is the pushing user's. Read only when the push carries
  // lineups (review finding m8: no query for any other push).
  const pushesLineups = pIds.matchLineup.length > 0;
  const serverLineups = new Map(
    (pushesLineups
      ? await tx.matchLineup.findMany({ where: { tournamentId }, select: { id: true, submittedById: true, submittedAt: true, findings: true } })
      : []
    ).map((l) => [l.id, l]),
  );
  // Team leagues, Phase 5: the server's match reports and board results, read
  // only when the push carries team matches.
  const serverReports = pIds.teamPairing.length > 0 ? await readServerReports(tx, tournamentId) : [];
  const regs = splitRegistrations(onlineRegs.map((r) => r.id), new Set(pIds.registration), new Set(state.registrationIds));
  const teamRegs = splitRegistrations(
    onlineTeamRegs.map((r) => r.id),
    new Set(pIds.teamRegistration),
    new Set(state.teamRegistrationIds),
  );
  const kept = await readKeptRows(tx, tournamentId);

  // A kept registration pointing at a player / team the push removes loses
  // the link (the restore's FK order deletes players after registrations).
  const pushedPlayers = new Set(pIds.player);
  const pushedTeams = new Set(pIds.team);
  const unlinkRegs = onlineRegs.filter((r) => regs.keepNew.includes(r.id) && r.playerId && !pushedPlayers.has(r.playerId)).map((r) => r.id);
  if (unlinkRegs.length) await tx.registration.updateMany({ where: { id: { in: unlinkRegs } }, data: { playerId: null } });
  const unlinkTeamRegs = onlineTeamRegs
    .filter((r) => teamRegs.keepNew.includes(r.id) && r.teamId && !pushedTeams.has(r.teamId))
    .map((r) => r.id);
  if (unlinkTeamRegs.length) await tx.teamRegistration.updateMany({ where: { id: { in: unlinkTeamRegs } }, data: { teamId: null } });

  await deleteTournamentChildren(tx, tournamentId, {
    registration: { id: { in: regs.remove } },
    teamRegistration: { id: { in: teamRegs.remove } },
    // Portal sign-ins of players cascade with their rows and are written
    // back below; tournament-level ones are not touched.
    magicLinkToken: false,
  });
  await hooks.afterDelete?.(tx);

  // Every row of the payload with its own id. Profile links, claim codes and
  // a registration's account are the server's (sync-columns.ts, Player).
  const plan = planBackupRows(tournamentId, data, { sameTournament: false, existingUserIds: new Set() }, (r) => r.id as string);
  const serverPlayer = new Map(serverPlayers.map((p) => [p.id, p]));
  for (const p of plan.player) {
    const srv = serverPlayer.get(p.id as string);
    p.userId = srv?.userId ?? null;
    p.claimCode = srv?.claimCode ?? null;
  }
  // A team's league club is the server's too (club tables stay online,
  // sync-columns.ts, Team): kept for the same team id, none for a team made offline.
  // So is its delegation to the club's admins (final review B3; a grant, never in the payload).
  const serverTeam = new Map(serverTeams.map((t) => [t.id, t]));
  for (const t of plan.team) {
    const srv = serverTeam.get(t.id as string);
    t.leagueClubId = srv?.leagueClubId ?? null;
    t.secondLeagueClubId = srv?.secondLeagueClubId ?? null;
    t.clubAdminsDelegated = srv?.clubAdminsDelegated ?? false;
  }
  keepServerMatchLinks(kept, plan);
  // Team leagues, Phase 5: the match report (sync-columns.ts, TeamPairing);
  // only a division in league mode has one (review M6).
  const pushedTournament = data.tournament as Rec | undefined;
  const lineupDivision = isLineupDivision({ type: String(pushedTournament?.type ?? ""), leagueLineups: pushedTournament?.leagueLineups === true });
  const reportNow = new Date();
  // League WTO port, phase 4: the matches whose result the push changed are
  // judged again after the commit (report-stage findings), like a result
  // entered online. Only with lineups (no lineup, nothing to judge).
  const resultMatches = new Set(lineupDivision && pushesLineups ? changedResultMatchIds(plan, serverReports) : []);
  const approvals = applyPushedReports(plan, serverReports, { userId: args.userId, now: reportNow, lineupDivision });
  if (lineupDivision && pushesLineups) for (const a of approvals) resultMatches.add(a.id);
  const changedLineupMatches = new Set<string>();
  for (const l of plan.matchLineup) {
    const srv = serverLineups.get(l.id as string);
    const same = srv && new Date(l.submittedAt as string).getTime() === srv.submittedAt.getTime();
    l.submittedById = same ? srv.submittedById : args.userId;
    // League WTO port, phase 4: findings are the server's for an unchanged
    // lineup (the server judged the season); a lineup changed offline keeps
    // the binary's (judged on its division) until `recheckPushedLineups`
    // judges it again after the commit.
    if (same) l.findings = srv.findings ?? PrismaNs.DbNull;
    if (!same) changedLineupMatches.add(l.teamPairingId as string);
  }
  const regUser = new Map(onlineRegs.map((r) => [r.id, envelopeUser(r.playerData)]));
  for (const r of plan.registration) if ("playerData" in r) r.playerData = withServerUser(r.playerData, regUser.get(r.id as string));
  const teamRegUser = new Map(onlineTeamRegs.map((r) => [r.id, envelopeUser(r.teamData)]));
  for (const r of plan.teamRegistration) if ("teamData" in r) r.teamData = withServerUser(r.teamData, teamRegUser.get(r.id as string));

  // The answer: what the laptop has not been sent yet.
  const fresh = await unsentRegistrations(tx, regs.keepNew, teamRegs.keepNew);
  const syncRevision = row.syncRevision + 1;
  const answer: PushAnswer = { syncRevision, ...fresh, checkedIn: args.release };

  const settings = buildTournamentData(payload.tournament, payload.rounds);
  const pushed = payload.sync.tournament;
  // A push is the arbiter's own run, not an import: a finish stamps the
  // completion clock (and fires the completion hook after commit), staying
  // finished keeps it, anything else clears it.
  const becameCompleted = settings.status === "COMPLETED" && row.status !== "COMPLETED";
  const completedAt =
    settings.status === "COMPLETED" && row.status === "COMPLETED" ? row.completedAt : completedAtFor(settings.status, { now }).completedAt;
  const nextState: SyncState = {
    lastPush: { pushId: args.pushId, userId: args.userId, answer: storePushAnswer(answer) },
    registrationIds: [...pIds.registration, ...regs.keepNew],
    teamRegistrationIds: [...pIds.teamRegistration, ...teamRegs.keepNew],
    release: null,
    ...(args.eventId && !args.release ? { eventId: args.eventId } : {}),
  };
  await tx.tournament.update({
    where: { id: tournamentId },
    data: {
      ...settings,
      status: settings.status,
      completedAt,
      // A test copy stays DRAFT, as after a restore.
      ...(row.isTestCopy ? { visibility: "DRAFT" as const } : {}),
      rrHostPlayerId: plan.tournament.rrHostPlayerId,
      ...("fideEventCode" in pushed ? { fideEventCode: pushed.fideEventCode ?? null } : {}),
      ...("registrationOpen" in pushed ? { registrationOpen: pushed.registrationOpen } : {}),
      ...("registrationDeadline" in pushed ? { registrationDeadline: dateOrNull(pushed.registrationDeadline) } : {}),
      ...("isInviteOnly" in pushed ? { isInviteOnly: pushed.isInviteOnly } : {}),
      ...("fideMode" in pushed ? { fideMode: pushed.fideMode } : {}),
      ...("fideModeRevokedAt" in pushed ? { fideModeRevokedAt: dateOrNull(pushed.fideModeRevokedAt) } : {}),
      syncRevision,
      lastPushAt: now,
      syncState: serializeSyncState(nextState),
      ...(args.release ? RELEASE : {}),
    },
  });
  await writeBackupRows(tx, plan);
  await writeKeptRows(tx, tournamentId, kept, plan);
  await writePushedApprovals(tx, tournamentId, plan, approvals, { userId: args.userId, now: reportNow });
  await reapplyErasures(tx, tournamentId, row.checkedOutAt);
  // Team leagues, Phase 4: the lineup rules are re-checked after the commit
  // (`afterPushCommitted`, review finding m8) — an error there can never
  // roll the push back.
  return {
    kind: "applied",
    answer,
    becameCompleted,
    checkedOutAt: row.checkedOutAt,
    ...(pushesLineups
      ? { lineupRecheck: { matchIds: [...changedLineupMatches], since: row.lastPushAt ?? row.checkedOutAt, resultMatchIds: [...resultMatches] } }
      : {}),
    ...(approvals.length > 0 ? { reportApprovals: approvals } : {}),
  };
}

/**
 * A profile erasure executed online while the tournament was checked out
 * (the daily cron does not wait for the laptop) is applied again to the
 * pushed rows: the laptop still had the person's name and ids, its push must
 * not bring them back. Same rows as the cron (`findPlayersForProfileKey`'s
 * match: the derived profile key, the consent filter), same anonymization
 * (`anonymizedPlayerFields`), their highlights and registrations dropped.
 * Erasures executed before the checkout are in the payload already.
 */
async function reapplyErasures(tx: Tx, tournamentId: string, checkedOutAt: Date | null): Promise<number> {
  if (!checkedOutAt) return 0;
  const erased = await tx.profileErasureRequest.findMany({
    where: { executedAt: { gte: checkedOutAt } },
    select: { profile: { select: { profileKey: true } } },
  });
  if (erased.length === 0) return 0;
  const keys = new Set(erased.map((e) => e.profile.profileKey));
  const t = await tx.tournament.findUniqueOrThrow({ where: { id: tournamentId }, select: { profileVisibilityDefault: true } });
  const players = await tx.player.findMany({
    where: { tournamentId },
    select: { id: true, fideId: true, pkz: true, dwzIndex: true, nationalId: true, email: true, profileConsent: true },
  });
  const hits = players.flatMap((p) => {
    const key = derivePlayerProfileKey(p);
    const visible = p.profileConsent === "OPT_IN" || (p.profileConsent === "NONE" && t.profileVisibilityDefault);
    return key && keys.has(key) && visible ? [{ id: p.id, key }] : [];
  });
  for (const hit of hits) {
    const { registeredBy: _r, ...anon } = anonymizedPlayerFields(hit.key);
    void _r;
    await tx.player.update({ where: { id: hit.id }, data: { ...anon, registeredBy: PrismaNs.JsonNull } });
  }
  if (hits.length) {
    const hitIds = hits.map((h) => h.id);
    await tx.highlight.deleteMany({ where: { playerId: { in: hitIds } } });
    await tx.registration.deleteMany({ where: { playerId: { in: hitIds } } });
    // Team leagues (final review M3): the pushed lineups named the person;
    // their seats get the anonymous name (the squad entries are the
    // server's, anonymised by the erasure itself).
    const lineups = await tx.matchLineup.findMany({ where: { tournamentId }, select: { id: true, teamPairing: { select: { roundId: true } } } });
    for (const hit of lineups.length > 0 ? hits : []) {
      await eraseLeagueTraces(
        tx,
        { squadEntryIds: [], lineups: lineups.map((l) => ({ id: l.id, roundId: l.teamPairing.roundId, tournamentId })), divisionIds: [] },
        { anonymousName: anonymizedPlayerFields(hit.key).name, playerIds: [hit.id] },
      );
    }
  }
  return hits.length;
}

/**
 * After a push committed: the live snapshots' revision moves on (public
 * pages and kiosks poll it), a tournament finished offline fires what a
 * finish fires online (`fireTournamentCompleted`: badges; the completion mail
 * follows from the daily cron's `completedAt` window, gated as usual), and
 * the safety backups are bounded (`syncBackupsToPrune`).
 */
export async function afterPushCommitted(
  client: PrismaClient,
  tournamentId: string,
  outcome: Extract<PushOutcome, { kind: "applied" }>,
): Promise<void> {
  await bumpBroadcastRevision(tournamentId);
  if (outcome.becameCompleted) fireTournamentCompleted(tournamentId);
  // Team leagues (Phase 5 review m16): a match the push approved is announced
  // to the teams' followers like an approval online (a re-approval is not).
  for (const a of outcome.reportApprovals ?? []) {
    if (a.before !== "APPROVED") fireMatchResult(a.roundId, { homeTeamId: a.homeTeamId, awayTeamId: a.awayTeamId, score: `${a.homeScore} : ${a.awayScore}` }, "approved");
  }
  await pruneSyncSafetyBackups(client, tournamentId, outcome.checkedOutAt);
  // Team leagues, Phase 4 (review finding m8): the lineups the binary checked
  // against its snapshot, re-checked against the live squads and the season
  // — explained notices in the answer, never a refusal. After the commit: a
  // failure here costs the notices, never the push.
  if (outcome.lineupRecheck) {
    try {
      await fillMaterialisedPlayers(client, tournamentId);
      const notices = await recheckPushedLineups(client, tournamentId, outcome.lineupRecheck);
      if (notices.length > 0) outcome.answer.lineupNotices = notices;
    } catch (err) {
      console.error(`[offline-sync] lineup re-check of ${tournamentId} failed`, err);
    }
  }
}

/** Delete the BEFORE_SYNC_PUSH backups beyond the bound (first of the checkout + latest N). */
export async function pruneSyncSafetyBackups(
  client: PrismaClient,
  tournamentId: string,
  checkedOutAt: Date | null,
): Promise<number> {
  const backups = await client.tournamentBackup.findMany({
    where: { tournamentId, trigger: SYNC_SAFETY_BACKUP_TRIGGER },
    select: { id: true, createdAt: true },
  });
  const prune = syncBackupsToPrune(backups, checkedOutAt);
  if (prune.length === 0) return 0;
  const { count } = await client.tournamentBackup.deleteMany({ where: { id: { in: prune }, tournamentId } });
  return count;
}
