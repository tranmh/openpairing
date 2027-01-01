/**
 * The round-creating transaction (docs/plans/entropy-refactoring-round-2.md,
 * Issue 2): one helper for the 15 transactions the generators used to write
 * by hand. No generator opens a transaction of its own (ESLint guard,
 * transaction-guard.json).
 *
 * ## Step table (what each transaction passes; the write logs of
 * __tests__/persist-characterization/ pin it statement by statement)
 *
 * Steps inside the transaction, in the order they run:
 *
 *   P  PENDING placeholder: lock the one read before the transaction (gone →
 *      nothing written, 409 roundNotFound; no longer PENDING →
 *      RoundAlreadyCreatedError) or, without one, `deleteMany` a PENDING round
 *      of the number; "discard" = `deleteMany` the PENDING rounds of every
 *      planned number (a leftover placeholder, never the generator's own)
 *   S  round-1 rating snapshot (`snapshotTournamentRatings`, nextRoundNumber 1 only)
 *   G  generator-owned writes before the rounds (grouped round robin: the
 *      stage roster `replaceStageSlots` + `assignSlotsToGroups`)
 *   R  per planned round: the Round row (`createPlannedRound`, or the reused
 *      placeholder: its rows deleted, `round.update`) and its rows (`writePlannedRows`)
 *   O  accepted overrides (`writeAcceptedOverrides`)
 *   T  Tournament row update (start: SETUP → IN_PROGRESS [+ koTotalRounds];
 *      schedule: always `{ rounds sync, status: IN_PROGRESS }`)
 *   M  `markStageActive` (the Tournament row lock and its re-checks) [+ planned rounds]
 *   W  withdrawn re-check: players (`refuseWithdrawnInNewRound`) / teams
 *      (`refuseWithdrawnTeamsInNewRounds`) / none
 *   C  Chess960 stamp of every created round (`stampChess960Positions`)
 *
 * After the commit: L the response read, then Pub the round-published
 * notification ("all" = `fireRoundPublished` per round, "open" =
 * `fireRoundPublishedForList`, which skips a COMPLETED bye-only bracket
 * round), then Aud the ROUND_GENERATED entry (`auditRoundGenerated`; "+SO" =
 * with the forced-start `ctx.startingOrderOverride`).
 *
 * | #  | transaction                          | P             | S | G       | R          | O | T                         | M           | W       | C | after commit                                                     |
 * |----|--------------------------------------|---------------|---|---------|------------|---|---------------------------|-------------|---------|---|------------------------------------------------------------------|
 * | 1  | swiss.ts (persistSwissRound)          | lock/discard  | ✓ | –       | 1, reuse¹  | ✓ | start                     | ✓           | players | ✓ | L round+pairings; if found: Pub all, Aud {swiss} +SO             |
 * | 2  | swiss-team.ts                         | discard       | ✓ | –       | 1          | ✓ | start                     | ✓           | teams   | ✓ | L round+team matches; if found: Pub all, Aud {swiss-team} +SO    |
 * | 3  | round-robin.ts manual                 | discard       | ✓ | –       | 1          | ✓ | start                     | ✓           | –       | ✓ | Pub all, Aud {round-robin-manual} +SO                            |
 * | 4  | round-robin.ts schedule               | discard       | ✓ | grouped | n          | ✓ | schedule (rounds sync)    | totalRounds | –       | ✓ | Pub open, Aud {round-robin-groups} or no meta, +SO               |
 * | 5  | rr-team.ts manual                     | discard       | ✓ | –       | 1          | ✓ | start                     | ✓           | teams   | ✓ | Pub all, Aud {rr-team-manual} +SO                                |
 * | 6  | rr-team.ts schedule                   | discard       | ✓ | grouped | n          | ✓ | schedule (rounds sync)    | totalRounds | teams   | ✓ | Pub open, Aud {round-robin-team-groups} or no meta, +SO          |
 * | 7  | wam.ts                                | discard       | ✓ | –       | n          | ✓ | schedule (rounds = max)   | maxRounds   | –       | ✓ | Pub open, Aud no meta +SO                                        |
 * | 8  | knockout-individual.ts first          | discard       | ✓ | –       | 1          | ✓ | start + koTotalRounds     | ✓           | –       | ✓ | Pub open, Aud {knockout} / {knockout-double-elim} +SO            |
 * | 9  | knockout-individual.ts tiebreak       | discard       | ✓ | –       | 1          | ✓ | –                         | ✓           | –       | ✓ | Pub all, Aud {knockout-tiebreak, stage, gamesPerMatch}           |
 * | 10 | knockout-individual.ts advance        | discard       | ✓ | –       | n (WB+3rd) | ✓ | –                         | ✓           | –       | ✓ | Pub open, Aud {knockout}                                         |
 * | 11 | knockout-double-elim.ts               | discard       | ✓ | –       | n          | ✓ | –                         | ✓           | –       | ✓ | Pub open, Aud {knockout-double-elim[-reset/-tiebreak]}           |
 * | 12 | knockout-team.ts first / advance      | discard       | ✓ | –       | 1          | ✓ | start + koTotalRounds / – | ✓           | teams/– | ✓ | Pub open, Aud {knockout-team} +SO                                |
 * | 13 | manual.ts (round made by hand)        | lock/discard  | ✓ | –       | 1, reuse²  | ✓ | start [+ koTotalRounds]   | ✓           | players | ✓ | L round (team / individual); Pub all, Aud {plan's meta} +SO      |
 * | 14 | placement.ts                          | discard       | ✓ | –       | 1          | ✓ | start                     | ✓           | –       | ✓ | Pub all, Aud {placement-bracket, …}                              |
 * | 15 | playoff-round-robin.ts                | discard       | ✓ | –       | n          | ✓ | schedule (rounds sync)    | totalRounds | –       | ✓ | Pub open, Aud {stage-playoff-round-robin, …}                     |
 *
 * ¹ reuse deletes the placeholder's Pairing rows; ² also its TeamPairing rows.
 *
 * Every transaction runs its steps in the one order P S G R O T M W C; what
 * differs is which steps are present and their arguments — the options below.
 * None of the 15 needed its own order, so every generator goes through this
 * helper.
 *
 * ## How to add a generator / a transaction variant
 *
 * 1. Plan without writing (`plan<X>()` → a `GenerationPlan`), then persist
 *    with one `persistGeneratedRound(ctx, plannedRounds, options)` call —
 *    never a `db.$transaction` of your own (the lint guard refuses it).
 *    Pick the option per step column of the table above, as the closest
 *    sibling does:
 *    - P → `placeholder`: `{ kind: "discardLeftover" }`, unless the plan read
 *      a placeholder to reuse (Swiss and the round made by hand:
 *      `lockOrDiscard`);
 *    - G → `beforeRounds` (the generator's own writes, e.g. the stage slots);
 *    - T → `tournamentStep`; M's planned rounds → `stageRounds`;
 *    - W → `recheckWithdrawn` ("players" / "teams" where the plan read the
 *      active entrants);
 *    - L → `load` (+ `announceOnlyIfLoaded`); Pub → `publish` ("all", or
 *      "open" where a bracket round can be created COMPLETED); Aud → `audit`
 *      with a `mode` like its siblings' (`startingOrder: true` when the
 *      transaction can create round 1).
 * 2. Pass exactly the planned rounds the transaction creates (a plan
 *    variant that creates only `plan.rounds[0]` passes `[plan.rounds[0]]`).
 * 3. Build the response from `result.rounds` / `result.loaded`; with
 *    `lockOrDiscard`, `placeholderGoneAnswer(ctx)` answers
 *    `status: "placeholderGone"`.
 * 4. Add a variant to `__tests__/persist-characterization/variants.ts` (the
 *    family's snapshot records it; invariants.test.ts checks the step order,
 *    the publish and the audit on it) and add the row to the table above.
 * 5. A deviation from a twin is an option value marked
 *    `// Difference to verify (entropy round 2)` with its verdict; changing
 *    one is a separate, reviewed fix (a red and a green commit).
 *
 * Errors are not mapped here: what the transaction throws (a unique
 * violation of a concurrent generation, `RoundAlreadyCreatedError`, an
 * `ApiError` of a re-check, a participant FK) reaches `generateRounds`
 * (dispatch.ts), the preview commit (preview.ts) and the rounds POST
 * (`isParticipantForeignKeyViolation`) unchanged, as before.
 */
