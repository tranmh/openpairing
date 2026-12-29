import { completedAtFor } from "./completion-clock";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { logAudit, systemActor } from "@/lib/audit";
import { isBracketSystem, isKnockoutSystem } from "@/lib/tournament-types";
import { fireTournamentCompleted } from "@/lib/tournament-completed-hooks";
import { lockTournamentRow } from "@/lib/rounds/lock";

export type TournamentStatus = "SETUP" | "IN_PROGRESS" | "COMPLETED";

type Executor = PrismaClient | Prisma.TransactionClient;

export interface StatusDecisionInput {
  currentStatus: TournamentStatus;
  /** Total scheduled rounds for the tournament (`Tournament.rounds`). */
  totalRounds: number;
  /** Count of rounds whose status is COMPLETED. */
  completedRounds: number;
  /**
   * Count of rounds paired and not complete (PAIRED / IN_PROGRESS). When
   * given, a COMPLETED tournament goes back to IN_PROGRESS only when one is
   * open: a result corrected in a finished round never reopens a tournament
   * the arbiter finished (by hand, before the planned last round, too).
   * Omitted — the schedule itself changed (a round deleted, the planned
   * round count changed, a conversion, an import) — the round count decides
   * as before.
   */
  openRounds?: number;
}

/**
 * Pure decision for what a (non-knockout) tournament's status should be after a
 * round-status change:
 *  - Every scheduled round complete → COMPLETED (the tournament is done).
 *  - Previously COMPLETED: with `openRounds` given, back to IN_PROGRESS only
 *    when a round is open again (reopened, a result cleared, a new round
 *    paired) — finished stays finished otherwise (decision D8: a 7-round
 *    Swiss the arbiter finished after 5 is not reopened by correcting a
 *    result of round 4); without it (a schedule change) back to IN_PROGRESS
 *    when fewer rounds than planned are complete.
 *  - Otherwise unchanged (SETUP stays SETUP until play begins).
 *
 * Knockout formats are intentionally NOT decided here — they detect a winner
 * (and may add tiebreak rounds), so they manage COMPLETED themselves.
 */
export function decideTournamentStatus({
  currentStatus,
  totalRounds,
  completedRounds,
  openRounds,
}: StatusDecisionInput): TournamentStatus {
  const allComplete = totalRounds > 0 && completedRounds >= totalRounds;
  if (allComplete) return "COMPLETED";
  if (currentStatus === "COMPLETED") {
    if (openRounds !== undefined && openRounds === 0) return "COMPLETED";
    return "IN_PROGRESS";
  }
  return currentStatus;
}

export interface MultiStageStatusInput {
  currentStatus: TournamentStatus;
  /** Statuses of every Stage of the tournament, any order. */
  stageStatuses: string[];
}

/**
 * Pure decision for a MULTI-stage tournament (>= 2 stages): stage statuses are
 * the source of truth, round counts are not consulted. `Tournament.rounds`
 * only describes the score-stage schedule (KO/placement stages derive their
 * round count from the bracket), so comparing tournament-wide completed rounds
 * against it would complete a Swiss→KO pipeline right after the qualifier —
 * before the bracket even starts.
 *
 * Reopening a single result inside a COMPLETED stage does not flip the
 * tournament back by itself; the stage must be reopened (stage transition
 * reopen), which is the operation that actually invalidates downstream state.
 */
export function decideMultiStageStatus({
  currentStatus,
  stageStatuses,
}: MultiStageStatusInput): TournamentStatus {
  const allComplete =
    stageStatuses.length > 0 && stageStatuses.every((s) => s === "COMPLETED");
  if (allComplete) return "COMPLETED";
  if (currentStatus === "COMPLETED") return "IN_PROGRESS";
  return currentStatus;
}

export interface SyncTournamentStatusOptions {
  /**
   * The tournament was just imported (backup import, TRF / SWT import and
   * re-sync, SWT update). An import is not a finish: reaching COMPLETED here
   * stamps no `completedAt` (the completion mail's clock) and fires no
   * completion hook (badges). Leaving COMPLETED still clears `completedAt`.
   * The file's rounds decide the status (as `scheduleChanged`).
   */
  imported?: boolean;
  /**
   * The schedule itself changed (a round deleted, the planned round count
   * changed, a type conversion): a COMPLETED single-stage tournament with
   * fewer complete rounds than planned goes back to IN_PROGRESS. Without it
   * (a result entered or corrected) a COMPLETED tournament stays COMPLETED
   * unless a round is open (`decideTournamentStatus`, `openRounds`).
   */
  scheduleChanged?: boolean;
}

