/**
 * Round deletion rules of `DELETE /api/tournaments/[id]/rounds/[roundNumber]`
 * (docs/plans/maintainability-refactoring.md, Issue 4, step D4).
 *
 * - `roundDeletionPolicy` — which deletion a tournament type performs.
 * - `checkRoundDeletable` — the guard chain, in the route's historical order.
 *   The route runs it twice: on the pre-transaction read (the early answer,
 *   before the backup) and on the status `lockRoundForDeletion` returns.
 * - `countRecordedResults` — the FIDE-mode lock's "recorded results" count
 *   (pre-check and the re-check under the lock).
 * - `lockRoundForDeletion` — the round lock and the Tournament-row lock that
 *   open the transaction.
 * - `deleteRoundTx` — the deletion itself, on the locked rounds.
 * - `planRoundDeletion` — the pure plan before anything is written: policy,
 *   guard type, DELETE_SCHEDULE_WITH_RESULTS block (`deleteScheduleBlock`).
 * - `runRoundDeletionTx` — the transaction up to the audit entries: locks,
 *   guards again, the FIDE-mode re-check, the package re-check, the deletion.
 *
 * The FIDE-mode pre-check (the 409 lock and the break-glass body read), the
 * acknowledgement of the schedule block, the `revokeFideMode` call inside
 * the transaction, the backup, the audit entries (inside the transaction,
 * after a successful deletion) and the status sync stay in the route.
 */
import type { FideModeStatus, GameResult, Prisma, RoundStatus, TournamentType } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { assertFideModeAllows } from "@/lib/fide-mode";
import { isBracketSystem, isSystem, isTournamentType } from "@/lib/tournament-types";
import { lockRoundForDelete, lockTournamentRounds, lockTournamentRow } from "./lock";
import { resetPipelineBeforeRoundOne } from "@/lib/stages/revert-transition";
import { RUNNING_ONLINE_GAME_STATUSES } from "@/lib/tournament-settings/round-facts";

/** `single`: this round only. `package`: every round of the tournament (the schedule is one unit). */
export type RoundDeletionScope = "single" | "package";

export interface RoundDeletionPolicy {
  /** What the deletion transaction removes. */
  scope: RoundDeletionScope;
  /** Only the latest non-PENDING round may be deleted. */
  latestOnly: boolean;
  /**
   * This branch's transaction carries the FIDE-mode break-glass revoke. Only
   * the SWISS / KNOCKOUT / KNOCKOUT_TEAM branch does (FIDE mode can only be
   * ACTIVE for SWISS); the other branches never revoke.
   */
  revokesFideMode: boolean;
}

/** The tournament's type; `null`/`undefined` when the tournament row is missing. */
type TypeInput = TournamentType | null | undefined;

/**
 * What the route knows about the addressed round and the tournament's rounds
 * beyond type and rrMode (`describeRoundsForDeletion`).
 */
export interface RoundDeletionContext {
  /**
   * The addressed round was made by hand: it has no pairings yet, or every
   * pairing (team match) in it was placed by hand — the extra round after a
   * round-robin / WAM schedule (docs/plans/arbiter-flexibility.md, Phase 2).
   */
  handMade?: boolean;
  /**
   * The tournament holds rounds of more than one stage, or rounds paired by
   * another system than the current one (a converted tournament, Phase 3).
   */
  mixed?: boolean;
}

/**
 * The deletion each tournament type performs:
 *
 * | type                          | rrMode   | scope   | latestOnly | revokes FIDE |
 * |-------------------------------|----------|---------|------------|--------------|
 * | ROUND_ROBIN, RR_TEAM          | manual   | single  | no         | no           |
 * | ROUND_ROBIN, RR_TEAM          | other    | package | no         | no           |
 * | WAM                           | any      | package | no         | no           |
 * | SWISS_TEAM                    | any      | single  | yes        | no           |
 * | SWISS, KNOCKOUT, KNOCKOUT_TEAM| any      | single  | yes        | yes          |
 *
 * A missing tournament (type `null`/`undefined`) takes the last row. WAM
 * ignores `rrMode` (even "manual" deletes the whole schedule), and a manual
 * round robin may delete a round in the middle of the schedule.
 *
 * `context` narrows the three round-robin / WAM rows to `single`, latest
 * first, so a deletion never takes played rounds that are not part of the
 * schedule with it:
 *
 * - `mixed` (rounds of several stages, or of another pairing system): every
 *   round, whatever the rrMode.
 * - `handMade`: the addressed round, where the type would delete the package
 *   (the extra round after the schedule).
 */