import { isSystem } from "@/lib/tournament-types";
import { encounterConfigOf } from "@/lib/encounter/config";
import { NextResponse } from "next/server";
import type { Prisma, Round } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { stampChess960Positions } from "@/lib/chess960";
import { snapshotTournamentRatings } from "@/lib/pairing/rating-snapshot";
import { lockRound } from "@/lib/rounds/lock";
import { markStageActive } from "@/lib/stages/stage-status";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";
import { generationTarget, type RoundGenerationContext } from "./context";
import { refuseWithdrawnInNewRound, refuseWithdrawnTeamsInNewRounds } from "./entrants-check";
import { auditRoundGenerated, fireRoundPublished, fireRoundPublishedForList } from "./notify";
import { writeAcceptedOverrides } from "./overrides";
import { createPlannedRound, writePlannedRows, type PlannedRound } from "./plan";
import { RoundAlreadyCreatedError } from "./round-already-created";

type Tx = Prisma.TransactionClient;

/** Step P: a PENDING placeholder of a planned round number. */
export type PlaceholderStep =
  /**
   * `deleteMany` every PENDING round carrying one of the planned round
   * numbers, as the transaction's first statement. Such a round is a
   * leftover placeholder, never the generator's own: no generator creates a
   * PENDING round (`createPlannedRound` writes PAIRED or COMPLETED). It comes
   * from a bye request for a round not paired yet (the public byes route
   * upserts it — in a pipeline whose Swiss stage closed early, the next
   * stage plans that number) or a restored backup; left in place, the
   * round insert met the unique round number (409 ROUND_ALREADY_CREATED on
   * every attempt). Its ExcludedRound rows go with it (cascade), as in the
   * type conversion's `discardPendingRounds`: exclusions are read only by
   * Swiss, which reuses its placeholder instead. A started round of the
   * number is not touched (the insert still answers ROUND_ALREADY_CREATED).
   */
  | { kind: "discardLeftover" }
  /**
   * The placeholder the plan read (`id`), locked first and reused for the
   * first planned round; `id: null` = `deleteMany` a PENDING round created
   * since the plan's read (normally a no-op).
   */
  | {
      kind: "lockOrDiscard";
      id: string | null;
      /**
       * The rows of the reused placeholder deleted before its update.
       * // Difference to verify (entropy round 2): Swiss deletes only its
       * Pairing rows; the round made by hand also its TeamPairing rows.
       * Harmless: a Swiss round has no team matches.
       */
      clear: "pairings" | "pairingsAndTeamPairings";
    };

