import type { Prisma, Stage, Tournament } from "@/generated/prisma/client";
import { logAudit, userActor } from "@/lib/audit";
import type { BlockInstance } from "@/lib/blocks/response";
import { syncSingleStageRounds } from "@/lib/stages/ensure-stage";
import type { RoundGenerationSession } from "./context";

/** Backup trigger of an acknowledged block (src/components/tournament/backup-list.tsx). */
export const BLOCK_OVERRIDE_BACKUP_TRIGGER = "BLOCK_OVERRIDE";

/**
 * Write the consequences the arbiter accepted for the next round
 * (docs/plans/arbiter-flexibility.md, class-i blocks of round generation),
 * inside the transaction that creates the round:
 *
 * - TOURNAMENT_COMPLETED — the tournament is reopened (IN_PROGRESS), the same
 *   write and TOURNAMENT_STATUS_CHANGED entry as the manual `setStatus`.
 * - ROUNDS_LIMIT_REACHED — the round budget grows by one: `Tournament.rounds`
 *   and, as the settings PUT does, the single implicit stage
 *   (`syncSingleStageRounds`); in a multi-stage pipeline the active stage's own
 *   `rounds` and the pipeline total `Tournament.rounds`.
 * - PARTICIPANTS_NOT_SORTED — nothing to write: round 1 is paired from the
 *   list as it stands, and the generator records the deviation on the round.
 * - PREVIOUS_ROUND_INCOMPLETE (hand-made round only) — nothing to write: the
 *   open round stays open, its results can still be entered.
 * - SCHEDULE_ALREADY_GENERATED (hand-made round only) — the round is appended
 *   after the round-robin / WAM schedule: the planned rounds grow to cover it
 *   (`Tournament.rounds` and the single stage; in a pipeline the active stage
 *   by one and the pipeline total with it).
 *
 * The prelude takes the auto-backup (trigger BLOCK_OVERRIDE) and computes the
 * steps with `simulateGenerationOverrides`; the generator plans against that
 * state. Every round-creating transaction of the generators then calls this
 * at its Tournament step (global lock order, src/lib/rounds/lock.ts: after the
 * round rows, before the generator's own Tournament write), so the writes and
 * the BLOCK_OVERRIDDEN entries commit with the round or not at all: a
 * generator that refuses (no legal pairing, too few participants, a stale
 * preview, a concurrent generation) leaves the tournament as it was (final
 * review of docs/plans/arbiter-flexibility.md, finding 6). A transaction that
 * creates no round (a decided bracket) never calls it.
 */
export async function writeAcceptedOverrides(
  tx: Prisma.TransactionClient,
  ctx: {
    id: string;
    session: RoundGenerationSession;
    activeStage: Pick<Stage, "id">;
    acceptedOverrides?: readonly OverrideStep[];
  },
): Promise<void> {
  const steps = ctx.acceptedOverrides ?? [];
  if (steps.length === 0) return;
  const { id } = ctx;
  const actor = userActor(ctx.session);

  for (const step of steps) {
    if (step.tournamentData) {
      await tx.tournament.update({ where: { id }, data: step.tournamentData });
    }
    if (step.statusChanged) {
      await logAudit(
        {
          tournamentId: id,
          actor,
          type: "TOURNAMENT_STATUS_CHANGED",
          entity: { type: "tournament", id },
          before: step.before,
          after: step.after,
          meta: { manual: true, via: "BLOCK_OVERRIDDEN" },
        },
        tx,
      );
    }
    if (step.stageRounds !== undefined) {
      await tx.stage.update({ where: { id: ctx.activeStage.id }, data: { rounds: step.stageRounds } });
    }
    if (step.syncSingleStageRounds !== undefined) {
      await syncSingleStageRounds(tx, id, step.syncSingleStageRounds);
    }

    await logAudit(
      {
        tournamentId: id,
        actor,
        type: "BLOCK_OVERRIDDEN",
        entity: { type: "tournament", id },
        ...(step.before ? { before: step.before } : {}),
        ...(step.after ? { after: step.after } : {}),
        meta: { block: step.block.code, action: "generateRound", ...(step.block.params ?? {}) },
      },
      tx,
    );
  }
}

