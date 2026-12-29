import type { Stage, StageGroup, StageSlot, Tournament } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { StageError, type StageContext, type StageExecutor } from "./types";

/**
 * Which stage of a tournament's pipeline is currently being played, plus the
 * whole ordered pipeline so callers can tell single-stage (every classic
 * tournament, after the Phase-1 backfill) from a real multi-stage pipeline.
 */
export interface StageResolution {
  /** The stage rounds must be generated into. */
  stage: Stage;
  /** All stages of the tournament, `index` ASC. */
  stages: Stage[];
  /**
   * True when the resolved stage is still PENDING: it becomes ACTIVE the moment
   * the caller creates its first round. Resolution itself NEVER writes — the
   * flip belongs in the same transaction as the round (`markStageActive`), so a
   * failed generation cannot leave a stage falsely ACTIVE.
   */
  activating: boolean;
}

/**
 * Resolve the stage that round generation belongs to.
 *
 * Rules (docs/plans/multi-stage-pipeline.md §Stage orchestration):
 *
 * 1. **No stage at all** → `StageError("NO_STAGES")`. Every tournament got one
 *    synthetic stage from the Phase-1 backfill migration, so this means the
 *    invariant is broken (restore from a pre-migration dump, manual DELETE);
 *    callers must fail loudly instead of guessing.
 * 2. **Exactly one stage** → that stage, whatever its status. The single stage
 *    is a mirror of the tournament (`tournament.type` == stage-0 system,
 *    tournament status ↔ stage status), so the tournament-level guards stay
 *    authoritative and classic behavior is preserved bit-for-bit — including
 *    edge flows that reopen a finished tournament (deleting all rounds resets
 *    the tournament to SETUP while the stage row may still read COMPLETED).
 * 3. **Multi-stage**: exactly one ACTIVE stage wins. More than one ACTIVE is
 *    `AMBIGUOUS_ACTIVE_STAGE` (a half-applied transition — never guess which
 *    one to pair). With none ACTIVE, the lowest-`index` PENDING stage is
 *    resolved with `activating: true`. If every stage is COMPLETED,
 *    `ALL_STAGES_COMPLETED`.
 */
export async function resolveActiveStage(
  tournamentId: string,
  client: StageExecutor = defaultDb,
): Promise<StageResolution> {
  const stages = await client.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
  });

  if (stages.length === 0) {
    throw new StageError(
      "NO_STAGES",
      `Tournament ${tournamentId} has no Stage row — the stage backfill invariant is broken`,
      { tournamentId },
    );
  }

  // Rules 2 and 3 above; never null, the stages are not empty.
  const stage = pickActiveStage(stages, {
    single: "it",
    onAmbiguous: "throw",
    onAllCompleted: "throw",
    tournamentId,
  })!;
  return { stage, stages, activating: stage.status === "PENDING" };
}

export interface PickActiveStageOptions {
  /**
   * A pipeline of exactly one stage: `"it"` answers that stage whatever its
   * status (round generation, late entry); `"none"` answers `null` (a single
   * stage is a classic tournament, not a pipeline to pick from).
   */
  single: "it" | "none";
  /**
   * Several ACTIVE stages (a half-applied transition; no constraint forbids it):
   * `"throw"` a `StageError("AMBIGUOUS_ACTIVE_STAGE")`, or take the `"first"`
   * (lowest-index) ACTIVE one.
   */
  onAmbiguous: "throw" | "first";
  /**
   * No ACTIVE and no PENDING stage left: `"throw"` a
   * `StageError("ALL_STAGES_COMPLETED")`, or take the `"last"` stage.
   */
  onAllCompleted: "throw" | "last";
  /**
   * Sort the stages by `index` first. Off by default: every caller but the late
   * entry reads them with `orderBy: { index: "asc" }`.
   */
  sort?: boolean;
  /** Named in a thrown `StageError`. */
  tournamentId?: string;
}

/**
 * The stage of a pipeline that is on show / being played: the ACTIVE one, else
 * the lowest-index PENDING one; the options say what one stage, several ACTIVE
 * stages and an all-COMPLETED pipeline answer (each caller's choice is listed in
 * docs/plans/entropy-refactoring-round-2.md, "Issue 5 outcome"). `null` for no
 * stage at all. Pure: the stages are the caller's rows.
 */
export function pickActiveStage<S extends Pick<Stage, "status" | "index">>(
  stages: readonly S[],
  options: PickActiveStageOptions,
): S | null {
  if (stages.length === 0) return null;
  const ordered = options.sort ? [...stages].sort((a, b) => a.index - b.index) : stages;
  if (ordered.length === 1) return options.single === "it" ? ordered[0] : null;

  const active = ordered.filter((s) => s.status === "ACTIVE");
  if (active.length === 1) return active[0];
  if (active.length > 1) {
    if (options.onAmbiguous === "first") return active[0];
    throw new StageError(
      "AMBIGUOUS_ACTIVE_STAGE",
      `Tournament ${options.tournamentId} has ${active.length} ACTIVE stages (${active
        .map((s) => s.index)
        .join(", ")})`,
      { tournamentId: options.tournamentId },
    );
  }

  const pending = ordered.find((s) => s.status === "PENDING");
  if (pending) return pending;

  if (options.onAllCompleted === "last") return ordered[ordered.length - 1];
  throw new StageError(
    "ALL_STAGES_COMPLETED",
    `Tournament ${options.tournamentId} has no ACTIVE or PENDING stage left`,
    { tournamentId: options.tournamentId },
  );
}

/** Stage roster in seed order (bounded by the ≤500-entrant design cap). */
export async function loadStageSlots(
  stageId: string,
  client: StageExecutor = defaultDb,
): Promise<StageSlot[]> {
  return client.stageSlot.findMany({
    where: { stageId },
    orderBy: { seed: "asc" },
  });
}

/** A grouped stage's `StageGroup` rows, `index` ASC (empty when ungrouped). */
export async function loadStageGroups(
  stageId: string,
  client: StageExecutor = defaultDb,
): Promise<StageGroup[]> {
  return client.stageGroup.findMany({
    where: { stageId },
    orderBy: { index: "asc" },
  });
}

/**
 * Build a `StageContext` for the engines. Loads the stage roster and, for a
 * grouped stage, its groups; callers that only need round-count based checks can
 * construct the context themselves with `slots: []`.
 */
export async function loadStageContext(
  tournament: Tournament,
  stage: Stage,
  client: StageExecutor = defaultDb,
): Promise<StageContext> {
  const slots = await loadStageSlots(stage.id, client);
  const groups = await loadStageGroups(stage.id, client);
  return { tournament, stage, slots, groups, db: client };
}