export function roundDeletionPolicy(
  type: TypeInput,
  rrMode: string | null | undefined,
  context: RoundDeletionContext = {},
): RoundDeletionPolicy {
  // Everything except ROUND_ROBIN, RR_TEAM and WAM deletes only the latest
  // non-PENDING round.
  const latestOnly = !isSystem(type, "ROUND_ROBIN", "RR_TEAM", "WAM");
  if (isSystem(type, "ROUND_ROBIN", "RR_TEAM", "WAM")) {
    const singleLatest: RoundDeletionPolicy = { scope: "single", latestOnly: true, revokesFideMode: false };
    if (context.mixed) return singleLatest;
    const manual = isSystem(type, "ROUND_ROBIN", "RR_TEAM") && (rrMode ?? "standard") === "manual";
    if (context.handMade && !manual) return singleLatest;
  }
  if (isSystem(type, "ROUND_ROBIN", "RR_TEAM")) {
    const manual = (rrMode ?? "standard") === "manual";
    return { scope: manual ? "single" : "package", latestOnly, revokesFideMode: false };
  }
  if (isSystem(type, "WAM")) {
    return { scope: "package", latestOnly, revokesFideMode: false };
  }
  if (isSystem(type, "SWISS_TEAM")) {
    return { scope: "single", latestOnly, revokesFideMode: false };
  }
  return { scope: "single", latestOnly, revokesFideMode: true };
}

/** A round as `describeRoundsForDeletion` reads it. */
export interface RoundForDeletion {
  id: string;
  status: RoundStatus;
  stageId: string | null;
  /** The system that paired the round; null for rounds paired before it was recorded. */
  pairingSystem?: string | null;
  pairings: { isManual: boolean }[];
  teamPairings: { isManual: boolean }[];
}

export interface RoundDeletionFacts extends RoundDeletionContext {
  handMade: boolean;
  mixed: boolean;
  /** Non-PENDING rounds of the tournament (what a package deletion removes besides placeholders). */
  rounds: number;
  /** Rounds that carry results: IN_PROGRESS or COMPLETED. */
  roundsWithResults: number;
}

/**
 * The facts `roundDeletionPolicy` and the schedule block need, from the
 * tournament's rounds:
 *
 * - `handMade`: the addressed round has no pairings, or every individual
 *   pairing / team match in it was placed by hand. A schedule round with a
 *   single pairing edited by hand stays a schedule round.
 * - `mixed`: rounds in more than one stage, or a round stamped with a
 *   pairing system other than `currentSystem` (a converted tournament).
 *   Rounds paired before the system was recorded (null) never count.
 */
export function describeRoundsForDeletion(
  rounds: readonly RoundForDeletion[],
  roundId: string,
  currentSystem: string | null | undefined,
): RoundDeletionFacts {
  const played = rounds.filter((r) => r.status !== "PENDING");
  const target = rounds.find((r) => r.id === roundId);
  const rows = target ? [...target.pairings, ...target.teamPairings] : null;
  const handMade = rows !== null && (rows.length === 0 || rows.every((p) => p.isManual));
  const stages = new Set(rounds.map((r) => r.stageId ?? ""));
  const otherSystem = rounds.some(
    (r) => r.pairingSystem != null && currentSystem != null && r.pairingSystem !== currentSystem,
  );
  return {
    handMade,
    mixed: stages.size > 1 || otherSystem,
    rounds: played.length,
    roundsWithResults: played.filter((r) => r.status === "IN_PROGRESS" || r.status === "COMPLETED").length,
  };
}

/**
 * Every code `checkRoundDeletable` can return: a `tournamentApi` i18n key.
 * src/i18n/__tests__/lib-message-keys.test.ts checks each exists.
 */
export const ROUND_DELETION_ERROR_CODES = [
  "cannotDeleteCompletedRound",
  "canOnlyDeleteLatestRound",
] as const;

