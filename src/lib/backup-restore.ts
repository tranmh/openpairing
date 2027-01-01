import { readPlayersToRelink, relinkPlayers } from "@/lib/score-sheets/relink";
import type {
  Prisma,
  PrismaClient,
  TeamOfficialRole,
  TournamentType, TournamentStatus,
} from "@/generated/prisma/client";
import {
  buildTournamentData,
  healStagesAfterRestore,
  TOURNAMENT_CHILD_MODELS,
} from "@/lib/backup";
import { existingLeagueClubIds, existingUserIds, existingVenueIds, heldClaimCodes, isBeforeFormat, planBackupRows, writeBackupRows, type BackupRowPlan } from "@/lib/backup-write";
import { TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";
import type { BackupPayload } from "@/lib/validations/backup";
import { lockTournamentWide, rerunOnRoundSetChange, RERUN } from "@/lib/rounds/tournament-wide";
import { completedAtFor } from "@/lib/completion-clock";
import { rebuildOnlineMirror } from "@/lib/online/mirror";
import { NO_RESTORE_NOTES, type RestoreNotes } from "@/lib/restore-notes";
import { isLeagueDivisionType, isTeamSystem } from "@/lib/tournament-types";
import { inLeagueSeason, SEASON_FACT_SELECT } from "@/lib/league/season-fact";
import { everyBoardHasResult } from "@/lib/league/match-decided";

export { hasRestoreNotes, NO_RESTORE_NOTES, type RestoreNotes } from "@/lib/restore-notes";

/**
 * Minimal per-model shape needed to wipe a tournament's child rows before a
 * restore. Deliberately narrower than `Prisma.TransactionClient` itself:
 * `TOURNAMENT_CHILD_MODELS[number]` is a union of literal model-name keys,
 * and each corresponding delegate's `deleteMany` is a distinct generic
 * method (a different `WhereInput` per model) — TS cannot resolve a call
 * through `tx[model].deleteMany(...)` for a union of such methods. Casting
 * `tx` ONCE to this minimal structural interface (documenting exactly the
 * shape actually used) keeps the call's argument checked, instead of
 * silencing the checker entirely with `any` on every iteration.
 */
interface DeleteManyDelegate {
  deleteMany(args: { where: { tournamentId: string } & Record<string, unknown> }): Promise<{ count: number }>;
}

export type TournamentChildModel = (typeof TOURNAMENT_CHILD_MODELS)[number];

/**
 * Per model, what of the tournament's rows is deleted: absent = all of them
 * (the restore), `false` = none, a where = only the rows it matches as well.
 * The offline push (src/lib/offline/push-apply.ts) keeps the registrations
 * made online and the portal sign-ins this way.
 */
export type TournamentChildScope = Partial<Record<TournamentChildModel, false | Record<string, unknown>>>;

/** Delete a tournament's child rows in dependency order (`TOURNAMENT_CHILD_MODELS`). */
export async function deleteTournamentChildren(
  tx: Prisma.TransactionClient,
  tournamentId: string,
  scope: TournamentChildScope = {},
): Promise<void> {
  const delegates = tx as unknown as Record<TournamentChildModel, DeleteManyDelegate>;
  // Order matters — see the ordering rationale on TOURNAMENT_CHILD_MODELS.
  for (const model of TOURNAMENT_CHILD_MODELS) {
    const only = scope[model];
    if (only === false) continue;
    await delegates[model].deleteMany({ where: only ? { ...only, tournamentId } : { tournamentId } });
  }
}

export interface RestoreTournamentOptions {
  /**
   * Runs inside the restore transaction right after its locks and the
   * round-set check (`lockTournamentWide`), before any child row is
   * deleted — once per restore: an attempt that re-runs for a round created
   * while it waited ends before this hook. Only `POST /api/tournaments/[id]/restore` (uploaded-file
   * restore) passes this today — it audit-logs a TOURNAMENT_RESTORED event
   * atomically with the mutation. `POST /api/tournaments/[id]/backups/
   * [backupId]` (restore-from-stored-backup) does NOT audit-log the restore
   * itself (it only snapshots a BEFORE_RESTORE auto-backup beforehand, at
   * the route level). That asymmetry pre-dates this refactor and is
   * preserved here rather than silently added to or removed from either
   * route.
   */
  beforeDelete?: (tx: Prisma.TransactionClient) => Promise<void>;
  /**
   * The backup is this tournament's own (`isOwnBackup`): its profile links
   * and claim codes come back. Otherwise (another tournament's backup the
   * arbiter accepted) they stay empty — the user-link rule of
   * `BackupWriteContext` (src/lib/backup-fields.ts). Default: false.
   */
  sameTournament?: boolean;
}

/**
 * Restore a validated backup payload onto an EXISTING tournament: wipe every
 * child row (`TOURNAMENT_CHILD_MODELS`), then recreate tournament fields and
 * every carried row (`planBackupRows` / `writeBackupRows`, batched: about
 * twenty statements whatever the size). Runs in a single transaction with
 * the tournament-sized timeout (`TOURNAMENT_WRITE_TX`); the implicit-stage
 * self-heal for pre-pipeline backups runs afterwards (its own transaction,
 * best-effort — see `healStagesAfterRestore`).
 *
 * Shared by both restore entry points:
 *  - `POST /api/tournaments/[id]/restore` — `data` comes from the uploaded
 *    JSON request body.
 *  - `POST /api/tournaments/[id]/backups/[backupId]` — `data` comes from a
 *    stored `TournamentBackup` row.
 * Each route parses + validates its own `data` source with `backupSchema`
 * before calling this; this function assumes `data` already passed that
 * validation.
 */
export async function restoreTournamentFromBackup(
  db: PrismaClient,
  tournamentId: string,
  data: BackupPayload,
  options: RestoreTournamentOptions = {},
): Promise<RestoreNotes> {
  const sameTournament = options.sameTournament ?? false;
  let notes: RestoreNotes = NO_RESTORE_NOTES;
  await rerunOnRoundSetChange((finalAttempt) =>
    db.$transaction(async (tx) => {
      // Tournament-wide operation in the global lock order (src/lib/rounds/
      // lock.ts, src/lib/rounds/tournament-wide.ts): every round ascending,
      // then every player and every Stage and Team row FOR UPDATE (all
      // deleted below; their order follows the generation that may be
      // running), the Tournament row, then the round set as a new statement.
      // A writer of a locked round that waited finds it gone (its own 404). A
      // round committed while this waited (a generation that held the players,
      // its stage or the Tournament row) is not among the locked ones: the
      // transaction ends before any write and runs again with it locked, so
      // the restore never leaves a round of the old state behind. A
      // generation that comes later refuses: its pairing or round insert fails
      // the foreign key of a deleted player or stage, or its Tournament step
      // sees its predecessor round or its participants gone.
      const lock = await lockTournamentWide(tx, tournamentId, {
        players: { mode: "delete", playerId: null },
        stagesAndTeams: true,
      });
      if (lock.roundsChanged && !finalAttempt) return RERUN;

      await options.beforeDelete?.(tx);

      // Team leagues, Phase 5: a team's officials (not carried by a backup,
      // backup-fields.ts) are re-linked after a restore onto the same
      // tournament (review m21: by the backed-up team id, then by name) and
      // the open invitations of its teams re-pointed; read before the delete
      // cascades them. Every official or invitation that finds no team is
      // reported (`RestoreNotes`). A restore onto another tournament: the
      // teams there are another tournament's, their officials go with them
      // (as before) and nothing is re-linked.
      const teamTournament = sameTournament && isTeamSystem(data.tournament.type);
      const officials = teamTournament ? await readTeamOfficials(tx, tournamentId) : [];
      const invites = teamTournament ? await readOpenTeamInvites(tx, tournamentId) : [];
      const delegations = teamTournament
        ? await tx.team.findMany({ where: { tournamentId, clubAdminsDelegated: true }, select: { id: true, name: true, leagueClubId: true } })
        : [];

      const playersBefore = sameTournament ? await readPlayersToRelink(tx, tournamentId) : [];

      // Delete all child records in dependency order (cascades handle nested children)
      await deleteTournamentChildren(tx, tournamentId);

      // Every row of the backup, ids made up front (references resolved in memory).
      const plan = planBackupRows(tournamentId, data as Record<string, unknown>, {
        sameTournament,
        existingUserIds: await existingUserIds(tx, data as Record<string, unknown>, sameTournament),
        // After the delete above: a code still held belongs to another tournament.
        heldClaimCodes: await heldClaimCodes(tx, data as Record<string, unknown>, sameTournament),
        // A team's club deleted since the backup: the link stays empty.
        existingLeagueClubIds: await existingLeagueClubIds(tx, data as Record<string, unknown>, sameTournament),
        // A match's / central round's venue deleted since the backup: the link stays empty.
        existingVenueIds: await existingVenueIds(tx, data as Record<string, unknown>, sameTournament),
        // League WTO port: the target's season fact decides the meaning of a bare TEAM_BERLIN of an older backup.
        // Read only for an older backup carrying a TEAM_BERLIN row (no extra query otherwise).
        leagueDivision: hasLegacyTeamBerlin(data as Record<string, unknown>) ? await isLeagueDivisionRow(tx, tournamentId) : undefined,
      });

      // Update tournament fields (preserve id, createdById, createdAt, publicSlug)
      const tournamentData = buildTournamentData(data.tournament, data.rounds);
      const restored = await tx.tournament.update({
        where: { id: tournamentId },
        // A restore is not a finish: whatever status the backup names, the
        // completion clock is cleared (final review, finding 3).
        data: { ...tournamentData, ...completedAtFor(tournamentData.status, { imported: true }), rrHostPlayerId: plan.tournament.rrHostPlayerId },
      });
      // A test copy (docs/plans/arbiter-flexibility.md, Phase 6) stays DRAFT
      // whatever visibility the backup names (an older backup without the
      // column restores PUBLISHED). The flag itself is the target row's: a
      // restore never sets or clears it.
      if (restored?.isTestCopy && tournamentData.visibility !== "DRAFT") {
        await tx.tournament.update({
          where: { id: tournamentId },
          data: { visibility: "DRAFT" },
        });
      }

      // Review M6: a report the restored boards do not bear out is reset
      // on the planned rows (no statement).
      const reports = settlePlannedReports(plan);
      // Stage pipeline before rounds, players before games: see BACKUP_WRITE_ORDER.
      await writeBackupRows(tx, plan);
      await relinkPlayers(tx, tournamentId, playersBefore);
      const restoredTeams = restoredTeamRefs(data, plan.team);
      notes = {
        officials: await relinkTeamOfficials(tx, officials, restoredTeams),
        invites: await repointTeamInvites(tx, invites, restoredTeams, new Date()),
        reports,
      };
      await relinkDelegations(tx, delegations, restoredTeams, plan.team);
      // The online games' mirror (public Games tab, PGN), rebuilt from the
      // games just written — in this transaction: its rows are all new
      // (their pairings are), so the lock order is kept (src/lib/rounds/lock.ts).
      if (plan.onlineGame.length > 0) await rebuildOnlineMirror(tx, tournamentId);
    }, TOURNAMENT_WRITE_TX),
  );

  // A pre-pipeline backup carries no `stages`, so the tournament now has none
  // and its rounds are stage-less. Reuse the implicit-stage self-heal (its own
  // transaction, no-op when a stage exists) so the "every Round has a Stage"
  // invariant holds again immediately after the restore.
  if (!data.stages?.length) {
    await healStagesAfterRestore({
      id: tournamentId,
      type: data.tournament.type as TournamentType,
      status: data.tournament.status as TournamentStatus,
      rounds: data.tournament.rounds,
    });
  }
  return notes;
}

/** A tournament's team officials with their team (`relinkTeamOfficials`). */
async function readTeamOfficials(tx: Prisma.TransactionClient, tournamentId: string) {
  return tx.teamOfficial.findMany({
    where: { team: { tournamentId } },
    select: { userId: true, role: true, createdById: true, createdAt: true, teamId: true, team: { select: { name: true } }, user: { select: { name: true, email: true } } },
  });
}

/** The open invitations of a tournament's teams (`repointTeamInvites`): `LeagueInvite.teamId` has no foreign key. */
async function readOpenTeamInvites(tx: Prisma.TransactionClient, tournamentId: string) {
  const teams = await tx.team.findMany({ where: { tournamentId }, select: { id: true, name: true } });
  if (teams.length === 0) return [];
  const name = new Map(teams.map((t) => [t.id, t.name]));
  const invites = await tx.leagueInvite.findMany({
    where: { teamId: { in: teams.map((t) => t.id) }, acceptedAt: null, revokedAt: null },
    select: { id: true, email: true, teamId: true },
  });
  return invites.map((i) => ({ id: i.id, email: i.email, teamId: i.teamId!, team: { name: name.get(i.teamId!) ?? "" } }));
}

/** A restored team as the re-linking matches it: its new id, its name, the id it had when backed up (absent in older backups). */
export interface RestoredTeamRef {
  id: string;
  name: string;
  sourceId?: string | null;
}

/**
 * The restored team a team of before the restore becomes (pure): the team
 * whose backed-up id (`sourceId`) is the old id; else the one restored team
 * of the same name; two of that name = ambiguous; none = missing.
 */
export function matchRestoredTeam(
  before: { teamId?: string | null; name: string },
  restored: readonly RestoredTeamRef[],
): { teamId: string } | { reason: "missing" | "ambiguous" } {
  if (before.teamId) {
    const byId = restored.filter((t) => t.sourceId === before.teamId);
    if (byId.length === 1) return { teamId: byId[0].id };
  }
  const byName = restored.filter((t) => t.name === before.name);
  if (byName.length === 1) return { teamId: byName[0].id };
  return { reason: byName.length > 1 ? "ambiguous" : "missing" };
}

/** The restored teams of a plan, with the backed-up id of each (`sourceId`, or `id` in a sync payload). */
export function restoredTeamRefs(data: { teams?: unknown }, planTeams: readonly Record<string, unknown>[]): RestoredTeamRef[] {
  const raws = Array.isArray(data.teams) ? (data.teams as Record<string, unknown>[]) : [];
  // `planBackupRows` writes one team row per backup team, in order.
  const aligned = raws.length === planTeams.length;
  return planTeams.map((t, i) => {
    const raw = aligned ? raws[i] : undefined;
    const sourceId = typeof raw?.sourceId === "string" ? raw.sourceId : typeof raw?.id === "string" ? raw.id : null;
    return { id: t.id as string, name: t.name as string, sourceId };
  });
}

/**
 * Team leagues, Phase 5 (review m21): the officials of the teams before a
 * same-tournament restore, given back to the restored team
 * (`matchRestoredTeam`: the backed-up team id first, then the unique name).
 * An official whose team cannot be matched loses the grant — returned, so the
 * restore says so.
 */
export async function relinkTeamOfficials(
  tx: Pick<Prisma.TransactionClient, "teamOfficial">,
  officials: readonly {
    userId: string;
    role: TeamOfficialRole;
    createdById: string | null;
    createdAt: Date;
    teamId?: string | null;
    team: { name: string };
    user?: { name: string | null; email: string } | null;
  }[],
  restoredTeams: readonly (Record<string, unknown> | RestoredTeamRef)[],
): Promise<RestoreNotes["officials"]> {
  const out: RestoreNotes["officials"] = { relinked: 0, lost: [] };
  if (officials.length === 0) return out;
  const refs: RestoredTeamRef[] = restoredTeams.map((t) => ({
    id: t.id as string,
    name: t.name as string,
    sourceId: typeof t.sourceId === "string" ? t.sourceId : null,
  }));
  const rows: { teamId: string; userId: string; role: TeamOfficialRole; createdById: string | null; createdAt: Date }[] = [];
  for (const o of officials) {
    const m = matchRestoredTeam({ teamId: o.teamId, name: o.team.name }, refs);
    if ("teamId" in m) rows.push({ teamId: m.teamId, userId: o.userId, role: o.role, createdById: o.createdById, createdAt: o.createdAt });
    else out.lost.push({ user: o.user?.name || o.user?.email || o.userId, role: o.role, team: o.team.name, reason: m.reason });
  }
  if (rows.length > 0) await tx.teamOfficial.createMany({ data: rows, skipDuplicates: true });
  out.relinked = rows.length;
  return out;
}

/**
 * Final review B3: a team's delegation to its club's admins
 * (`Team.clubAdminsDelegated`, a server-kept grant the backup does not carry)
 * goes back to the restored team (`matchRestoredTeam`) when it still plays
 * for the same club; otherwise it lapses with the link.
 */
export async function relinkDelegations(
  tx: Pick<Prisma.TransactionClient, "team">,
  delegated: readonly { id: string; name: string; leagueClubId: string | null }[],
  restoredTeams: readonly RestoredTeamRef[],
  planTeams: readonly Record<string, unknown>[],
): Promise<number> {
  if (delegated.length === 0) return 0;
  const clubOf = new Map(planTeams.map((t) => [t.id as string, (t.leagueClubId as string | null | undefined) ?? null]));
  const ids: string[] = [];
  for (const d of delegated) {
    const m = matchRestoredTeam({ teamId: d.id, name: d.name }, restoredTeams);
    if ("teamId" in m && d.leagueClubId !== null && clubOf.get(m.teamId) === d.leagueClubId) ids.push(m.teamId);
  }
  if (ids.length > 0) await tx.team.updateMany({ where: { id: { in: ids } }, data: { clubAdminsDelegated: true } });
  return ids.length;
}

/**
 * Review m21: the open invitations of a team point at its id (no foreign
 * key). After a restore the team has a new id: an invitation is pointed at
 * the restored team (`matchRestoredTeam`), else revoked — an invitation to a
 * team that is gone could never be revoked from the officials panel, which
 * lists the invitations of the teams that exist.
 */
export async function repointTeamInvites(
  tx: Pick<Prisma.TransactionClient, "leagueInvite">,
  invites: readonly { id: string; email: string; teamId: string; team: { name: string } }[],
  restoredTeams: readonly RestoredTeamRef[],
  now: Date,
): Promise<RestoreNotes["invites"]> {
  const out: RestoreNotes["invites"] = { repointed: 0, revoked: [] };
  for (const inv of invites) {
    const m = matchRestoredTeam({ teamId: inv.teamId, name: inv.team.name }, restoredTeams);
    if ("teamId" in m) {
      await tx.leagueInvite.update({ where: { id: inv.id }, data: { teamId: m.teamId } });
      out.repointed++;
    } else {
      await tx.leagueInvite.update({ where: { id: inv.id }, data: { revokedAt: now } });
      out.revoked.push({ email: inv.email, team: inv.team.name, reason: m.reason });
    }
  }
  return out;
}

/** The report status a restored match keeps (pure; `settleRestoredReports`). */
export function restoredReportStatus(match: {
  reportStatus: string;
  awayTeamId: string | null;
  boards: readonly { result: string }[];
  /** League WTO port, phase 5: scored by a withdrawal (a lineup division's match may have no boards then). */
  withdrawalForfeit?: boolean;
}): "keep" | "open" | "entered" {
  if (match.reportStatus === "OPEN") return "keep";
  // SVW WTO § 8 (2): a match a withdrawal scored lost by forfeit is decided by
  // rule, with or without boards (none can be seated without a lineup).
  if (match.withdrawalForfeit === true && match.awayTeamId !== null && match.reportStatus === "APPROVED") return "keep";
  // A bye has no report; a report needs the match's boards, every one decided
  // (a backup older than its boards' state, or written by hand).
  if (match.awayTeamId === null || !everyBoardHasResult(match.boards)) return "open";
  // The disputes are not in a backup: the entry stands and waits for the
  // other side's answer again.
  if (match.reportStatus === "DISPUTED") return "entered";
  return "keep";
}

/**
 * Review M6 (restore): every restored match report agrees with its restored
 * boards (`restoredReportStatus`): a report status other than OPEN on a match
 * without boards or with an open board goes back to OPEN (nobody named), a
 * DISPUTED one to ENTERED (its disputes are not carried by a backup, so
 * nothing could settle it). Decided on the planned rows, before they are
 * written (no statement of its own); returns the counts for the notes.
 */
export function settlePlannedReports(plan: Pick<BackupRowPlan, "teamPairing" | "boardPairing">): RestoreNotes["reports"] {
  const out = { reset: 0, disputesReopened: 0 };
  const reported = plan.teamPairing.filter((m) => typeof m.reportStatus === "string" && m.reportStatus !== "OPEN");
  if (reported.length === 0) return out;
  const boards = new Map<string, { result: string }[]>();
  for (const b of plan.boardPairing) {
    const list = boards.get(b.teamPairingId as string) ?? [];
    list.push({ result: b.result as string });
    boards.set(b.teamPairingId as string, list);
  }
  for (const m of reported) {
    const verdict = restoredReportStatus({
      reportStatus: m.reportStatus as string,
      awayTeamId: (m.awayTeamId as string | null | undefined) ?? null,
      boards: boards.get(m.id as string) ?? [],
      withdrawalForfeit: m.withdrawalForfeit === true,
    });
    if (verdict === "open") {
      Object.assign(m, {
        reportStatus: "OPEN",
        reportedById: null,
        reportedSide: null,
        reportedAt: null,
        reportLate: false,
        confirmedById: null,
        confirmedAt: null,
        approvedById: null,
        approvedAt: null,
      });
      out.reset++;
    } else if (verdict === "entered") {
      Object.assign(m, { reportStatus: "ENTERED", confirmedById: null, confirmedAt: null });
      out.disputesReopened++;
    }
  }
  return out;
}

/** A backup before format 1.2 with a TEAM_BERLIN row: its meaning depends on the target (`legacyTeamBerlinParameters`). */
function hasLegacyTeamBerlin(data: Record<string, unknown>): boolean {
  const configs = Array.isArray(data.tiebreakConfigs) ? (data.tiebreakConfigs as { tiebreakType?: unknown }[]) : [];
  return isBeforeFormat(data.version, 1, 2) && configs.some((c) => c?.tiebreakType === "TEAM_BERLIN");
}

/** The restore's target is a division of a league season (a team type in a season, no test copy). */
async function isLeagueDivisionRow(tx: Prisma.TransactionClient, tournamentId: string): Promise<boolean> {
  const t = await tx.tournament.findUnique({ where: { id: tournamentId }, select: { type: true, isTestCopy: true, ...SEASON_FACT_SELECT } });
  return t !== null && !t.isTestCopy && isLeagueDivisionType(t.type) && inLeagueSeason(t);
}
