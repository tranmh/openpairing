/**
 * Preset -> stage-list expansion (docs/plans/multi-stage-pipeline.md
 * §API surface: "POST /stages/from-preset ... server-side preset expansion").
 *
 * Pure function, no DB access, shared by `POST /api/tournaments/[id]/stages/from-preset`
 * (src/app/api/tournaments/[id]/stages/from-preset/route.ts). Sizing comes
 * from `suggestPipeline` (src/lib/wizard/pipeline-suggestion.ts, committed)
 * when the caller gives `registrationCount`/`totalRounds`; otherwise falls
 * back to a club-tournament-sized default so a preset never fails to expand.
 */

import { suggestPipeline, type PipelineSuggestion, type SuggestedStage } from "@/lib/wizard/pipeline-suggestion";
import type { StageConfig, TransitionRule } from "@/lib/validations/stage";

export type PresetName = "SWISS_TO_KO" | "GROUPS_TO_KO" | "SWISS_TO_PLACEMENT";

export interface ExpandPresetOptions {
  registrationCount?: number;
  totalRounds?: number;
}

/** One stage produced by `expandPreset`, ready to persist as a `Stage` row. */
export interface PresetStageDraft {
  name: string;
  pairingSystem: StageConfig["pairingSystem"];
  rounds: number;
  config: StageConfig;
  transitionRule: TransitionRule | null;
  /**
   * Set only for the ROUND_ROBIN "groups" stage of GROUPS_TO_KO: the number
   * of StageGroup rows the route should create alongside this Stage. Every
   * other draft leaves this undefined (ungrouped).
   */
  groupCount?: number;
}

// Assumed field size used when the caller gives no `registrationCount` — big
// enough that every preset (including GROUPS_TO_KO, which needs an evenly
// divisible field) has a valid suggestion, matching a typical club event.
const DEFAULT_REGISTRATION_COUNT = 16;

/**
 * Stage names are localized by the CALLER, so this module stays pure (no
 * next-intl import). Each preset stage maps to a message key in the `stages`
 * namespace; the caller passes a translator for that namespace —
 * `useTranslations("stages")` in the builder, `getTranslations("stages")` in
 * `POST /stages/from-preset` (request locale; the MCP loopback forwards it as
 * the NEXT_LOCALE cookie). The keys live here once and the texts only in
 * messages/*.json, so there is no second copy of any name to drift.
 *
 * The German texts are exactly the names presets wrote before they were
 * localized ("Vorrunde", "Gruppenphase", "K.o.-Runde", "Platzierungsrunde"),
 * so German pipelines come out unchanged. The qualifier has its own key even
 * though it shares its texts with the wizard's starter card
 * (`wizard.starterQualifierName`): that is UI copy, this is persisted data, and
 * rewording the card must not change what a preset writes into `Stage.name`.
 */
export const PRESET_STAGE_NAME_KEYS = [
  "presetStageName.qualifier",
  "presetStageName.groups",
  "presetStageName.knockout",
  "presetStageName.placement",
] as const;

export type PresetStageNameKey = (typeof PRESET_STAGE_NAME_KEYS)[number];

/** Translator for the `stages` namespace (next-intl's `t` fits as is). */
export type PresetStageNamer = (key: PresetStageNameKey) => string;

const STAGE_NAME_KEYS: Record<PresetName, [PresetStageNameKey, PresetStageNameKey]> = {
  SWISS_TO_KO: ["presetStageName.qualifier", "presetStageName.knockout"],
  GROUPS_TO_KO: ["presetStageName.groups", "presetStageName.knockout"],
  SWISS_TO_PLACEMENT: ["presetStageName.qualifier", "presetStageName.placement"],
};