/** A refused deletion. */
export type RoundDeletionError = { code: (typeof ROUND_DELETION_ERROR_CODES)[number] };

/**
 * The deletion guards, in their historical order (the first failing guard
 * wins):
 *
 * 1. A COMPLETED round of any type except ROUND_ROBIN, SWISS_TEAM, RR_TEAM and
 *    WAM -> `cannotDeleteCompletedRound`, answered before the latest-round
 *    lookup runs.
 * 2. A latest-only policy (`latestOnly`, from `roundDeletionPolicy`):
 *    `loadLatestRound()` (the latest non-PENDING round) is called, and a
 *    different round number -> `canOnlyDeleteLatestRound`.
 * 3. SWISS_TEAM + COMPLETED -> `cannotDeleteCompletedRound` (so a COMPLETED,
 *    non-latest SWISS_TEAM round answers `canOnlyDeleteLatestRound`).
 *
 * `loadLatestRound` is called at most once, and only for a latest-only
 * policy that passes guard 1.
 */
export async function checkRoundDeletable(
  input: {
    type: TypeInput;
    status: RoundStatus;
    roundNumber: number;
    latestOnly: RoundDeletionPolicy["latestOnly"];
  },
  loadLatestRound: () => PromiseLike<{ roundNumber: number } | null>,
): Promise<RoundDeletionError | null> {
  const { type, status, roundNumber, latestOnly } = input;
  if (status === "COMPLETED" && !isSystem(type, "ROUND_ROBIN", "SWISS_TEAM", "RR_TEAM", "WAM")) {
    return { code: "cannotDeleteCompletedRound" };
  }

  if (latestOnly) {
    const latestRound = await loadLatestRound();
    if (latestRound && latestRound.roundNumber !== roundNumber) {
      return { code: "canOnlyDeleteLatestRound" };
    }
  }
  if (isSystem(type, "SWISS_TEAM") && status === "COMPLETED") {
    return { code: "cannotDeleteCompletedRound" };
  }
  return null;
}

/**
 * Bye-type results (BYE / HALF_POINT_BYE / ZERO_POINT_BYE) are stamped at
 * pairing generation, not recorded by an arbiter; with NOT_PLAYED they are
 * not "recorded results" for the FIDE-mode deletion lock.
 */
const NOT_RECORDED_RESULTS: GameResult[] = ["NOT_PLAYED", "BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"];

/**
 * How many games of the round carry an arbiter-recorded result (the FIDE-mode
 * deletion lock applies when > 0). Used on `db` for the pre-check and on the
 * transaction client for the re-check under the round lock.
 */
export async function countRecordedResults(
  client: { pairing: Pick<Prisma.TransactionClient["pairing"], "count"> },
  roundId: string,
): Promise<number> {
  return client.pairing.count({
    where: { roundId, result: { notIn: NOT_RECORDED_RESULTS } },
  });
}

/**
 * The first statements of the deletion transaction: the round lock, then the
 * Tournament row (global lock order, ./lock.ts). Returns the addressed
 * round's status as locked, or `null` when it no longer exists (a concurrent
 * deletion won the race; the route answers its 404 and writes nothing — no
 * Tournament lock is taken then).
 *
 * - `single`: the round row itself, `FOR UPDATE` (`lockRoundForDelete`).
 * - `package`: every round of the tournament, ascending
 *   (`lockTournamentRounds`); `null` if the addressed round is not among
 *   them, otherwise its status, read after the locks were granted.
 *
 * Then `lockTournamentRow`. A generation of the next round creates a
 * brand-new round this deletion cannot lock; it holds the Tournament row
 * from its Tournament step (`markStageActive`) until commit. So once this
 * returns, such a generation has committed (the latest-round re-read of
 * `checkRoundDeletable` sees its round → 400 `canOnlyDeleteLatestRound`) or
 * waits for this deletion and then refuses (its predecessor-round re-read →
 * 409 `roundsChangedDuringGeneration`). The deletion of the round row and
 * the rows under it still comes after the Tournament row: they are held
 * since the round lock, nobody else can hold them.
 *
 * Once this returns, the round's status, its games and (for a latest-only
 * type) the rounds after it cannot change until commit, so the route repeats
 * `checkRoundDeletable` and the FIDE-mode count on what it reads now (new
 * statements).
 */