/** Step T: the Tournament row update. */
export type TournamentStep =
  /**
   * No Tournament write (knockout tiebreak sub-round, knockout / team
   * knockout advance, double elimination): `markStageActive` is the
   * Tournament step.
   */
  | { kind: "none" }
  /**
   * A tournament in SETUP moves to IN_PROGRESS; `alsoSet` (the bracket length
   * of a first knockout round) is written with it, or alone when the
   * tournament is no longer in SETUP. No statement when neither applies.
   */
  | { kind: "start"; alsoSet?: { koTotalRounds: number } }
  /**
   * A whole schedule (round robin, team round robin, WAM, playoff): always
   * `{ ...set, status: "IN_PROGRESS" }`, whatever the status was.
   */
  | { kind: "schedule"; set: { rounds?: number } };

export interface PersistRoundOptions<L> {
  /** Step P. */
  placeholder: PlaceholderStep;
  /** Step G: the generator's own writes after the snapshot, before the first round. */
  beforeRounds?: (tx: Tx) => Promise<void>;
  /** Step T. */
  tournamentStep: TournamentStep;
  /** Step M: the planned rounds `markStageActive` adopts (a schedule's length); absent = the status only. */
  stageRounds?: number;
  /**
   * Step W, right after the Tournament row lock of step M.
   * // Difference to verify (entropy round 2): individual round robin (manual
   * and schedule), WAM, knockout (every variant), double elimination,
   * placement, playoff and a team knockout advance run no re-check; Swiss,
   * the round made by hand (players) and every other team transaction do.
   * Accepted: for round 1 `markStageActive` refuses a player withdrawn
   * meanwhile and seated by the round (`roundOneSeatsAny`); a later round
   * has only the millisecond window between the plan's read and the
   * transaction, and ends like a withdrawal right after the pairing.
   */
  recheckWithdrawn: "players" | "teams" | "none";
  /** Step L: the response read after the commit, before the notification and the audit. */
  load?: (rounds: Round[]) => Promise<L>;
  /**
   * Notification and audit only when `load` found the round.
   * // Difference to verify (entropy round 2): Swiss and Swiss team skip both
   * when the round vanished right after the commit; the round made by hand
   * publishes and audits regardless. Harmless: the round is missing only if
   * it was deleted right after the commit (the notification then finds no
   * round and sends nothing).
   */
  announceOnlyIfLoaded?: boolean;
  /**
   * Pub: "all" = `fireRoundPublished` per created round; "open" =
   * `fireRoundPublishedForList` (skips a COMPLETED bye-only bracket round);
   * "schedule" = the same for a schedule written in one go: every round is
   * mailed, only the first playable round is pushed (web push would
   * otherwise send one notification per round at the same moment).
   * Every generator publishes; a team round mails nobody
   * (`notifyRoundPublished` reads only Pairing rows). "none" is for a
   * transaction that creates no round to show.
   */
  publish: "none" | "all" | "open" | "schedule";
  /**
   * Aud: the ROUND_GENERATED entry, written by every generator.
   * `startingOrder` passes `ctx.startingOrderOverride` (merged into a round-1
   * entry and marked recorded, so the rounds POST writes no fallback row):
   * set by every transaction of a tournament type's own round 1.
   * // Difference to verify (entropy round 2): the knockout tiebreak
   * sub-round and advance, double elimination, placement and playoff write
   * theirs without `startingOrder` — harmless: the override exists only for
   * round 1. The knockout ones never create it; placement and playoff do
   * only when every round of the qualifying stage was deleted after its
   * transition, and then the rounds POST's fallback row
   * (`auditStartingOrderOverride`) records it.
   */
  audit: "none" | { meta: Record<string, unknown> | undefined; startingOrder: boolean };
}