function configFor(
  system: SuggestedStage["system"],
  groupCount?: number,
): StageConfig {
  switch (system) {
    case "SWISS":
      return { pairingSystem: "SWISS" };
    case "ROUND_ROBIN":
      // `groupCount` lives in the config, not only in the draft: it is the
      // AUTHORED value a later PATCH re-validates and `groupCountFromConfig`
      // (src/lib/stages/groups.ts) reads when the `StageGroup` rows have to be
      // rebuilt. `PresetStageDraft.groupCount` stays as the convenience mirror
      // the route uses to materialize them right away.
      return {
        pairingSystem: "ROUND_ROBIN",
        ...(groupCount && groupCount > 1 ? { groupCount } : {}),
      };
    case "KNOCKOUT":
      return { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" };
    case "PLACEMENT_BRACKET":
      // BYES (not REJECT): a preset-expanded pipeline should never hard-fail
      // just because the qualifier cut didn't land on a power of two — the
      // whole point of offering a preset is a pipeline that "just works".
      return { pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" };
  }
}

/** Seeding policy for the transition out of a stage, by preset family. */
function seedingFor(preset: PresetName): TransitionRule["seeding"] {
  return preset === "GROUPS_TO_KO" ? "CROSS_GROUP_SNAKE" : "PRESERVE_RANK";
}

function transitionRuleFor(
  preset: PresetName,
  stage: SuggestedStage,
): TransitionRule {
  const seeding = seedingFor(preset);
  if (stage.groupCount && stage.groupCount > 1 && stage.advancePerGroup !== undefined) {
    return {
      kind: "TOP_K_PER_GROUP",
      k: stage.advancePerGroup,
      seeding,
      tieAtCut: "TIEBREAK",
    };
  }
  return {
    kind: "TOP_K",
    // Every non-terminal SuggestedStage in this module's presets carries
    // advanceCount (see pipeline-suggestion.ts) — the `?? 0` is defensive
    // only, never a reachable value for SWISS_TO_KO/GROUPS_TO_KO/SWISS_TO_PLACEMENT.
    k: stage.advanceCount ?? 0,
    seeding,
    tieAtCut: "TIEBREAK",
  };
}

/**
 * Expand ONE ranked suggestion (src/lib/wizard/pipeline-suggestion.ts) into
 * stage drafts.
 *
 * Exported for the wizard's pipeline builder (Phase 8): "Übernehmen" on a
 * suggestion banner must produce exactly the same stages that
 * `POST /stages/from-preset` would write for that suggestion — including the
 * per-preset seeding policy and the `nonPow2: "BYES"` choice below — so the
 * client reuses this function instead of re-deriving drafts from the
 * suggestion's `stages[]`. `expandPreset` picks a suggestion by preset name and
 * then calls exactly the same code path; the builder needs to pass a *specific*
 * split (the arbiter may pick the second-ranked one), which is the only
 * difference.
 */
export function expandSuggestion(
  suggestion: PipelineSuggestion,
  stageName: PresetStageNamer,
): PresetStageDraft[] {
  return draftsFromSuggestion(suggestion.preset, suggestion, stageName);
}

function draftsFromSuggestion(
  preset: PresetName,
  suggestion: PipelineSuggestion,
  stageName: PresetStageNamer,
): PresetStageDraft[] {
  const keys = STAGE_NAME_KEYS[preset];
  return suggestion.stages.map((stage, i) => {
    const isTerminal = i === suggestion.stages.length - 1;
    const config = configFor(stage.system, stage.groupCount);
    return {
      name: stageName(keys[i] ?? keys[keys.length - 1]),
      pairingSystem: config.pairingSystem,
      rounds: stage.rounds,
      config,
      transitionRule: isTerminal ? null : transitionRuleFor(preset, stage),
      groupCount: stage.groupCount,
    };
  });
}

/**
 * Expand a preset name into an ordered list of stage drafts, named through
 * `stageName` (see PRESET_STAGE_NAME_KEYS).
 *
 * Sizing: uses `suggestPipeline(opts.registrationCount ?? 16, { totalRounds })`
 * and picks the suggestion matching `preset`. If that field size/budget
 * doesn't admit the requested preset (e.g. GROUPS_TO_KO needs a field that
 * splits evenly into groups, or an unreachably tight round budget), falls
 * back to the unconstrained default-sized suggestion — `from-preset` never
 * fails for one of the three valid preset names.
 */
export function expandPreset(
  preset: PresetName,
  stageName: PresetStageNamer,
  opts: ExpandPresetOptions = {},
): PresetStageDraft[] {
  const registrationCount = opts.registrationCount ?? DEFAULT_REGISTRATION_COUNT;
  const suggestOpts = opts.totalRounds !== undefined ? { totalRounds: opts.totalRounds } : {};

  let match = suggestPipeline(registrationCount, suggestOpts).find((s) => s.preset === preset);

  if (!match) {
    // Unconstrained, default-sized fallback — DEFAULT_REGISTRATION_COUNT (16)
    // is divisible by both 2 and 4 groups of even size, so every preset has a
    // suggestion here regardless of what the caller asked for.
    match = suggestPipeline(DEFAULT_REGISTRATION_COUNT).find((s) => s.preset === preset);
  }

  if (!match) {
    // Defensive only — not reachable given DEFAULT_REGISTRATION_COUNT above.
    throw new Error(`expandPreset: no suggestion available for preset ${preset}`);
  }

  return draftsFromSuggestion(preset, match, stageName);
}