export async function lockRoundForDeletion(
  tx: Prisma.TransactionClient,
  scope: RoundDeletionScope,
  target: { tournamentId: string; roundId: string },
): Promise<RoundStatus | null> {
  const { tournamentId, roundId } = target;
  if (scope === "single") {
    const status = await lockRoundForDelete(tx, roundId);
    if (status !== null) await lockTournamentRow(tx, tournamentId);
    return status;
  }
  const locked = await lockTournamentRounds(tx, tournamentId);
  if (!locked.includes(roundId)) return null;
  await lockTournamentRow(tx, tournamentId);
  const row = await tx.round.findUnique({ where: { id: roundId }, select: { status: true } });
  return row?.status ?? null;
}

/**
 * The deletion itself, after `lockRoundForDeletion` returned a status and the
 * guards passed on it (the round rows are already locked).
 *
 * - `single`: delete the round (the cascade follows), count the remaining
 *   paired rounds, and reset the tournament to SETUP when none remain. A
 *   PENDING placeholder (a round not paired yet that only holds the
 *   arbiter's exclusions / bye requests) is no paired round: it is kept, and
 *   the tournament goes back to SETUP as after deleting its only round.
 * - `package`: delete every round of the tournament and reset it to SETUP
 *   (a pipeline's stages: `runRoundDeletionTx`).
 *
 * The Tournament row is already locked (`lockRoundForDeletion`); the round
 * rows and the rows under them are held since the round lock.
 */
export async function deleteRoundTx(
  tx: Prisma.TransactionClient,
  scope: RoundDeletionScope,
  target: { tournamentId: string; roundId: string },
): Promise<void> {
  const { tournamentId, roundId } = target;
  if (scope === "single") {
    await tx.round.delete({ where: { id: roundId } });
    const remainingRounds = await tx.round.count({
      where: { tournamentId, status: { not: "PENDING" } },
    });
    if (remainingRounds === 0) {
      await tx.tournament.update({
        where: { id: tournamentId },
        data: { status: "SETUP", completedAt: null },
      });
    }
    return;
  }
  await tx.round.deleteMany({ where: { tournamentId } });
  await tx.tournament.update({
    where: { id: tournamentId },
    data: { status: "SETUP", completedAt: null },
  });
}

/**
 * The types whose deletion reads the tournament's rounds first
 * (`describeRoundsForDeletion`): round robin, team round robin and WAM — a
 * round made by hand after the schedule, and every round of a pipeline or a
 * converted tournament, goes on its own, latest first.
 */
export function deletionReadsRounds(type: TypeInput): boolean {
  return isSystem(type, "ROUND_ROBIN", "RR_TEAM", "WAM");
}

/**
 * The explained block of deleting a schedule that holds results (`played`
 * rounds with results). `laterStage`: the tournament has a stage after the
 * first one, which the deletion resets too — the consequence says so.
 */
export function deleteScheduleBlock(played: number, laterStage = false): BlockInstance {
  return {
    code: "DELETE_SCHEDULE_WITH_RESULTS" as const,
    error: { ns: "tournamentApi", key: "deleteScheduleWithResults", params: { played } },
    params: { played, laterStage: laterStage ? "yes" : "no" },
  };
}

/**
 * Online play: the games of the rounds a deletion removes (by cascade) that
 * run or are paused right now (`RUNNING_ONLINE_GAME_STATUSES`). `single`: the
 * addressed round; `package`: every round of the tournament. A finished or
 * aborted game goes with its round, as an entered result does.
 */
export async function countRunningOnlineGamesForDeletion(
  client: { onlineGame: Pick<Prisma.TransactionClient["onlineGame"], "count"> },
  scope: RoundDeletionScope,
  target: { tournamentId: string; roundId: string },
): Promise<number> {
  return client.onlineGame.count({
    where: {
      ...(scope === "single" ? { roundId: target.roundId } : { tournamentId: target.tournamentId }),
      status: { in: [...RUNNING_ONLINE_GAME_STATUSES] },
    },
  });
}

/**
 * The explained block of deleting rounds while `running` of their online
 * games run or are paused (class ii): the players are at the board. The way
 * out is the Online tab — finish, adjudicate or abort the games first.
 */