/** The rounds the transaction created, and what `load` read after the commit. */
export interface CreatedRounds<L> {
  status: "created";
  rounds: Round[];
  loaded: L | undefined;
}

export type PersistRoundResult<L> =
  | CreatedRounds<L>
  /** The locked placeholder vanished while the transaction waited: nothing written. */
  | { status: "placeholderGone" };

/** Options whose step P never locks a placeholder (so the round always exists). */
export type DiscardLeftoverOptions<L> = PersistRoundOptions<L> & { placeholder: { kind: "discardLeftover" } };

/** 409 for a vanished placeholder: the arbiter generates again on the current tournament. */
export function placeholderGoneAnswer(ctx: Pick<RoundGenerationContext, "t">): NextResponse {
  return NextResponse.json({ error: ctx.t.tApi("roundNotFound") }, { status: 409 });
}

/**
 * Step P with a placeholder read before the transaction: its round row lock
 * (global lock order, src/lib/rounds/lock.ts — an existing round row before
 * the Player rows of the round-1 snapshot; a player move locks the rounds and
 * then updates the moved players). `false` when it was deleted while this
 * waited (a type conversion discarded it); a placeholder no longer PENDING was
 * turned into the round by a concurrent generation: `RoundAlreadyCreatedError`
 * (409 ROUND_ALREADY_CREATED) instead of writing over that round.
 */
