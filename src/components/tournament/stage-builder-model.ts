/**
 * Pure model behind the multi-stage pipeline builder (`stage-builder.tsx`,
 * docs/plans/multi-stage-pipeline.md §UI "Wizard" + §Suggestion assistant).
 *
 * Everything that is a *decision* — what a new card looks like, what a reorder
 * does to the transition rules, which suggestion maps to which stages, in which
 * order the stage API has to be called, how a server rejection maps back onto a
 * card — lives here rather than in the component, for two reasons:
 *
 * 1. This repo has no DOM test environment (no jsdom/@testing-library — see
 *    `__tests__/convert-type-button.test.ts`), so component state transitions
 *    are only testable when they are plain functions over plain data.
 * 2. The builder must agree with the server *exactly*. `validatePipeline`
 *    (src/lib/validations/stage.ts) and `expandPreset`/`expandSuggestion`
 *    (src/lib/stages/presets.ts) are imported and run unchanged here — the
 *    client mirrors nothing, it runs the same code.
 */

import { arrayMove } from "@dnd-kit/sortable";
import type { TournamentType } from "@/generated/prisma/client";
import {
  expandPreset,
  expandSuggestion,
  type PresetName,
  type PresetStageDraft,
  type PresetStageNamer,
} from "@/lib/stages/presets";
import type { PipelineSuggestion } from "@/lib/wizard/pipeline-suggestion";
import { isBracketSystem, isSystem } from "@/lib/tournament-types";
import { apiFetch } from "@/lib/client/api-fetch";
import {
  validatePipeline,
  type PipelineIssue,
  type PipelineStageInput,
  type StageConfig,
  type TransitionRule,
} from "@/lib/validations/stage";

// ─── Systems the builder offers ───────────────────────────────────────────

/**
 * Stage systems the v1 builder offers. `WAM` is excluded on purpose: it is
 * only ever stage 0 of a WAM tournament (the tournament's type, with its
 * group draw), which a knockout / placement stage may follow
 * (`validatePipeline`, `wamNotAllowed`); and `PLACEMENT_BRACKET` has no team counterpart in v1 (plan
 * §Architecture decisions 7).
 */
export const INDIVIDUAL_BUILDER_SYSTEMS = [
  "SWISS",
  "ROUND_ROBIN",
  "KNOCKOUT",
  "PLACEMENT_BRACKET",
] as const;

export const TEAM_BUILDER_SYSTEMS = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;

export type BuilderSystem =
  | (typeof INDIVIDUAL_BUILDER_SYSTEMS)[number]
  | (typeof TEAM_BUILDER_SYSTEMS)[number];

export function builderSystems(teamMode: boolean): readonly BuilderSystem[] {
  return teamMode ? TEAM_BUILDER_SYSTEMS : INDIVIDUAL_BUILDER_SYSTEMS;
}

/**
 * `Tournament.type` stays equal to stage 0's system (plan §Architecture
 * decisions 1), and `PLACEMENT_BRACKET` has no `TournamentType` counterpart —
 * so it can never be the FIRST stage of a pipeline authored through the wizard.
 * (The stage API would also refuse it: the implicit stage 0 created with the
 * tournament carries the tournament's type, and PATCH rejects a system swap
 * with `stageSystemImmutable`.)
 */
export function tournamentTypeForFirstStage(system: BuilderSystem): TournamentType | null {
  return isSystem(system, "PLACEMENT_BRACKET") ? null : (system as TournamentType);
}

/** Team half of a system pair (SWISS→SWISS_TEAM, …); PLACEMENT_BRACKET has none. */
export function toTeamSystem(system: BuilderSystem): BuilderSystem | null {
  switch (system) {
    case "SWISS":
    case "SWISS_TEAM":
      return "SWISS_TEAM";
    case "ROUND_ROBIN":
    case "RR_TEAM":
      return "RR_TEAM";
    case "KNOCKOUT":
    case "KNOCKOUT_TEAM":
      return "KNOCKOUT_TEAM";
    case "PLACEMENT_BRACKET":
      return null;
  }
}