export function onlineGamesRunningBlock(running: number): BlockInstance {
  return {
    code: "ONLINE_GAMES_RUNNING" as const,
    error: { ns: "tournamentApi", key: "deleteRoundOnlineGamesRunning", params: { count: running } },
    params: { count: running },
  };
}

/** What the rounds DELETE decides before anything is written (`planRoundDeletion`). */
export interface RoundDeletionPlan {
  /** The deletion to perform (`roundDeletionPolicy`, narrowed by the round facts). */
  policy: RoundDeletionPolicy;
  /** Rounds of the tournament that carry results (0 when the rounds were not read). */
  roundsWithResults: number;
  /** The type the guards judge by: the round's own system in a mixed tournament. */
  guardType: TypeInput;
  /** Whether the tournament has a stage after the first one (the package deletion resets it). */
  laterStage: boolean;
  /** DELETE_SCHEDULE_WITH_RESULTS when a package deletion would take played rounds; null otherwise. */
  scheduleBlock: BlockInstance | null;
}

/**
 * The deletion plan, pure:
 *
 * - the policy: single round or the whole schedule, latest round only or any
 *   round, per tournament type and rrMode; for a round-robin / WAM type
 *   (`deletionReadsRounds`) narrowed by the round facts
 *   (`describeRoundsForDeletion`) — a package deletion would take played
 *   rounds that are not part of the schedule with it;
 * - the guard type: a round of a mixed tournament (an appended knockout
 *   stage, a converted tournament) is judged by the system that paired it —
 *   a completed bracket round stays undeletable in a round-robin-type
 *   pipeline;
 * - the schedule block: a package deletion of a schedule with results is
 *   never silent — an explained block the arbiter accepts.
 *
 * `rounds` are the tournament's rounds when `deletionReadsRounds(type)`, else
 * null; `laterStage`: the tournament has a stage after the first one.
 */
export function planRoundDeletion(
  tournament: { type: TournamentType; rrMode: string | null } | null,
  round: { id: string; pairingSystem?: string | null },
  rounds: readonly RoundForDeletion[] | null,
  { laterStage = false }: { laterStage?: boolean } = {},
): RoundDeletionPlan {
  const typePolicy = roundDeletionPolicy(tournament?.type, tournament?.rrMode);
  let deletionContext: RoundDeletionContext = {};
  let roundsWithResults = 0;
  if (rounds) {
    const facts = describeRoundsForDeletion(rounds, round.id, tournament?.type);
    deletionContext = facts;
    roundsWithResults = facts.roundsWithResults;
  }
  const policy =
    deletionContext.handMade || deletionContext.mixed
      ? roundDeletionPolicy(tournament?.type, tournament?.rrMode, deletionContext)
      : typePolicy;

  const roundSystem = round.pairingSystem;
  // A placement bracket is a bracket without a TournamentType of its own: it
  // is guarded like a knockout round (a completed bracket round stays).
  const roundGuardType: TypeInput = isTournamentType(roundSystem)
    ? roundSystem
    : isBracketSystem(roundSystem)
      ? "KNOCKOUT"
      : null;
  const guardType = deletionContext.mixed && roundGuardType ? roundGuardType : tournament?.type;
  const scheduleBlock =
    policy.scope === "package" && roundsWithResults > 0 ? deleteScheduleBlock(roundsWithResults, laterStage) : null;
  return { policy, roundsWithResults, guardType, laterStage, scheduleBlock };
}

/**
 * The deletion transaction up to the audit entries: the locks
 * (`lockRoundForDeletion`), the guards again on what the locks show, the
 * FIDE-mode re-check, the package re-check, the deletion (`deleteRoundTx`).
 *
 * - `ROUND_GONE`: a concurrent deletion of this round won the race; nothing
 *   written (the route commits nothing and answers 404).
 * - `NOT_DELETABLE`: a result that completed the round, or a newer round,
 *   committed while this request waited — the pre-check's own 400.
 * - `BLOCKED`: package scope, results entered since the pre-read and the
 *   schedule block not accepted (rolled back by the route's exit); or an
 *   online game of the deleted rounds runs or is paused (ONLINE_GAMES_RUNNING).
 *
 * FIDE mode: the pre-read saw no recorded result, so the break-glass was
 * never asked for (`fideModeRevoke` false). A result recorded while this
 * request waited throws the 409 FIDE_MODE_LOCKED the pre-check gives for
 * that state (`assertFideModeAllows`; rolls back) — the client then offers
 * the break-glass and retries; nothing is deleted or revoked here.
 */