async function lockPlaceholder(tx: Tx, placeholderId: string): Promise<boolean> {
  const status = await lockRound(tx, placeholderId);
  if (status === null) return false;
  if (status !== "PENDING") throw new RoundAlreadyCreatedError();
  return true;
}

/**
 * Step P: `true` = go on; `false` = the locked placeholder is gone. Without a
 * locked placeholder: the PENDING rounds of the planned numbers deleted (one
 * number: `roundNumber: n`; a schedule: `roundNumber: { in: [...] }`).
 */
async function placeholderStep(
  tx: Tx,
  ctx: RoundGenerationContext,
  step: PlaceholderStep,
  plannedRounds: readonly PlannedRound[],
): Promise<boolean> {
  if (step.kind === "lockOrDiscard" && step.id !== null) return lockPlaceholder(tx, step.id);
  const numbers =
    step.kind === "lockOrDiscard"
      ? [ctx.nextRoundNumber]
      : [...new Set(plannedRounds.map((r) => r.roundNumber))].sort((a, b) => a - b);
  await tx.round.deleteMany({
    where: {
      tournamentId: ctx.id,
      roundNumber: numbers.length === 1 ? numbers[0] : { in: numbers },
      status: "PENDING",
    },
  });
  return true;
}

/**
 * Step R for a reused placeholder: its rows dropped (its ExcludedRound rows —
 * the bye requests the plan honoured — kept), the row turned into the round.
 */
async function reusePlaceholder(
  tx: Tx,
  ctx: RoundGenerationContext,
  placeholderId: string,
  clear: "pairings" | "pairingsAndTeamPairings",
  planned: PlannedRound,
): Promise<Round> {
  const { activeStage } = ctx;
  await tx.pairing.deleteMany({ where: { roundId: placeholderId } });
  if (clear === "pairingsAndTeamPairings") {
    await tx.teamPairing.deleteMany({ where: { roundId: placeholderId } });
  }
  const round = await tx.round.update({
    where: { id: placeholderId },
    data: { status: "PAIRED", stageId: activeStage.id, pairingSystem: roundSystem(ctx), ...planned.fields },
  });
  await writePlannedRows(tx, round.id, planned);
  return round;
}

/** The system stamped on the rounds: the stage's, a knockout for WAM groups that play one. */
function roundSystem(ctx: RoundGenerationContext) {
  return ctx.groupKnockout ? "KNOCKOUT" : ctx.activeStage.pairingSystem;
}

/** Step T. */
async function tournamentStep(tx: Tx, ctx: RoundGenerationContext, step: TournamentStep): Promise<void> {
  const { id, tournament } = ctx;
  if (step.kind === "schedule") {
    // eslint-disable-next-line tournament-status/completed-at-with-status -- the round generation never writes a COMPLETED tournament (TOURNAMENT_COMPLETED refuses; its accepted override clears completedAt first), so completedAt is already NULL here; the pinned write log stays
    await tx.tournament.update({ where: { id }, data: { ...step.set, status: "IN_PROGRESS" } });
    return;
  }
  if (step.kind === "start") {
    const also = step.alsoSet ?? {};
    if (tournament.status === "SETUP" || Object.keys(also).length > 0) {
      await tx.tournament.update({
        where: { id },
        // eslint-disable-next-line tournament-status/completed-at-with-status -- SETUP → IN_PROGRESS: every write to SETUP clears completedAt, so it is NULL here; the pinned write log stays
        data: { ...(tournament.status === "SETUP" ? { status: "IN_PROGRESS" as const } : {}), ...also },
      });
    }
  }
}

/**
 * Create the planned rounds of a generation in one transaction
 * (`ROUND_WRITE_TX`) — steps P S G R O T M W C of the step table above —
 * then, after the commit, the response read, the notification and the audit.
 *
 * Typed by step P: with `discardLeftover` nothing is locked, so the result
 * is always `created`; only `lockOrDiscard` can answer `placeholderGone`.
 */
