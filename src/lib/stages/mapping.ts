import type {
  StagePairingSystem,
  StageStatus,
  TournamentStatus,
  TournamentType,
} from "@/generated/prisma/client";
import { STAGE_SYSTEM_BY_TOURNAMENT_TYPE } from "@/lib/tournament-types";
import type { StageNameTranslator } from "./stage-names";

/**
 * TS mirror of the backfill CASE expressions in
 * `prisma/migrations/20260725182800_add_stage_pipeline/migration.sql`.
 *
 * Every tournament has >= 1 Stage and `tournament.type` stays equal to stage-0's
 * pairing system (docs/plans/multi-stage-pipeline.md §Architecture decisions 1),
 * so any code creating an implicit stage for a classic tournament must use these
 * maps rather than casting the enum by hand.
 */

/**
 * Name of the single stage a classic tournament gets: `stages.defaultStageName.main`
 * — de "Hauptrunde", exactly what the backfill migration wrote (and still
 * writes for legacy rows; SQL can't translate), en "Main stage". See
 * src/lib/stages/stage-names.ts for who passes which translator.
 */
export function defaultStageName(t: StageNameTranslator): string {
  return t("defaultStageName.main");
}

/**
 * 1:1 TournamentType -> StagePairingSystem. Defined in `@/lib/tournament-types`
 * (the single source of truth for type classification) and re-exported here
 * under its historical name.
 */
export { STAGE_SYSTEM_BY_TOURNAMENT_TYPE };

export const STAGE_STATUS_BY_TOURNAMENT_STATUS: Record<
  TournamentStatus,
  StageStatus
> = {
  SETUP: "PENDING",
  IN_PROGRESS: "ACTIVE",
  COMPLETED: "COMPLETED",
};

export function stageSystemForTournamentType(
  type: TournamentType,
): StagePairingSystem {
  const system = STAGE_SYSTEM_BY_TOURNAMENT_TYPE[type];
  if (!system) throw new Error(`Unknown tournament type: ${type}`);
  return system;
}

export function stageStatusForTournamentStatus(
  status: TournamentStatus,
): StageStatus {
  const mapped = STAGE_STATUS_BY_TOURNAMENT_STATUS[status];
  if (!mapped) throw new Error(`Unknown tournament status: ${status}`);
  return mapped;
}