/** One accepted block's writes, as `writeAcceptedOverrides` issues them. */
export interface OverrideStep {
  block: BlockInstance;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  /** `Tournament` update. */
  tournamentData?: { status?: "IN_PROGRESS"; completedAt?: null; rounds?: number };
  /** A TOURNAMENT_STATUS_CHANGED entry follows the update (reopen). */
  statusChanged?: boolean;
  /** The active stage's own `rounds` (pipeline). */
  stageRounds?: number;
  /** `syncSingleStageRounds` to this many rounds (single implicit stage). */
  syncSingleStageRounds?: number;
}

/**
 * What accepting the acknowledged blocks does, without writing: the steps
 * `writeAcceptedOverrides` writes, and the tournament and active stage as
 * they are afterwards. The pairing preview (`POST /rounds?preview=1`) plans
 * against this state, so "preview with acknowledge" shows the round as it
 * would be after accepting, and writes nothing.
 */
export function simulateGenerationOverrides(args: {
  tournament: Tournament;
  activeStage: Stage;
  isMultiStage: boolean;
  overrides: readonly BlockInstance[];
  nextRoundNumber: number;
}): { tournament: Tournament; activeStage: Stage; steps: OverrideStep[] } {
  let tournament = args.tournament;
  let activeStage = args.activeStage;
  const steps: OverrideStep[] = [];

  for (const block of args.overrides) {
    const step: OverrideStep = { block };
    if (block.code === "TOURNAMENT_COMPLETED") {
      step.before = { status: tournament.status };
      step.after = { status: "IN_PROGRESS" };
      // Leaving COMPLETED clears the completion clock in the same write
      // (final review, finding 3).
      step.tournamentData = { status: "IN_PROGRESS", completedAt: null };
      step.statusChanged = true;
      tournament = { ...tournament, status: "IN_PROGRESS" };
    } else if (block.code === "ROUNDS_LIMIT_REACHED") {
      const tournamentRounds = tournament.rounds + 1;
      if (args.isMultiStage && activeStage.rounds > 0) {
        const stageRounds = activeStage.rounds + 1;
        step.before = { rounds: tournament.rounds, stageRounds: activeStage.rounds };
        step.after = { rounds: tournamentRounds, stageRounds };
        step.tournamentData = { rounds: tournamentRounds };
        step.stageRounds = stageRounds;
        activeStage = { ...activeStage, rounds: stageRounds };
      } else {
        step.before = { rounds: tournament.rounds };
        step.after = { rounds: tournamentRounds };
        step.tournamentData = { rounds: tournamentRounds };
        step.syncSingleStageRounds = tournamentRounds;
        if (!args.isMultiStage) activeStage = { ...activeStage, rounds: tournamentRounds };
      }
      tournament = { ...tournament, rounds: tournamentRounds };
    } else if (block.code === "SCHEDULE_ALREADY_GENERATED") {
      // Only a hand-made round gets here (the block is class ii otherwise).
      if (args.isMultiStage && activeStage.rounds > 0) {
        const stageRounds = activeStage.rounds + 1;
        const tournamentRounds = Math.max(tournament.rounds + 1, args.nextRoundNumber);
        step.before = { rounds: tournament.rounds, stageRounds: activeStage.rounds };
        step.after = { rounds: tournamentRounds, stageRounds };
        step.tournamentData = { rounds: tournamentRounds };
        step.stageRounds = stageRounds;
        activeStage = { ...activeStage, rounds: stageRounds };
        tournament = { ...tournament, rounds: tournamentRounds };
      } else if (args.nextRoundNumber > tournament.rounds) {
        const tournamentRounds = args.nextRoundNumber;
        step.before = { rounds: tournament.rounds };
        step.after = { rounds: tournamentRounds };
        step.tournamentData = { rounds: tournamentRounds };
        step.syncSingleStageRounds = tournamentRounds;
        if (!args.isMultiStage) activeStage = { ...activeStage, rounds: tournamentRounds };
        tournament = { ...tournament, rounds: tournamentRounds };
      }
    }
    steps.push(step);
  }

  return { tournament, activeStage, steps };
}