export function persistGeneratedRound<L = undefined>(
  ctx: RoundGenerationContext,
  plannedRounds: readonly PlannedRound[],
  options: DiscardLeftoverOptions<L>,
): Promise<CreatedRounds<L>>;
export function persistGeneratedRound<L = undefined>(
  ctx: RoundGenerationContext,
  plannedRounds: readonly PlannedRound[],
  options: PersistRoundOptions<L>,
): Promise<PersistRoundResult<L>>;
export async function persistGeneratedRound<L = undefined>(
  ctx: RoundGenerationContext,
  plannedRounds: readonly PlannedRound[],
  options: PersistRoundOptions<L>,
): Promise<PersistRoundResult<L>> {
  const { id, session, tournament, activeStage, nextRoundNumber } = ctx;
  const where = { tournamentId: id, stageId: activeStage.id, pairingSystem: roundSystem(ctx) };
  const placeholder = options.placeholder;

  const rounds = await db.$transaction(async (tx) => {
    // P: the existing round row first (global lock order, src/lib/rounds/lock.ts).
    if (!(await placeholderStep(tx, ctx, placeholder, plannedRounds))) return null;
    // S: inside the transaction, so a failure rolls `…AtStart` back.
    if (nextRoundNumber === 1) {
      await snapshotTournamentRatings(tx, id);
    }
    // G
    if (options.beforeRounds) await options.beforeRounds(tx);
    // R: in plan order; the first one into the locked placeholder, if any.
    const created: Round[] = [];
    for (const [index, planned] of plannedRounds.entries()) {
      if (index === 0 && placeholder.kind === "lockOrDiscard" && placeholder.id !== null) {
        created.push(await reusePlaceholder(tx, ctx, placeholder.id, placeholder.clear, planned));
      } else {
        created.push(await createPlannedRound(tx, where, planned));
      }
    }
    // O: the accepted blocks commit with the round(s).
    await writeAcceptedOverrides(tx, ctx);
    // T
    await tournamentStep(tx, ctx, options.tournamentStep);
    // From the start on, the games of a round robin or of WAM groups are encounters (encounter/config.ts).
    if (nextRoundNumber === 1 && encounterConfigOf(tournament) && isSystem(tournament.type, "ROUND_ROBIN", "WAM") && !tournament.encounterInSchedule) {
      await tx.tournament.update({ where: { id }, data: { encounterInSchedule: true } });
    }
    // M: the Tournament row lock and the generation's re-checks (stage-status.ts).
    await markStageActive(tx, generationTarget(ctx), activeStage, options.stageRounds);
    // W: an entrant withdrawn / moved out while the plan was made.
    if (options.recheckWithdrawn === "players") {
      for (const round of created) await refuseWithdrawnInNewRound(tx, round.id);
    } else if (options.recheckWithdrawn === "teams") {
      await refuseWithdrawnTeamsInNewRounds(tx, created.map((r) => r.id));
    }
    // C
    await stampChess960Positions(tx, tournament, created.map((r) => r.id));
    return created;
  }, ROUND_WRITE_TX);
  if (rounds === null) return { status: "placeholderGone" };

  // L
  const loaded = options.load ? await options.load(rounds) : undefined;
  if (options.announceOnlyIfLoaded && !loaded) return { status: "created", rounds, loaded };
  // Pub
  if (options.publish === "all") {
    for (const round of rounds) fireRoundPublished(round.id);
  } else if (options.publish === "open") {
    fireRoundPublishedForList(rounds);
  } else if (options.publish === "schedule") {
    fireRoundPublishedForList(rounds, { schedule: true });
  }
  // Aud
  if (options.audit !== "none") {
    const audited = rounds.map((r) => ({ id: r.id, roundNumber: r.roundNumber }));
    if (options.audit.startingOrder) {
      await auditRoundGenerated(id, session, audited, options.audit.meta, ctx.startingOrderOverride);
    } else {
      await auditRoundGenerated(id, session, audited, options.audit.meta);
    }
  }
  return { status: "created", rounds, loaded };
}
