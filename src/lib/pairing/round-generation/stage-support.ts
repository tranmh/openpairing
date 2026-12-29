import type { StagePairingSystem } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { markStageCompleted } from "@/lib/stages/stage-status";
import { fireTournamentCompleted } from "@/lib/tournament-completed-hooks";
import { completedAtFor } from "@/lib/tournament-status";
import type { StageErrorCode } from "@/lib/stages/types";
import { isSystem, ROUND_ROBIN_TYPES, SWISS_TYPES } from "@/lib/tournament-types";

/**
 * Score-based stage systems (Swiss + Round-Robin, individual and team). Their
 * generation branches still pair the tournament's whole active field, so a
 * stage whose roster came from a cut must be refused rather than silently
 * over-paired — see the STAGE_SYSTEM_NOT_WIRED guard in the POST prelude.
 *
 * The one exception is a **playoff** ROUND_ROBIN mini-stage, which has its own
 * roster-scoped generator (`isPlayoffRoundRobin`).
 */
export const SCORE_STAGE_SYSTEMS = new Set<StagePairingSystem>([
  ...SWISS_TYPES,
  ...ROUND_ROBIN_TYPES,
]);

/**
 * A score stage whose roster came from a cut (its StageSlots carry the
 * `entryRank` only a stage transition sets): no generator pairs it — the
 * Swiss / round-robin engines pair the tournament's whole active field — so
 * generation answers STAGE_SYSTEM_NOT_WIRED and only a round made by hand
 * (seeded with the roster, manual.ts) serves it. The playoff round robin has
 * its own roster-scoped generator. Only a pipeline can hold one.
 */
export async function isCutSeededScoreStage(
  stage: { id: string; pairingSystem: StagePairingSystem; isPlayoff: boolean },
  isMultiStage: boolean,
): Promise<boolean> {
  const isPlayoffRoundRobin = stage.isPlayoff && isSystem(stage.pairingSystem, "ROUND_ROBIN");
  if (!isMultiStage || !SCORE_STAGE_SYSTEMS.has(stage.pairingSystem) || isPlayoffRoundRobin) return false;
  const cutSeededSlots = await db.stageSlot.count({
    where: { stageId: stage.id, entryRank: { not: null } },
  });
  return cutSeededSlots > 0;
}

/**
 * Stage-resolution failures map to a status + machine-readable code. They all
 * mean the pipeline is in a state no generation can be derived from — a broken
 * backfill invariant or a half-applied transition — so the answer is a hard
 * error, never a guessed stage.
 *
 * `error` reuses the generic server-error/copy keys on purpose: the
 * stage-specific i18n bundle (namespace `stages`) ships with the stage UI PRs,
 * and none of these branches is reachable for a single-stage tournament — i.e.
 * for anything that exists before the stage CRUD API lands.
 */
export const STAGE_ERROR_STATUS: Record<StageErrorCode, number> = {
  NO_STAGES: 500,
  AMBIGUOUS_ACTIVE_STAGE: 500,
  ALL_STAGES_COMPLETED: 409,
  NOT_IMPLEMENTED: 500,
  // Transition codes (Phase 4). None of them can originate in the rounds route
  // — it never runs a transition — but the map is exhaustive over
  // StageErrorCode by type, so they are listed with the status they would
  // deserve if a future extraction of `generateNextRound` ever surfaced one.
  NOT_ACTIVE_STAGE: 409,
  STAGE_NOT_COMPLETE: 409,
  NO_TRANSITION_RULE: 409,
  NO_NEXT_STAGE: 500,
  K_EXCEEDS_ROSTER: 409,
  EMPTY_ROSTER: 409,
  STATE_CHANGED: 409,
  ARBITER_MUST_RESOLVE: 409,
  STALE_PREVIEW: 409,
  INVALID_OVERRIDES: 400,
  REOPEN_BLOCKED: 409,
  // Phase 5. GROUP_TOO_SMALL *can* originate here (the grouped round-robin
  // generator raises it), and it is a configuration problem the arbiter
  // fixes by re-splitting the groups — hence 400, not 500. The two seeding /
  // per-group codes belong to the transition and are listed only for
  // exhaustiveness.
  GROUP_TOO_SMALL: 400,
  GROUPS_REQUIRED: 409,
  PER_GROUP_CUT_REQUIRED: 409,
  SEEDING_MAP_INVALID: 400,
  // Phase 6. Only TEAM_PLACEMENT_UNSUPPORTED can originate here (the placement
  // branch raises it when a pipeline somehow put teams on a placement stage);
  // the other two belong to the close/reopen routes and are listed for
  // exhaustiveness.
  MULTIPLE_PLAYOFFS_REQUIRED: 409,
  TEAM_PLAYOFF_UNSUPPORTED: 409,
  PLAYOFF_HAS_ROUNDS: 409,
  TEAM_PLACEMENT_UNSUPPORTED: 409,
  // Raised only by the convertType action (which maps it to its own 400);
  // listed for exhaustiveness.
  CONVERSION_REQUIRES_SINGLE_STAGE: 400,
};

/**
 * A decided BRACKET (knockout or placement) always completes the STAGE. It
 * completes the TOURNAMENT only when that stage is the pipeline's last one.
 *
 * This resolves the five Phase-4 TODOs that unconditionally flipped
 * `Tournament.status = COMPLETED` next to `markStageCompleted`. For a
 * non-terminal KO stage (Groups → KO → Platzierungsrunde, or a KO qualifier
 * feeding another stage) that was a dead end: POST /rounds refuses a COMPLETED
 * tournament outright, so the remaining stages could never be played and the
 * arbiter had no way back. The arbiter now closes the stage
 * (`POST /stages/[stageId]/close`) and the pipeline continues.
 *
 * Shared with the placement bracket (Phase 6) rather than mirrored: "the bracket
 * decided everything it can decide" has exactly the same consequences for a
 * placement stage, and a second copy would drift.
 */
export async function completeDecidedBracketStage(
  tournamentId: string,
  activeStage: Parameters<typeof markStageCompleted>[1],
  hasNextStage: boolean,
): Promise<Record<string, unknown>> {
  if (!hasNextStage) {
    await db.tournament.update({
      where: { id: tournamentId },
      data: { status: "COMPLETED", ...completedAtFor("COMPLETED") },
    });
  }
  await markStageCompleted(db, activeStage);
  // The last bracket decided: the knockout's writer of COMPLETED (badges, D2).
  if (!hasNextStage) fireTournamentCompleted(tournamentId);
  return hasNextStage
    ? {
        code: "STAGE_COMPLETED",
        stageId: activeStage.id,
        message: "Stage completed",
      }
    : { message: "Tournament completed" };
}
