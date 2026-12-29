/**
 * Per-stage Swiss pairing overrides (docs/plans/multi-stage-pipeline.md):
 * `Stage.config` for SWISS / SWISS_TEAM stages may carry `pairingEngine`,
 * `pairingAlgorithm`, `accelerationType`, and `initialColor` (authored by the
 * stage builder, validated by `swissStageConfigSchema` in
 * src/lib/validations/stage.ts). When set, they win over the tournament-level
 * columns for rounds generated INTO that stage.
 *
 * Read defensively off raw JSON, like `stageCyclesFromConfig`: a Phase-1
 * backfilled `config` is `{}`, and older rows may carry unknown shapes. An
 * unrecognized value is ignored (tournament default applies) — never thrown.
 */

const PAIRING_ENGINES = ["BBP_PAIRINGS", "JAVAFO"] as const;
const PAIRING_ALGORITHMS = ["DUTCH", "BURSTEIN"] as const;
const ACCELERATION_TYPES = ["NONE", "BAKU", "STANDARD"] as const;
const INITIAL_COLORS = ["AUTO", "WHITE", "BLACK"] as const;

export interface StageSwissOverrides {
  pairingEngine?: (typeof PAIRING_ENGINES)[number];
  pairingAlgorithm?: (typeof PAIRING_ALGORITHMS)[number];
  accelerationType?: (typeof ACCELERATION_TYPES)[number];
  initialColor?: (typeof INITIAL_COLORS)[number];
}

function pick<T extends string>(
  config: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T | undefined {
  const value = config[key];
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

/** Extract the recognized Swiss overrides from a raw `Stage.config` value. */
export function stageSwissOverridesFromConfig(
  config: unknown,
): StageSwissOverrides {
  if (!config || typeof config !== "object" || Array.isArray(config)) return {};
  const c = config as Record<string, unknown>;
  return {
    pairingEngine: pick(c, "pairingEngine", PAIRING_ENGINES),
    pairingAlgorithm: pick(c, "pairingAlgorithm", PAIRING_ALGORITHMS),
    accelerationType: pick(c, "accelerationType", ACCELERATION_TYPES),
    initialColor: pick(c, "initialColor", INITIAL_COLORS),
  };
}

/**
 * The engine a round generated into `stage` must use: the stage's own
 * `config.pairingEngine` when set, else the tournament column.
 */
export function resolveStagePairingEngine(
  stage: { config: unknown } | null | undefined,
  tournamentEngine: (typeof PAIRING_ENGINES)[number],
): (typeof PAIRING_ENGINES)[number] {
  return (
    stageSwissOverridesFromConfig(stage?.config).pairingEngine ??
    tournamentEngine
  );
}