export async function runRoundDeletionTx(
  tx: Prisma.TransactionClient,
  input: {
    tournamentId: string;
    roundId: string;
    roundNumber: number;
    plan: Pick<RoundDeletionPlan, "policy" | "guardType" | "scheduleBlock"> & { laterStage?: boolean };
    tournament: { fideMode: FideModeStatus } | null;
    fideModeRevoke: boolean;
  },
): Promise<
  | { ok: true; lockedStatus: RoundStatus }
  | { ok: false; code: "ROUND_GONE" }
  | { ok: false; code: "NOT_DELETABLE"; error: RoundDeletionError }
  | { ok: false; code: "BLOCKED"; block: BlockInstance }
> {
  const { tournamentId: id, roundId, roundNumber, tournament, fideModeRevoke } = input;
  const { policy, guardType, scheduleBlock } = input.plan;
  // The round lock first (global lock order, ./lock.ts): single scope the
  // round row itself, package scope every round ascending; then the
  // Tournament row, where a generation of the next round (a brand-new round,
  // not lockable here) holds it until commit.
  const lockedStatus = await lockRoundForDeletion(tx, policy.scope, { tournamentId: id, roundId });
  if (lockedStatus === null) return { ok: false, code: "ROUND_GONE" };

  // The guards again, on what the locks show. Judged by the same type as
  // the pre-check (the round's own system in a mixed tournament).
  const lockedError = await checkRoundDeletable(
    { type: guardType, status: lockedStatus, roundNumber, latestOnly: policy.latestOnly },
    () =>
      tx.round.findFirst({
        where: { tournamentId: id, status: { not: "PENDING" } },
        orderBy: { roundNumber: "desc" },
      }),
  );
  if (lockedError) return { ok: false, code: "NOT_DELETABLE", error: lockedError };

  if (
    tournament?.fideMode === "ACTIVE" &&
    !fideModeRevoke &&
    (await countRecordedResults(tx, roundId)) > 0
  ) {
    // A throw, not an outcome: the 409 is assertFideModeAllows' own body, mapped by route() as in the pre-check.
    assertFideModeAllows(tournament, "ROUND_DELETION", false);
  }

  // Online play: a game started while this request waited for the round
  // lock(s) answers the block too (no new game can start under them).
  const running = await countRunningOnlineGamesForDeletion(tx, policy.scope, { tournamentId: id, roundId });
  if (running > 0) return { ok: false, code: "BLOCKED", block: onlineGamesRunningBlock(running) };

  // Package: under the lock of every round, results entered since the
  // read above answer the schedule block too (rolled back), unless the
  // arbiter already accepted it.
  if (policy.scope === "package" && !scheduleBlock) {
    const withResults = await tx.round.findMany({
      where: { tournamentId: id, status: { in: ["IN_PROGRESS", "COMPLETED"] } },
      select: { id: true },
    });
    const played = withResults?.length ?? 0;
    if (played > 0) return { ok: false, code: "BLOCKED", block: deleteScheduleBlock(played, input.plan.laterStage) };
  }

  await deleteRoundTx(tx, policy.scope, { tournamentId: id, roundId });
  // A pipeline goes back before round 1 with its schedule (review finding 3
  // of the WAM knockout on stages): every round was of the first stage (a
  // package deletion never spans stages), so the stage after it — closed and
  // seeded, no round — goes back to PENDING without its slots, the first
  // stage to PENDING (`resetPipelineBeforeRoundOne`, what a stage reopen
  // does). Stage rows after the Tournament row. `laterStage` was read before
  // the transaction: a stage appended by a conversion committed while this
  // request waited for the round locks is left as it is.
  if (policy.scope === "package" && input.plan.laterStage) await resetPipelineBeforeRoundOne(tx, id);
  return { ok: true, lockedStatus };
}