// The completion clock (Tournament.completedAt) written with every status:
// ./completion-clock.ts, re-exported for the writers that import it here.
export { completedAtFor } from "./completion-clock";

/**
 * The reopen direction of a decided bracket (decision 2026-12-13,
 * open-issues-after-refactoring.md A11): the bracket that ends the tournament
 * (a single-stage KNOCKOUT / KNOCKOUT_TEAM, or the last stage of a pipeline
 * when it is a bracket) was decided — `completeDecidedBracketStage` completed
 * the stage and the tournament — and one of its rounds is open again (a
 * reopened round, a result cleared by a dispute). The stage goes back to
 * ACTIVE; the caller moves the tournament to IN_PROGRESS. Only the round
 * generation decides the bracket again (and completes both once more).
 * Returns whether such a bracket was found.
 */
async function reopenDecidedBracket(
  client: Executor,
  tournamentId: string,
  type: string,
): Promise<boolean> {
  const stages = await client.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: { id: true, status: true, pairingSystem: true },
  });
  const terminal = stages.at(-1);
  // A knockout type without its implicit stage row (older data) is its own bracket.
  const bracket = terminal ? isBracketSystem(terminal.pairingSystem) : isKnockoutSystem(type);
  if (!bracket) return false;
  const openRounds = await client.round.count({
    where: {
      tournamentId,
      status: { in: ["PAIRED", "IN_PROGRESS"] },
      ...(stages.length > 1 && terminal ? { stageId: terminal.id } : {}),
    },
  });
  if (openRounds === 0) return false;
  if (terminal?.status === "COMPLETED") {
    await client.stage.update({ where: { id: terminal.id }, data: { status: "ACTIVE" } });
  }
  return true;
}

/**
 * Runs `fn` in one transaction that takes the Tournament row first (lock
 * order, src/lib/rounds/lock.ts: the Tournament row before any Stage row) —
 * or in the caller's transaction when `client` is one (it holds what it
 * needs). The reopen of a decided bracket writes the stage, the tournament
 * status and the audit entry together (review F9): never one without the
 * other.
 */
async function inStatusTransaction<T>(
  client: Executor,
  tournamentId: string,
  fn: (tx: Executor) => Promise<T>,
): Promise<T> {
  const root = client as PrismaClient;
  if (typeof root.$transaction !== "function") return fn(client);
  return root.$transaction(async (tx) => {
    await lockTournamentRow(tx, tournamentId);
    return fn(tx);
  });
}

/**
 * Recompute and persist a tournament's status from its rounds. Idempotent and
 * safe to call after any round-status change (result entry, reopen, delete).
 * Knockout tournaments complete themselves (the round generation finds the
 * bracket decided, `completeDecidedBracketStage`); here they only go back to
 * IN_PROGRESS when a round of their decided bracket is open again
 * (`reopenDecidedBracket`). Returns the resulting status, or null when the
 * tournament is missing or a knockout left untouched.
 */
export async function syncTournamentStatus(
  tournamentId: string,
  client: Executor = db,
  options: SyncTournamentStatusOptions = {},
): Promise<TournamentStatus | null> {
  const written: WrittenStatus = { completed: false };
  const result = await recomputeStatus(tournamentId, client, options, written);
  // The completion hook fires after commit, on `db` only: never inside a
  // caller's transaction, nor inside the reopen's own (`inStatusTransaction`).
  if (written.completed && client === db && !options.imported) {
    fireTournamentCompleted(tournamentId);
  }
  return result;
}

/** Whether `writeStatus` moved the tournament to COMPLETED. */
interface WrittenStatus {
  completed: boolean;
}