/** Individual half of a system pair (SWISS_TEAM→SWISS, …). */
export function toIndividualSystem(system: BuilderSystem): BuilderSystem {
  switch (system) {
    case "SWISS":
    case "SWISS_TEAM":
      return "SWISS";
    case "ROUND_ROBIN":
    case "RR_TEAM":
      return "ROUND_ROBIN";
    case "KNOCKOUT":
    case "KNOCKOUT_TEAM":
      return "KNOCKOUT";
    case "PLACEMENT_BRACKET":
      return "PLACEMENT_BRACKET";
  }
}

/** True when every draft's system already belongs to the requested mode. */
export function draftsMatchMode(drafts: StageDraft[], teamMode: boolean): boolean {
  return drafts.every((draft) =>
    builderSystems(teamMode).includes(systemOf(draft)),
  );
}

/**
 * Re-home an authored pipeline onto the other side of the individual/team split
 * (M2).
 *
 * The arbiter can leave the multi-stage path (picking a plain type), switch
 * between an individual and a team type, and come back. The drafts survive that
 * round trip, and until now they survived it UNCHANGED — a `SWISS → KNOCKOUT`
 * pipeline shown in a team builder whose system dropdown offers only team
 * systems, which submits `Tournament.type: "SWISS"` for a team event and cannot
 * be repaired without deleting every card.
 *
 * Conversion is the same mapping `draftsFromPreset` already applies to a preset
 * in team mode, including the placement-bracket special case: v1 team pipelines
 * cannot hold one (`teamPlacementNotSupported`), so it becomes the closest
 * decisive stage that exists, a team knockout. Round counts, names, cut sizes and
 * seeding all survive; only the systems move.
 */
export function convertDraftsToMode(
  drafts: StageDraft[],
  teamMode: boolean,
): { drafts: StageDraft[]; changed: boolean } {
  if (draftsMatchMode(drafts, teamMode)) return { drafts, changed: false };

  const converted = drafts.map((draft) => {
    const system = systemOf(draft);
    const target = teamMode
      ? (toTeamSystem(system) ?? "KNOCKOUT_TEAM")
      : toIndividualSystem(system);
    if (target === system) return draft;
    // The config's other fields (bracketFormat, groupCount, nonPow2 …) belong to
    // the system that is going away, so the target's defaults are the only shape
    // `stageConfigSchema` (strict) accepts.
    return {
      ...draft,
      config: defaultConfigFor(target),
      rounds: roundsAreDerived(target) ? 0 : draft.rounds,
    };
  });

  return { drafts: normalizePipeline(converted), changed: true };
}

/** Bracket stages derive their length from the entry size; the rest are authored. */
export function roundsAreDerived(system: BuilderSystem): boolean {
  return isBracketSystem(system);
}

// ─── Drafts ───────────────────────────────────────────────────────────────

/**
 * One authored stage. `key` is a client-only identity for React lists and
 * dnd-kit (`Stage.id` does not exist yet — the pipeline is submitted after the
 * tournament is created); everything else is exactly the `POST /stages` payload.
 */
export interface StageDraft {
  key: string;
  name: string;
  rounds: number;
  config: StageConfig;
  transitionRule: TransitionRule | null;
}

/** Upper bound on authored stages — a sanity cap, not a domain rule. */
export const MAX_BUILDER_STAGES = 8;

/** Default cut size — 4 qualifiers is a semifinal-sized bracket and a power of two. */
export const DEFAULT_CUT_SIZE = 4;

let keyCounter = 0;
/** Monotonic client-side key. Not an id — never sent to the server. */
export function nextDraftKey(): string {
  keyCounter += 1;
  return `stage-${keyCounter}`;
}

