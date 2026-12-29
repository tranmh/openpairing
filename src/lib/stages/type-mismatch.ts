import type { StagePairingSystem } from "@/generated/prisma/client";
import { STAGE_SYSTEM_BY_TOURNAMENT_TYPE, isTournamentType } from "@/lib/tournament-types";
import { groupCountFromConfig } from "./groups";

/**
 * A single implicit stage whose system differs from `tournament.type`
 * (docs/plans/arbiter-flexibility.md, final review): the footprint of a type
 * conversion that rewrote only the type before it learned to sync the stage,
 * or of a restored backup taken in that state. Generation pairs by the
 * stage, so the type says one system and the rounds are paired by another.
 *
 * Before a round started `resolveOrCreateActiveStage` heals it silently
 * (ensure-stage.ts); once rounds exist the stage is history and the mismatch
 * is explained (STAGE_TYPE_MISMATCH) and repaired by a type conversion that
 * plans from the stage's system (`planTypeConversion`, `pairedAs`).
 *
 * "Implicit" means `config` is still the `{}` that `ensureImplicitStage` and
 * the backfill write. A lone stage authored through the stage API carries its
 * system in `config` and may disagree with the type on purpose (delete stage 0
 * of a two-stage pipeline) — that is the arbiter's format, not a mismatch.
 *
 * Pure (no database), so the overview page, the convert dialog and the
 * generation loader share it. Returns the stage's system, or null.
 */
export function implicitStageTypeMismatch(
  stages: readonly { pairingSystem: StagePairingSystem | string; isPlayoff: boolean; config: unknown }[],
  tournamentType: string,
): StagePairingSystem | null {
  if (stages.length !== 1) return null;
  const [stage] = stages;
  if (stage.isPlayoff) return null;
  if (!isTournamentType(tournamentType)) return null;
  if (stage.pairingSystem === STAGE_SYSTEM_BY_TOURNAMENT_TYPE[tournamentType]) return null;
  if (!isEmptyConfig(stage.config)) return null;
  return stage.pairingSystem as StagePairingSystem;
}

export function isEmptyConfig(config: unknown): boolean {
  return (
    typeof config === "object" &&
    config !== null &&
    !Array.isArray(config) &&
    Object.keys(config).length === 0
  );
}

/**
 * Whether the tournament's one stage IS the tournament, so that a request
 * scoped to it may answer the classic (type-specific) way: a lone stage, not
 * a playoff, pairing the type's own system, without groups (`config.groupCount`
 * or `StageGroup` rows — a single grouped round robin exists: the stage PATCH
 * accepts `groupCount` on the implicit stage). A mismatched stage
 * (`implicitStageTypeMismatch`, a lone stage authored through the stage API)
 * or a grouped one keeps its stage-scoped answer. Pure: the caller counts the
 * stage's `StageGroup` rows.
 */
export function isClassicSingleStage(
  stages: readonly { pairingSystem: StagePairingSystem | string; isPlayoff: boolean; config?: unknown }[],
  tournamentType: string,
  stageGroupRows: number,
): boolean {
  if (stages.length !== 1) return false;
  const [stage] = stages;
  if (stage.isPlayoff || !isTournamentType(tournamentType)) return false;
  if (stage.pairingSystem !== STAGE_SYSTEM_BY_TOURNAMENT_TYPE[tournamentType]) return false;
  return groupCountFromConfig(stage.config) === 0 && stageGroupRows === 0;
}
