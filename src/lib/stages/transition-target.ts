import type { Stage, Tournament } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { loadStageContext } from "./active-stage";
import { resolveActiveStage } from "./active-stage";
import { getStageEngine } from "./registry";
import { findNextStage } from "./transition";
import { isStageError, type StageContext } from "./types";
import type { TransitionGuardMessageKey } from "./stage-error-keys";
import type { TransitionRule } from "@/lib/validations/stage";

/**
 * Shared guards for the three stage-transition routes (qualifiers / close /
 * reopen) under src/app/api/tournaments/[id]/stages/[stageId]/.
 *
 * Every guard resolves to a `{ status, code, messageKey }` triple instead of a
 * `NextResponse`, so the routes stay in charge of translating (`stagesApi`
 * namespace) and of the response shape, and the guard logic itself is plain
 * data — directly unit-testable without a request.
 */

/** Round statuses that represent real, played structure inside a stage. */
export const PLAYED_ROUND_STATUSES = ["COMPLETED", "PAIRED", "IN_PROGRESS"] as const;

/**
 * Prisma unique-constraint violation (P2002). Two arbiters closing the same stage
 * concurrently both pass the "next stage has no slots yet" check; the loser's
 * `StageSlot.createMany` then trips `@@unique([stageId, seed])`. That is a
 * conflict to report, not a 500.
 */
export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

/**
 * Resolve the playoff mini-stage that sits between `stage` and the stage its
 * qualifiers really enter, if a `tieAtCut: "PLAYOFF"` close inserted one.
 *
 * `findNextStage` answers "lowest index above mine", which after a playoff
 * insertion is the PLAYOFF — correct for the pipeline's play order, but the reopen
 * path needs both: the playoff (to delete) and the real next stage (whose partial
 * roster to drop). Returns `playoff: null` for every pipeline without one, i.e. the
 * unchanged behavior.
 */
export function resolvePlayoffChain(
  stages: Stage[],
  stage: Stage,
  nextStage: Stage,
): { playoff: Stage | null; realNextStage: Stage | null } {
  if (!(nextStage.isPlayoff && nextStage.parentStageId === stage.id)) {
    return { playoff: null, realNextStage: nextStage };
  }
  return { playoff: nextStage, realNextStage: findNextStage(stages, nextStage) };
}

export interface TransitionGuardFailure {
  status: number;
  /** Machine-readable, mirrors the `STAGE_*` codes the rounds route returns. */
  code: string;
  /** Bare key in the `stagesApi` i18n namespace. */
  messageKey: TransitionGuardMessageKey;
}

export interface TransitionTarget {
  tournament: Tournament;
  stages: Stage[];
  /** The stage being closed / reopened. */
  stage: Stage;
  /** The stage its qualifiers enter. */
  nextStage: Stage;
  rule: TransitionRule;
  /** Loaded context of `stage` (roster included) — reusable for ranking. */
  ctx: StageContext;
}

export function isGuardFailure(
  value: TransitionTarget | TransitionGuardFailure,
): value is TransitionGuardFailure {
  return "status" in value;
}

export interface LoadTransitionTargetOptions {
  /**
   * Require that `stageId` is the stage currently being played (the single
   * ACTIVE stage, or the lowest-index PENDING one when none is ACTIVE) and that
   * its engine reports the stage finished. True for qualifiers/close; false for
   * reopen, which by definition addresses an already-COMPLETED stage.
   */
  requireActiveAndComplete: boolean;
}

/**
 * Resolve the stage a transition route addresses, with all preconditions
 * checked in the order the arbiter would hit them:
 *
 * 1. the stage belongs to this tournament (404),
 * 2. it is the stage currently being played (409) — a finished earlier stage or
 *    a not-yet-started later one has no cut to preview,
 * 3. it has a `transitionRule` (409) — the terminal stage has no qualifiers,
 * 4. a following stage exists (409) — a rule pointing nowhere is a broken
 *    pipeline, not something to guess around,
 * 5. the stage's engine reports it complete (409) — no closing mid-stage.
 */
export async function loadTransitionTarget(
  tournamentId: string,
  stageId: string,
  options: LoadTransitionTargetOptions,
): Promise<TransitionTarget | TransitionGuardFailure> {
  const tournament = await db.tournament.findUnique({ where: { id: tournamentId } });
  if (!tournament) {
    return { status: 404, code: "STAGE_NOT_FOUND", messageKey: "stageNotFound" };
  }

  const stages = await db.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
  });
  const stage = stages.find((s) => s.id === stageId);
  if (!stage) {
    return { status: 404, code: "STAGE_NOT_FOUND", messageKey: "stageNotFound" };
  }

  if (options.requireActiveAndComplete) {
    try {
      const resolution = await resolveActiveStage(tournamentId, db);
      if (resolution.stage.id !== stage.id) {
        return {
          status: 409,
          code: "STAGE_NOT_ACTIVE_STAGE",
          messageKey: "stageNotComplete",
        };
      }
    } catch (err) {
      if (isStageError(err)) {
        return {
          status: 409,
          code: `STAGE_${err.code}`,
          messageKey: "stageNotComplete",
        };
      }
      throw err;
    }
  }

  const rule = stage.transitionRule as TransitionRule | null;
  if (rule === null) {
    return {
      status: 409,
      code: "STAGE_NO_TRANSITION_RULE",
      messageKey: "noTransitionRule",
    };
  }

  const nextStage = findNextStage(stages, stage);
  if (!nextStage) {
    return {
      status: 409,
      code: "STAGE_NO_NEXT_STAGE",
      messageKey: "noTransitionRule",
    };
  }

  const ctx = await loadStageContext(tournament, stage, db);

  if (options.requireActiveAndComplete) {
    const complete = await getStageEngine(stage.pairingSystem).isComplete(ctx);
    if (!complete) {
      return {
        status: 409,
        code: "STAGE_NOT_COMPLETE",
        messageKey: "stageNotComplete",
      };
    }
  }

  return { tournament, stages, stage, nextStage, rule, ctx };
}