export function defaultConfigFor(system: BuilderSystem): StageConfig {
  switch (system) {
    case "SWISS":
      return { pairingSystem: "SWISS" };
    case "SWISS_TEAM":
      return { pairingSystem: "SWISS_TEAM" };
    case "ROUND_ROBIN":
      return { pairingSystem: "ROUND_ROBIN" };
    case "RR_TEAM":
      return { pairingSystem: "RR_TEAM" };
    case "KNOCKOUT":
      return { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" };
    case "KNOCKOUT_TEAM":
      return { pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "SINGLE_ELIMINATION" };
    case "PLACEMENT_BRACKET":
      // BYES, like `expandPreset`: a hand-built pipeline should not hard-fail
      // just because the cut didn't land on a power of two.
      return { pairingSystem: "PLACEMENT_BRACKET", nonPow2: "BYES" };
  }
}

export function systemOf(draft: StageDraft): BuilderSystem {
  return draft.config.pairingSystem as BuilderSystem;
}

/** Authored group count of a stage config (0 when the system cannot be grouped). */
export function groupCountOf(config: StageConfig): number {
  // `case` labels narrow the StageConfig union so `groupCount` is readable.
  switch (config.pairingSystem) {
    case "SWISS":
    case "ROUND_ROBIN":
    case "RR_TEAM":
      return config.groupCount ?? 0;
    default:
      return 0;
  }
}

/** Authored `nonPow2` of a stage config (undefined for every non-placement system). */
function nonPow2Of(
  config: StageConfig,
): Extract<StageConfig, { pairingSystem: "PLACEMENT_BRACKET" }>["nonPow2"] | undefined {
  switch (config.pairingSystem) {
    case "PLACEMENT_BRACKET":
      return config.nonPow2;
    default:
      return undefined;
  }
}

/**
 * Default transition rule for a stage. `kind` follows the stage's grouping,
 * because `validatePipeline` demands exactly that (`topKPerGroupRequiresGroups`
 * / `groupedStageNeedsPerGroupCut`) — offering the arbiter a free choice would
 * only let them author a pipeline that can never validate. Seeding follows the
 * same reasoning: a grouped predecessor gets `CROSS_GROUP_SNAKE` (which
 * *requires* groups), an ungrouped one `PRESERVE_RANK`.
 */
export function defaultTransitionRule(config: StageConfig, k = DEFAULT_CUT_SIZE): TransitionRule {
  const grouped = groupCountOf(config) > 1;
  return {
    kind: grouped ? "TOP_K_PER_GROUP" : "TOP_K",
    k,
    seeding: grouped ? "CROSS_GROUP_SNAKE" : "PRESERVE_RANK",
    tieAtCut: "TIEBREAK",
  };
}

export function createStageDraft({
  system,
  name,
  rounds = 0,
}: {
  system: BuilderSystem;
  name: string;
  rounds?: number;
}): StageDraft {
  return {
    key: nextDraftKey(),
    name,
    rounds,
    config: defaultConfigFor(system),
    transitionRule: null,
  };
}

/** How many entrants a stage receives, if that is knowable from its predecessor. */
export function entrySizeOf(drafts: StageDraft[], index: number): number | undefined {
  if (index <= 0) return undefined;
  const rule = drafts[index - 1].transitionRule;
  if (!rule || rule.k === undefined) return undefined;
  if (rule.kind === "TOP_K") return rule.k;
  if (rule.kind === "TOP_K_PER_GROUP") {
    const groups = groupCountOf(drafts[index - 1].config);
    return groups > 1 ? rule.k * groups : undefined;
  }
  return undefined;
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/**
 * Planned rounds of a bracket stage — `log2` of its (bye-padded) entry size, the
 * same number `expandPreset` writes into a KO draft. 0 when the entry size is
 * unknown, which is also what `Stage.rounds = 0` means ("derived at generation
 * time", see prisma/schema.prisma).
 */
export function derivedRoundsFor(drafts: StageDraft[], index: number): number {
  const entry = entrySizeOf(drafts, index);
  if (!entry || entry < 2) return 0;
  return Math.log2(nextPowerOfTwo(entry));
}

/**
 * Bring a draft list back into a shape the API can accept, after any structural
 * edit (add / remove / reorder / system change):
 *
 * - the terminal stage carries no rule (it is legal but inert — plan §"Revised
 *   decision" — and a leftover rule would be confusing in the UI),
 * - every non-terminal stage carries one (`nonTerminalMissingTransitionRule`),
 * - a rule's `kind`/`seeding` follow its stage's grouping,
 * - bracket stages get their derived round count, so `Tournament.rounds` (the
 *   sum) stays consistent with the pipeline.
 */
export function normalizePipeline(drafts: StageDraft[]): StageDraft[] {
  const withRules = drafts.map((draft, i) => {
    const isTerminal = i === drafts.length - 1;
    if (isTerminal) {
      return draft.transitionRule === null ? draft : { ...draft, transitionRule: null };
    }
    const grouped = groupCountOf(draft.config) > 1;
    const existing = draft.transitionRule;
    if (!existing) return { ...draft, transitionRule: defaultTransitionRule(draft.config) };
    const kind: TransitionRule["kind"] = grouped ? "TOP_K_PER_GROUP" : "TOP_K";
    const seeding =
      // CROSS_GROUP_SNAKE is only valid for a grouped predecessor; anything else
      // the arbiter picked is kept.
      !grouped && existing.seeding === "CROSS_GROUP_SNAKE" ? "PRESERVE_RANK" : existing.seeding;
    return existing.kind === kind && existing.seeding === seeding
      ? draft
      : { ...draft, transitionRule: { ...existing, kind, seeding } };
  });

  return withRules.map((draft, i) => {
    if (!roundsAreDerived(systemOf(draft))) return draft;
    const rounds = derivedRoundsFor(withRules, i);
    return draft.rounds === rounds ? draft : { ...draft, rounds };
  });
}

/** dnd-kit reorder (by card key) followed by the structural normalization. */
export function reorderDrafts(
  drafts: StageDraft[],
  activeKey: string,
  overKey: string,
): StageDraft[] {
  const from = drafts.findIndex((d) => d.key === activeKey);
  const to = drafts.findIndex((d) => d.key === overKey);
  if (from < 0 || to < 0 || from === to) return drafts;
  return normalizePipeline(arrayMove(drafts, from, to));
}

export function addStageDraft(drafts: StageDraft[], draft: StageDraft): StageDraft[] {
  if (drafts.length >= MAX_BUILDER_STAGES) return drafts;
  return normalizePipeline([...drafts, draft]);
}

export function removeStageDraft(drafts: StageDraft[], key: string): StageDraft[] {
  // Never delete the last stage — the API refuses it too (`cannotDeleteLastStage`).
  if (drafts.length <= 1) return drafts;
  return normalizePipeline(drafts.filter((d) => d.key !== key));
}

/** Replace a card's system, resetting its config to that system's defaults. */
export function setStageSystem(
  drafts: StageDraft[],
  key: string,
  system: BuilderSystem,
): StageDraft[] {
  return normalizePipeline(
    drafts.map((d) =>
      d.key === key
        ? {
            ...d,
            config: defaultConfigFor(system),
            rounds: roundsAreDerived(system) ? 0 : d.rounds,
          }
        : d,
    ),
  );
}

export function updateStageDraft(
  drafts: StageDraft[],
  key: string,
  patch: Partial<Omit<StageDraft, "key">>,
): StageDraft[] {
  return normalizePipeline(drafts.map((d) => (d.key === key ? { ...d, ...patch } : d)));
}

export function updateTransitionRule(
  drafts: StageDraft[],
  key: string,
  patch: Partial<TransitionRule>,
): StageDraft[] {
  return normalizePipeline(
    drafts.map((d) =>
      d.key === key && d.transitionRule
        ? { ...d, transitionRule: { ...d.transitionRule, ...patch } }
        : d,
    ),
  );
}

/** Sum of the stages' planned rounds — what `Tournament.rounds` must become. */
export function totalPlannedRounds(drafts: StageDraft[]): number {
  return drafts.reduce((sum, d) => sum + d.rounds, 0);
}

// ─── Config patches (shared with stage-config-fields.tsx) ─────────────────

/**
 * Apply a round-robin field edit to a stage config.
 *
 * `groupCount` <= 1 must DELETE the key, not store 1 or `undefined`:
 * `stageConfigSchema` is `.strict()` with `groupCount: z.number().min(2)`, so a
 * lingering key fails server validation, and "1 group" is semantically "not a
 * grouped stage" (a single `StageGroup` row would make the grouped-ness test and
 * `topKPerGroupRequiresGroups` disagree — see the schema's comment).
 */
export function patchRoundRobinConfig(
  config: Extract<StageConfig, { pairingSystem: "ROUND_ROBIN" | "RR_TEAM" }>,
  patch: { groupCount?: number; doubleRound?: boolean },
): StageConfig {
  const next = { ...config, ...patch };
  if (next.groupCount === undefined || next.groupCount <= 1) delete next.groupCount;
  return next;
}

/**
 * Apply a knockout field edit to a stage config. `grandFinalMode` only applies to
 * DOUBLE_ELIMINATION (`knockoutStageConfigSchema.superRefine`), so switching back
 * to single elimination has to drop it rather than leave a value the API rejects.
 */
export function patchKnockoutConfig(
  config: Extract<StageConfig, { pairingSystem: "KNOCKOUT" }>,
  patch: {
    bracketFormat?: "SINGLE_ELIMINATION" | "DOUBLE_ELIMINATION";
    thirdPlaceMatch?: boolean;
    grandFinalMode?: "SINGLE_FINAL" | "BRACKET_RESET";
  },
): StageConfig {
  const next = { ...config, ...patch };
  if (next.bracketFormat !== "DOUBLE_ELIMINATION") delete next.grandFinalMode;
  // A single-elimination bracket has no grand final; a double-elimination one has
  // no third-place match (its bracket already decides third).
  if (next.bracketFormat === "DOUBLE_ELIMINATION") delete next.thirdPlaceMatch;
  return next;
}

// ─── Validation ───────────────────────────────────────────────────────────

/**
 * A pipeline problem to render on a card. `namespace` disambiguates the two
 * sources: `stagesApi` keys come from `validatePipeline` (the very same function
 * the API runs, so the arbiter reads the same sentence they'd get from the
 * server), `stages` keys are the builder's own extra checks under
 * `stages.validation.*`.
 */
export interface BuilderIssue extends PipelineIssue {
  namespace: "stagesApi" | "stages";
  /**
   * The draft's stable client key (M5). Set only on SERVER issues, which outlive
   * the render that produced them: `path[0]` is a list POSITION, and a card
   * dragged to a new position after a failed submit would inherit the previous
   * occupant's error while the card that actually failed shows none. Live
   * (`pipelineIssues`) issues are recomputed every render, so position is a
   * perfectly good identity for them and they leave this undefined.
   */
  stageKey?: string;
}

export function draftsToPipelineInputs(drafts: StageDraft[]): PipelineStageInput[] {
  return drafts.map((draft, index) => ({
    index,
    pairingSystem: draft.config.pairingSystem,
    transitionRule: draft.transitionRule,
    groupCount: groupCountOf(draft.config),
    nonPow2: nonPow2Of(draft.config),
  }));
}

/**
 * Live validation for the builder: `validatePipeline` verbatim, plus the checks
 * that only exist at authoring time (an empty name, a non-bracket stage with
 * zero rounds, a first stage with no `TournamentType`, the stage cap). Those
 * cannot live in `validatePipeline`: it validates a *persisted* pipeline, where
 * names/rounds are separate columns already constrained by `stageCreateSchema`.
 */
export function pipelineIssues(drafts: StageDraft[]): BuilderIssue[] {
  const issues: BuilderIssue[] = validatePipeline(draftsToPipelineInputs(drafts)).map((i) => ({
    ...i,
    namespace: "stagesApi" as const,
  }));

  if (drafts.length > MAX_BUILDER_STAGES) {
    issues.push({ path: [], messageKey: "validation.tooManyStages", namespace: "stages" });
  }

  drafts.forEach((draft, index) => {
    if (draft.name.trim().length === 0) {
      issues.push({
        path: [index, "name"],
        messageKey: "validation.nameRequired",
        namespace: "stages",
      });
    }
    if (!roundsAreDerived(systemOf(draft)) && draft.rounds < 1) {
      issues.push({
        path: [index, "rounds"],
        messageKey: "validation.roundsRequired",
        namespace: "stages",
      });
    }
    if (index === 0 && tournamentTypeForFirstStage(systemOf(draft)) === null) {
      issues.push({
        path: [index, "pairingSystem"],
        messageKey: "validation.firstStageSystemNotAllowed",
        namespace: "stages",
      });
    }
  });

  return issues;
}

/**
 * Issues attached to one card, for inline rendering.
 *
 * A keyed (server) issue matches on the draft's stable client key; everything
 * else matches on list position, which is what live validation produces.
 */
export function issuesForStage(
  issues: BuilderIssue[],
  index: number,
  stageKey?: string,
): BuilderIssue[] {
  return issues.filter((issue) =>
    issue.stageKey !== undefined
      ? issue.stageKey === stageKey
      : issue.path[0] === index,
  );
}

/**
 * Stamp server issues with the stable key of the card they were raised for (M5),
 * resolving `path[0]` against the draft list AS IT WAS WHEN THE REQUEST WAS SENT.
 * An index the list no longer has is dropped rather than left to land on a
 * stranger's card.
 */
export function keyServerIssues(
  issues: BuilderIssue[],
  drafts: StageDraft[],
): BuilderIssue[] {
  const keyed: BuilderIssue[] = [];
  for (const issue of issues) {
    const index = issue.path[0];
    if (typeof index !== "number") {
      // A pipeline-level issue belongs to no card; it renders in the summary list.
      keyed.push(issue);
      continue;
    }
    const draft = drafts[index];
    if (!draft) continue;
    keyed.push({ ...issue, stageKey: draft.key });
  }
  return keyed;
}

/**
 * Drop the server issues raised for one card — called the moment that card is
 * edited, because the arbiter has just addressed (or at least invalidated) the
 * complaint and a stale server error next to a changed field is a lie. Untouched
 * cards keep theirs.
 */
export function clearServerIssuesForStage(
  issues: BuilderIssue[],
  stageKey: string,
): BuilderIssue[] {
  return issues.filter((issue) => issue.stageKey !== stageKey);
}

/** Issues that belong to the pipeline as a whole, not to a single card. */
export function pipelineLevelIssues(issues: BuilderIssue[]): BuilderIssue[] {
  return issues.filter((i) => typeof i.path[0] !== "number");
}

// ─── Presets + suggestions ────────────────────────────────────────────────

/** Name resolver so the UI can supply localized stage names. */
export type StageNameResolver = (args: {
  index: number;
  system: BuilderSystem;
  fallback: string;
}) => string;

function draftsFromPresetStages(
  presetDrafts: PresetStageDraft[],
  opts: { teamMode?: boolean; nameFor?: StageNameResolver } = {},
): StageDraft[] {
  const drafts = presetDrafts.map((d, index) => {
    let config = d.config;
    if (opts.teamMode) {
      const teamSystem = toTeamSystem(config.pairingSystem as BuilderSystem);
      // A team pipeline cannot contain a placement bracket (v1); such a stage
      // becomes a team knockout, which is the closest decisive stage that exists.
      config = teamSystem
        ? ({ ...config, pairingSystem: teamSystem } as StageConfig)
        : { pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "SINGLE_ELIMINATION" };
    }
    const system = config.pairingSystem as BuilderSystem;
    return {
      key: nextDraftKey(),
      name: opts.nameFor
        ? opts.nameFor({ index, system, fallback: d.name })
        : d.name,
      rounds: d.rounds,
      config,
      transitionRule: d.transitionRule,
    };
  });
  return normalizePipeline(drafts);
}

/**
 * Preset card → builder cards, expanded CLIENT-side through the very function
 * `POST /stages/from-preset` uses, so the builder shows exactly what the server
 * would have written.
 */
export function draftsFromPreset(
  preset: PresetName,
  opts: {
    registrationCount?: number;
    totalRounds?: number;
    teamMode?: boolean;
    /** `useTranslations("stages")` — names the stages in the arbiter's locale. */
    stageName: PresetStageNamer;
    nameFor?: StageNameResolver;
  },
): StageDraft[] {
  return draftsFromPresetStages(
    expandPreset(preset, opts.stageName, {
      registrationCount: opts.registrationCount,
      totalRounds: opts.totalRounds,
    }),
    opts,
  );
}

/** "Übernehmen" on a suggestion banner. */
export function draftsFromSuggestion(
  suggestion: PipelineSuggestion,
  opts: { teamMode?: boolean; stageName: PresetStageNamer; nameFor?: StageNameResolver },
): StageDraft[] {
  return draftsFromPresetStages(expandSuggestion(suggestion, opts.stageName), opts);
}

/**
 * `PipelineSuggestion.rationaleKey` → an i18n key that a JSON bundle can hold.
 *
 * The pure function emits `suggestion.swissToKo` for the unbudgeted case and
 * `suggestion.swissToKo.withBudget` for the budgeted one. Those two cannot
 * coexist in a message bundle — the second needs `swissToKo` to be an object,
 * the first needs it to be a string — so the `.withBudget` suffix is flattened
 * into the key name here. The pure function (and its committed tests) stay
 * untouched.
 */
export function rationaleMessageKey(rationaleKey: string): string {
  return rationaleKey.replace(/\.withBudget$/, "WithBudget");
}

/**
 * Suggestions to offer for a field size / round budget. Team pipelines drop
 * SWISS_TO_PLACEMENT: v1 placement brackets are individual-only
 * (`teamPlacementNotSupported`), so suggesting one would be a dead end.
 */
export function suggestionsFor(
  suggestions: PipelineSuggestion[],
  teamMode: boolean,
): PipelineSuggestion[] {
  return teamMode ? suggestions.filter((s) => s.preset !== "SWISS_TO_PLACEMENT") : suggestions;
}

// ─── Submit ───────────────────────────────────────────────────────────────

/** `POST`/`PATCH /stages` request body for one draft. */
export function stagePayload(draft: StageDraft): {
  name: string;
  rounds: number;
  config: StageConfig;
  transitionRule: TransitionRule | null;
} {
  return {
    name: draft.name.trim(),
    rounds: draft.rounds,
    config: draft.config,
    transitionRule: draft.transitionRule,
  };
}

export interface StageApiDetail {
  path?: (string | number)[];
  messageKey?: string;
  message?: string;
}

/**
 * `{ error, details }` from a stage route → card issues.
 *
 * `validatePipeline` failures come back with `messageKey` and a path whose first
 * element is the *stage index*, which is exactly the builder's card position, so
 * they are re-attached verbatim. A raw Zod issue (no `messageKey`, path relative
 * to the request body) is attributed to the stage the request was about.
 */
export function mapApiDetailsToIssues(
  details: unknown,
  requestStageIndex: number,
): BuilderIssue[] {
  if (!Array.isArray(details)) return [];
  return details.map((detail: StageApiDetail) => {
    if (typeof detail?.messageKey === "string") {
      return {
        path: Array.isArray(detail.path) ? detail.path : [requestStageIndex],
        messageKey: detail.messageKey,
        namespace: "stagesApi" as const,
      };
    }
    return {
      path: [requestStageIndex, ...(Array.isArray(detail?.path) ? detail.path : [])],
      messageKey: "validation.serverRejected",
      namespace: "stages" as const,
    };
  });
}

export interface StageSubmitResult {
  ok: boolean;
  /** Per-card issues to render (server-side validation failures). */
  issues: BuilderIssue[];
  /** Set when the failure is not field-attributable (network, 500, 409 lock). */
  errorMessage?: string;
  /**
   * Bare key in the `stages` i18n namespace for a failure the CLIENT detected, so
   * the caller can translate it. Distinct from `errorMessage`, which is the
   * server's own already-localized sentence.
   */
  errorMessageKey?: string;
  /** `method path` of every request made, in order — pinned by tests. */
  calls: string[];
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Persist an authored pipeline onto a freshly created tournament.
 *
 * Call sequence (the least-call one the API allows — verified against
 * src/app/api/tournaments/[id]/stages/**):
 *
 *   GET   /api/tournaments/:id/stages          → the implicit stage 0
 *   PATCH /api/tournaments/:id/stages/:stage0  → stage 0 becomes draft 0
 *   POST  /api/tournaments/:id/stages          → draft 1 … n-1, in order
 *
 * Why not n POSTs: `POST /api/tournaments` already creates one Stage for every
 * tournament (`ensureImplicitStage`, stamped with the tournament's type), and
 * `DELETE` refuses to remove the last stage — so stage 0 must be PATCHed, not
 * replaced. Its `pairingSystem` already matches draft 0 because the wizard
 * derives `Tournament.type` from draft 0's system (PATCH would otherwise 400
 * with `stageSystemImmutable`).
 *
 * Why each POST carries its own `transitionRule` instead of a second PATCH pass:
 * a rule on the *current* terminal stage is legal (plan §"Revised decision"), so
 * appending stage i with its rule already set validates at every step, while the
 * predecessor's `nonTerminalMissingTransitionRule` is satisfied the moment its
 * successor exists. That makes the whole pipeline n+1 writes instead of 2n-1.
 *
 * **Resumable (M1).** The tournament already exists when this runs, so a failure
 * half-way through leaves a real, partially-authored pipeline behind. Pressing
 * "create" again must finish THAT pipeline, not start a second tournament and
 * not append duplicate stages, so the sequence is idempotent:
 *
 *  - the `GET` this already made is the resume point — every stage it reports is
 *    a stage a previous attempt created;
 *  - `PATCH` of stage 0 is idempotent by construction (same body, same target);
 *  - a `POST` is only issued for a draft whose stage does not exist yet.
 *
 * `existing` shorter than the drafts is the resumable case. Anything else — no
 * stages at all, or MORE stages than drafts — means the pipeline on the server is
 * not the one being authored here (someone else edited it, or the arbiter removed
 * cards between attempts), and interleaving writes into it would produce a
 * pipeline nobody designed. That refuses with `errorMessageKey`.
 */
export async function submitStagePipeline({
  tournamentId,
  drafts,
  fetchImpl,
}: {
  tournamentId: string;
  drafts: StageDraft[];
  fetchImpl?: FetchLike;
}): Promise<StageSubmitResult> {
  // The seam's default stays a raw call: tests inject `fetchImpl`, and apiFetch
  // forwards exactly the (url[, init]) a hand-written call would pass.
  // eslint-disable-next-line client-api/no-raw-fetch -- default of the injected fetchImpl seam
  const doFetch: FetchLike = fetchImpl ?? ((input, init) => fetch(input, init));
  const base = `/api/tournaments/${tournamentId}/stages`;
  const calls: string[] = [];

  // Error bodies are read leniently (a non-JSON body counts as `{}`).
  calls.push(`GET ${base}`);
  const list = await apiFetch<{ stages?: { id: string; index: number }[] }>(base, { fetchImpl: doFetch });
  if (!list.ok) {
    return { ok: false, issues: [], errorMessage: list.error, calls };
  }
  const existing = [...(list.data.stages ?? [])].sort((a, b) => a.index - b.index);
  if (existing.length < 1 || existing.length > drafts.length) {
    return {
      ok: false,
      issues: [],
      errorMessageKey: "wizard.pipelineConflict",
      calls,
    };
  }

  const [first, ...rest] = drafts;

  calls.push(`PATCH ${base}/${existing[0].id}`);
  const patch = await apiFetch(`${base}/${existing[0].id}`, {
    method: "PATCH",
    body: stagePayload(first),
    parse: "none",
    fetchImpl: doFetch,
  });
  if (!patch.ok) {
    return {
      ok: false,
      issues: mapApiDetailsToIssues(patch.details, 0),
      errorMessage: patch.error,
      calls,
    };
  }

  for (let i = 0; i < rest.length; i++) {
    // Draft `i + 1` already has a stage from an earlier attempt — appending a
    // second one would duplicate it (the stage API has no upsert).
    if (existing[i + 1]) continue;
    calls.push(`POST ${base}`);
    const created = await apiFetch(base, {
      method: "POST",
      body: stagePayload(rest[i]),
      parse: "none",
      fetchImpl: doFetch,
    });
    if (!created.ok) {
      return {
        ok: false,
        issues: mapApiDetailsToIssues(created.details, i + 1),
        errorMessage: created.error,
        calls,
      };
    }
  }

  return { ok: true, issues: [], calls };
}