async function recomputeStatus(
  tournamentId: string,
  client: Executor,
  options: SyncTournamentStatusOptions,
  written: WrittenStatus,
): Promise<TournamentStatus | null> {
  const tournament = await client.tournament.findUnique({
    where: { id: tournamentId },
    select: { type: true, rounds: true, status: true },
  });
  if (!tournament) return null;
  const bracketBranch = async (): Promise<TournamentStatus | null> => {
    if (tournament.status !== "COMPLETED") return null;
    return inStatusTransaction(client, tournamentId, async (tx) => {
      const locked = await tx.tournament.findUnique({ where: { id: tournamentId }, select: { status: true } });
      if (locked?.status !== "COMPLETED") return null;
      if (!(await reopenDecidedBracket(tx, tournamentId, tournament.type))) return null;
      return writeStatus(tx, tournamentId, locked.status, "IN_PROGRESS", {
        auto: true,
        knockout: true,
        bracketReopened: true,
      }, options, written);
    });
  };
  if (isKnockoutSystem(tournament.type)) return bracketBranch();

  const stages = await client.stage.findMany({
    where: { tournamentId },
    select: { status: true, pairingSystem: true },
  });
  const isMultiStage = stages.length > 1;
  // A single stage whose system in effect is a bracket under a type that is
  // no knockout type (a mismatched implicit stage, or a lone authored one):
  // the bracket ends the tournament as for a knockout type — completed by
  // the generation, reopened here (final review, finding 8).
  if (stages.length === 1 && isBracketSystem(stages[0].pairingSystem)) return bracketBranch();

  if (isMultiStage) {
    // A finished pipeline whose last stage is a bracket with an open round
    // again: that stage is reopened, so the pipeline is no longer finished
    // (stage and status in one transaction, as above). A round reopened in
    // an earlier stage leaves it as it is (the stage is reopened by its own
    // route, decideMultiStageStatus).
    const decide = async (tx: Executor, current: TournamentStatus, reopen: boolean) => {
      const now =
        reopen && (await reopenDecidedBracket(tx, tournamentId, tournament.type))
          ? await tx.stage.findMany({ where: { tournamentId }, select: { status: true } })
          : stages;
      const next = decideMultiStageStatus({ currentStatus: current, stageStatuses: now.map((s) => s.status) });
      if (next === current) return next;
      return writeStatus(tx, tournamentId, current, next, {
        auto: true,
        multiStage: true,
        stageStatuses: now.map((s) => s.status),
      }, options, written);
    };
    if (tournament.status !== "COMPLETED") {
      return decide(client, tournament.status as TournamentStatus, false);
    }
    return inStatusTransaction(client, tournamentId, async (tx) => {
      const locked = await tx.tournament.findUnique({ where: { id: tournamentId }, select: { status: true } });
      if (!locked) return null;
      return decide(tx, locked.status as TournamentStatus, locked.status === "COMPLETED");
    });
  }

  const completedRounds = await client.round.count({
    where: { tournamentId, status: "COMPLETED" },
  });
  // A finished tournament: only an open round reopens it, unless the
  // schedule itself changed (decideTournamentStatus).
  const openRounds =
    tournament.status === "COMPLETED" && !options.scheduleChanged && !options.imported
      ? await client.round.count({ where: { tournamentId, status: { in: ["PAIRED", "IN_PROGRESS"] } } })
      : undefined;
  const next = decideTournamentStatus({
    currentStatus: tournament.status as TournamentStatus,
    totalRounds: tournament.rounds,
    completedRounds,
    openRounds,
  });
  if (next === tournament.status) return next;
  return writeStatus(client, tournamentId, tournament.status, next, {
    auto: true,
    completedRounds,
    totalRounds: tournament.rounds,
  }, options, written);
}

/**
 * The status write (with its completion clock: stamped on reaching COMPLETED,
 * cleared on leaving it — a reopened bracket included) and its SYSTEM-actor
 * audit entry.
 */
async function writeStatus(
  client: Executor,
  tournamentId: string,
  before: string,
  next: TournamentStatus,
  meta: Record<string, unknown>,
  options: SyncTournamentStatusOptions,
  written: WrittenStatus,
): Promise<TournamentStatus> {
  await client.tournament.update({
    where: { id: tournamentId },
    // An import landing on COMPLETED is not a finish: no clock, and a stale
    // one (a restore of a finished tournament) is cleared.
    data: { status: next, ...completedAtFor(next, { imported: options.imported }) },
  });
  await logAudit(
    {
      tournamentId,
      actor: systemActor("auto-status"),
      type: "TOURNAMENT_STATUS_CHANGED",
      entity: { type: "tournament", id: tournamentId },
      before: { status: before },
      after: { status: next },
      meta,
    },
    client,
  );
  if (next === "COMPLETED") written.completed = true;
  return next;
}
