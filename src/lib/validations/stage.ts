import { SWISS_GROUP_MODES } from "@/lib/swiss-groups/assign";
import { z } from "zod";
import { isSystem, isTeamSystem } from "@/lib/tournament-types";

/**
 * Zod schemas for the multi-stage pipeline (Phase 3 — CRUD API + presets).
 * See docs/plans/multi-stage-pipeline.md §Schema / §API surface.
 *
 * `Stage.config` is untyped JSON in Prisma (see prisma/schema.prisma comment
 * on `Stage.config`) — validated here by a Zod discriminated union keyed on
 * `pairingSystem`. The discriminant is embedded *inside* the config object
 * (not just the sibling `Stage.pairingSystem` column) so the JSON blob is
 * self-describing: any code holding only a `config` value (presets, a future
 * stage-engine adapter, a debugging script) can validate/dispatch on it
 * without a second lookup, and `stageCreateSchema`/`stageUpdateSchema` derive
 * the `pairingSystem` column value FROM `config.pairingSystem` rather than
 * asking the caller to repeat it — there is exactly one source of truth, so
 * the two can never disagree.
 *
 * NOTE on legacy data: rows written by the Phase-1 backfill migration carry
 * `config = {}` (see migration.sql), which does NOT satisfy any of the
 * `.strict()` shapes below (no `pairingSystem` discriminant). That is
 * intentional — those synthetic single-stage rows predate the builder and are
 * never re-validated by the CRUD routes unless the arbiter actively edits
 * them (PATCH requires a full, valid `config` when it supplies one at all).
 */

// ─── Per-system stage config ─────────────────────────────────────────────

// SWISS / SWISS_TEAM mirror the subset of `tournamentFormSchema`
// (src/lib/validations/tournament.ts) fields that are (a) part of today's
// Swiss config surface and (b) meaningful to vary *per stage* of a pipeline
// (e.g. a Swiss qualifier might run BBP_PAIRINGS/Dutch while a later Swiss
// stage in the same pipeline — theoretically — could use JaVaFo). Field
// names are kept identical to `tournamentFormSchema` on purpose, so a future
// "seed stage-0 config from the tournament's own settings" helper can copy
// fields by name without a translation table. Deliberately excluded:
// tournament-wide policies that don't make sense to fork per stage
// (clubProtection, unratedHandling, prize/format-agnostic fields, ...).
const swissStageConfigSchema = z
  .object({
    pairingSystem: z.literal("SWISS"),
    pairingEngine: z.enum(["BBP_PAIRINGS", "JAVAFO"]).optional(),
    pairingAlgorithm: z.enum(["DUTCH", "BURSTEIN"]).optional(),
    accelerationType: z.enum(["NONE", "BAKU", "STANDARD"]).optional(),
    initialColor: z.enum(["AUTO", "WHITE", "BLACK"]).optional(),
    groupCount: z.number().int().min(2).max(26).optional(),
    groupMode: z.enum(SWISS_GROUP_MODES).optional(),
  })
  .strict();

const swissTeamStageConfigSchema = z
  .object({
    pairingSystem: z.literal("SWISS_TEAM"),
    pairingEngine: z.enum(["BBP_PAIRINGS", "JAVAFO"]).optional(),
    pairingAlgorithm: z.enum(["DUTCH", "BURSTEIN"]).optional(),
    accelerationType: z.enum(["NONE", "BAKU", "STANDARD"]).optional(),
    initialColor: z.enum(["AUTO", "WHITE", "BLACK"]).optional(),
  })
  .strict();

// `groupCount` is the AUTHORED number of round-robin groups; the matching
// `StageGroup` rows are materialized from it by the stage CRUD routes (see
// src/lib/stages/groups.ts) and are what `validatePipeline` /
// `TOP_K_PER_GROUP` count. The two round-robin systems and the individual
// Swiss accept it (src/lib/swiss-groups/: every group paired on its own).
//
// Bounds: >= 2 because one group is a plain round-robin, not a grouped stage
// (a single `StageGroup` row would make the "is this stage grouped" test and
// `topKPerGroupRequiresGroups` disagree); <= 26 so every group keeps a
// single-letter label ("Gruppe A".."Gruppe Z") and because a field capped at
// 500 entrants has no realistic use for more.
const groupCountSchema = z.number().int().min(2).max(26).optional();

const roundRobinStageConfigSchema = z
  .object({
    pairingSystem: z.literal("ROUND_ROBIN"),
    doubleRound: z.boolean().optional(),
    groupCount: groupCountSchema,
  })
  .strict();

const rrTeamStageConfigSchema = z
  .object({
    pairingSystem: z.literal("RR_TEAM"),
    doubleRound: z.boolean().optional(),
    groupCount: groupCountSchema,
  })
  .strict();

// KNOCKOUT mirrors `koBracketFormat`/`koGrandFinalMode`/`koThirdPlaceMatch`.
// `grandFinalMode` is only meaningful for DOUBLE_ELIMINATION — enforced below
// — mirroring the comment on `tournamentFormSchema.koGrandFinalMode`.
const knockoutStageConfigSchema = z
  .object({
    pairingSystem: z.literal("KNOCKOUT"),
    bracketFormat: z.enum(["SINGLE_ELIMINATION", "DOUBLE_ELIMINATION"]),
    grandFinalMode: z.enum(["SINGLE_FINAL", "BRACKET_RESET"]).optional(),
    thirdPlaceMatch: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.grandFinalMode && data.bracketFormat !== "DOUBLE_ELIMINATION") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["grandFinalMode"],
        message: "grandFinalMode only applies to DOUBLE_ELIMINATION",
      });
    }
  });

// KNOCKOUT_TEAM is single-elimination only (src/lib/knockout/CLAUDE.md,
// "KNOCKOUT_TEAM is single-elim only" — DOUBLE_ELIMINATION + KNOCKOUT_TEAM is
// refused by the tournament schema and, stored before, explained at the rounds
// API as KO_TEAM_DOUBLE_ELIMINATION, src/lib/team/system-options.ts).
// `bracketFormat` is a literal here, not an enum, so the ban is structural —
// a request asking for double-elim team KO fails schema validation before it
// ever reaches a route handler.
const knockoutTeamStageConfigSchema = z
  .object({
    pairingSystem: z.literal("KNOCKOUT_TEAM"),
    bracketFormat: z.literal("SINGLE_ELIMINATION"),
    thirdPlaceMatch: z.boolean().optional(),
  })
  .strict();

// PLACEMENT_BRACKET has no TournamentType counterpart (plan §Architecture
// decisions: "PLACEMENT_BRACKET is the reverse case"). `nonPow2` is required
// (not optional) — an authored placement stage must make an explicit choice
// about non-power-of-two fields; there is no safe implicit default.
const placementBracketStageConfigSchema = z
  .object({
    pairingSystem: z.literal("PLACEMENT_BRACKET"),
    nonPow2: z.enum(["BYES", "REJECT"]),
  })
  .strict();

// WAM: stage 0 of a WAM tournament, alone or followed by a knockout /
// placement stage (`validatePipeline`, `wamNotAllowed`; A9). It has no
// authored options — the group draw and the WAM generator own its shape —
// and the builder does not offer it.
const wamStageConfigSchema = z
  .object({
    pairingSystem: z.literal("WAM"),
  })
  .strict();

export const stageConfigSchema = z.discriminatedUnion("pairingSystem", [
  swissStageConfigSchema,
  swissTeamStageConfigSchema,
  roundRobinStageConfigSchema,
  rrTeamStageConfigSchema,
  knockoutStageConfigSchema,
  knockoutTeamStageConfigSchema,
  placementBracketStageConfigSchema,
  wamStageConfigSchema,
]);

export type StageConfig = z.infer<typeof stageConfigSchema>;

// ─── Transition rule ──────────────────────────────────────────────────────

/**
 * Mirrors the `transitionRule` shape documented in
 * docs/plans/multi-stage-pipeline.md §Schema: `{ kind, k?, seeding, tieAtCut }`
 * plus `seedingMap`, required iff `seeding === "SEEDING_MAP"` (an explicit
 * list of `[rankInExitingStage, seedInNextStage]` pairs).
 */
export const transitionRuleSchema = z
  .object({
    kind: z.enum(["TOP_K", "TOP_K_PER_GROUP", "ALL"]),
    k: z.number().int().positive().optional(),
    seeding: z.enum([
      "PRESERVE_RANK",
      "SEEDING_MAP",
      "CROSS_GROUP_SNAKE",
      "MANUAL",
    ]),
    seedingMap: z
      .array(z.tuple([z.number().int().positive(), z.number().int().positive()]))
      .optional(),
    tieAtCut: z.enum(["TIEBREAK", "PLAYOFF", "ALL_ADVANCE"]),
  })
  .strict()
  .superRefine((data, ctx) => {
    const needsK = data.kind === "TOP_K" || data.kind === "TOP_K_PER_GROUP";
    if (needsK && data.k === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["k"],
        message: "k is required for TOP_K / TOP_K_PER_GROUP",
      });
    }
    if (!needsK && data.k !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["k"],
        message: "k is only valid for TOP_K / TOP_K_PER_GROUP",
      });
    }
    if (data.seeding === "SEEDING_MAP") {
      if (!data.seedingMap || data.seedingMap.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["seedingMap"],
          message: "seedingMap is required when seeding is SEEDING_MAP",
        });
      }
    } else if (data.seedingMap !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["seedingMap"],
        message: "seedingMap is only valid when seeding is SEEDING_MAP",
      });
    }
  });

export type TransitionRule = z.infer<typeof transitionRuleSchema>;

// ─── Stage CRUD payloads ──────────────────────────────────────────────────

// Groups (StageGroup rows) are not part of this payload: in Phase 3 the only
// way a stage gets groups is via `from-preset` (see src/lib/stages/presets.ts),
// which creates the Stage and its StageGroup rows together. A dedicated
// groups sub-resource for hand-built pipelines is left to a later phase.
//
// `isPlayoff` / `parentStageId` (real Stage columns) are deliberately NOT
// part of this payload: Phase 3 authors only the linear, arbiter-built
// pipeline. Playoff mini-stage insertion (with its own parent-existence and
// "index between the two stages it separates" semantics) is Phase 6's job
// per docs/plans/multi-stage-pipeline.md §Phased PRs — Stage rows created
// here simply take the column defaults (isPlayoff=false, parentStageId=null).
export const stageCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    // Planned round count; 0 = derived (KO / placement brackets compute it
    // from the entry size once qualifiers are known — see Stage.rounds
    // comment in prisma/schema.prisma).
    rounds: z.number().int().min(0).max(9999).default(0),
    config: stageConfigSchema,
    transitionRule: transitionRuleSchema.nullable(),
  })
  .strict();

export type StageCreateInput = z.infer<typeof stageCreateSchema>;

export const stageUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    rounds: z.number().int().min(0).max(9999).optional(),
    // A full replacement, same as create — no partial merge of individual
    // config fields, so PATCH never leaves an inconsistent half-updated
    // config for a different `pairingSystem` than the stage was created with.
    config: stageConfigSchema.optional(),
    transitionRule: transitionRuleSchema.nullable().optional(),
  })
  .strict();

export type StageUpdateInput = z.infer<typeof stageUpdateSchema>;

export const stageReorderSchema = z
  .object({
    orderedStageIds: z.array(z.string().min(1)).min(1),
  })
  .strict();

export type StageReorderInput = z.infer<typeof stageReorderSchema>;

export const fromPresetSchema = z
  .object({
    preset: z.enum(["SWISS_TO_KO", "GROUPS_TO_KO", "SWISS_TO_PLACEMENT"]),
    registrationCount: z.number().int().min(1).optional(),
    totalRounds: z.number().int().min(1).max(99).optional(),
  })
  .strict();

export type FromPresetInput = z.infer<typeof fromPresetSchema>;

// ─── Wizard pipeline builder (Phase 8) ────────────────────────────────────

/**
 * One card of the wizard's pipeline builder (src/components/tournament/
 * stage-builder.tsx). Identical to `stageCreateSchema` plus the client-only
 * `key` (React list identity / dnd-kit handle — the Stage rows do not exist yet
 * when the builder runs), and with `rounds` required rather than defaulted, since
 * a card always carries a concrete number.
 *
 * It lives here, next to the schema the API enforces, so the builder's
 * React-Hook-Form resolver and the routes cannot drift apart.
 */
export const stageDraftSchema = z
  .object({
    key: z.string().min(1),
    name: z.string().trim().min(1).max(200),
    rounds: z.number().int().min(0).max(9999),
    config: stageConfigSchema,
    transitionRule: transitionRuleSchema.nullable(),
  })
  .strict();

export type StageDraftInput = z.infer<typeof stageDraftSchema>;

/**
 * The builder's whole form value. The 8-stage cap is a sanity bound on hand
 * authoring (the plan's v1 combos are 2 stages; a playoff mini-stage adds a
 * third at runtime, inserted by the server, never authored here).
 */
export const stageBuilderSchema = z
  .object({
    stages: z.array(stageDraftSchema).min(1).max(8),
  })
  .strict();

export type StageBuilderValues = z.infer<typeof stageBuilderSchema>;

// ─── Stage transition payloads (Phase 4) ──────────────────────────────────

/**
 * `POST /api/tournaments/[id]/stages/[stageId]/close`.
 *
 * `previewHash` is mandatory: the arbiter confirms a *specific* preview (see
 * `computePreviewHash` in src/lib/stages/transition.ts), and a hash that no
 * longer matches the current standings is rejected with 409 rather than
 * silently transitioning a different field than the dialog showed.
 *
 * `confirmedQualifierIds` is the manual override. It is the ONLY way past an
 * `ARBITER_MUST_RESOLVE` cut (entrants equal on score and every tiebreak), and
 * it may also be sent for a clean cut, in which case it must describe exactly
 * the computed qualifier set — the route re-validates count, membership and
 * uniqueness against the stage's own roster; nothing is trusted from the client.
 *
 * `manualSeedOverrides` reorders the qualifiers inside the next stage (e.g. to
 * honor a regulation the generic seeding can't express). Seeds must form a
 * permutation of 1..k over the qualifier set — a partial or duplicated seed list
 * is a 400, never a best-effort merge.
 */
export const stageCloseSchema = z
  .object({
    previewHash: z.string().trim().min(1).max(128),
    confirmedQualifierIds: z.array(z.string().min(1)).min(1).max(500).optional(),
    manualSeedOverrides: z
      .array(
        z
          .object({
            entrantId: z.string().min(1),
            seed: z.number().int().positive().max(500),
          })
          .strict(),
      )
      .min(1)
      .max(500)
      .optional(),
  })
  .strict();

export type StageCloseInput = z.infer<typeof stageCloseSchema>;

// ─── Cross-stage pipeline validation ──────────────────────────────────────

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && (n & (n - 1)) === 0;
}

/**
 * One pipeline validation failure. `messageKey` is a bare key in the
 * `stagesApi` i18n namespace (never a hardcoded string) so callers render it
 * via `getTranslations("stagesApi")` — see messages/en.json.
 */
export interface PipelineIssue {
  /** Path to the offending field, e.g. [stageIndex, "transitionRule", "k"]. */
  path: (string | number)[];
  messageKey: string;
}

/**
 * Minimal, DB-free facts about one stage needed to validate the pipeline as a
 * whole. `validatePipeline` is a pure function — it never queries the
 * database — so callers (the CRUD routes) supply `groupCount` /
 * `nonPow2` themselves, read from `StageGroup` counts / `Stage.config`
 * respectively. Keeping the input this flat (rather than passing raw
 * `config` JSON through) means this function doesn't have to re-derive those
 * facts from a JSON shape that can legitimately be `{}` on legacy backfilled
 * rows (see stage.ts module doc).
 */
export interface PipelineStageInput {
  /** Stage.index. Stages are sorted by this before validation. */
  index: number;
  pairingSystem: string;
  transitionRule: TransitionRule | null;
  /** Number of StageGroup rows attached to this stage (0/undefined = ungrouped). */
  groupCount?: number;
  /** Only meaningful when pairingSystem === "PLACEMENT_BRACKET". */
  nonPow2?: "BYES" | "REJECT";
}

/**
 * Validates an entire stage pipeline (docs/plans/multi-stage-pipeline.md
 * §API surface, "Validation (Zod superRefine, mirrored client-side)").
 * Pure and synchronous — no DB access — so it is reused unchanged by every
 * mutating stage route (create/update/reorder/from-preset) against a
 * candidate pipeline built by the caller, and is directly unit-testable.
 *
 * Rules implemented (in check order per stage):
 * 1. Non-empty pipeline (`pipelineEmpty`).
 * 2. WAM is stage 0 only, alone or followed by ONE KNOCKOUT or PLACEMENT_BRACKET
 *    stage as the last stage (`wamNotAllowed`, on the WAM or on a third stage;
 *    A9, the WAM knockout phase on stages). Its groups
 *    are `Player.group` labels, not authored, so the grouped-cut checks of
 *    rule 4 do not apply to it; once they are drawn (`facts.wamCutGroups`)
 *    the rule is checked against them (`groupedStageNeedsPerGroupCut` for a
 *    whole-field cut over two or more groups, `kExceedsGroup`), otherwise the
 *    stage close checks the cut.
 * 3. Every stage except the terminal (highest-index) one must have a
 *    `transitionRule` (`nonTerminalMissingTransitionRule`). The terminal stage
 *    MAY carry one: it is inert at runtime and it is the unavoidable draft state
 *    while authoring a pipeline ("set the rule on the last stage, then append
 *    the next stage"). Rejecting it made multi-stage pipelines unauthorable via
 *    CRUD — the only order that ever validated would need the rule and the new
 *    stage to appear in the same request, which the API does not offer. Runtime
 *    is guarded where it matters instead: `POST /stages/[stageId]/close` refuses
 *    a rule that points nowhere with 409 `STAGE_NO_NEXT_STAGE`, and the rounds
 *    route only treats a finished stage as "owes a transition" when a following
 *    stage actually exists.
 * 4. `TOP_K_PER_GROUP` requires the stage itself to be split into >1 groups
 *    (`topKPerGroupRequiresGroups`), and so does `seeding: CROSS_GROUP_SNAKE`
 *    (`groupsRequired`) — it interleaves the per-group tables. Conversely a
 *    grouped stage may not use a whole-stage `TOP_K`
 *    (`groupedStageNeedsPerGroupCut`).
 * 5. `k` (when present) must be >= 2 (`kTooSmall`) — a single qualifier
 *    makes the next stage meaningless — except a per-group cut over several
 *    groups, where k = 1 advances the group winners (a WAM's per-group rule
 *    counts as several groups unless its drawn groups are one).
 * 6. Adjacent stages cannot mix team and individual systems
 *    (`teamIndividualMixForbidden`) — SWISS_TEAM -> KNOCKOUT_TEAM is fine,
 *    SWISS -> KNOCKOUT_TEAM is not. A team stage feeding a PLACEMENT_BRACKET is
 *    additionally reported as `teamPlacementNotSupported` (v1 placement brackets
 *    are individual-only, plan §Architecture decisions 7).
 * 7. A stage's entry size (the incoming `k`, or `k * groupCount` for
 *    `TOP_K_PER_GROUP`) must be a power of two when it feeds a
 *    PLACEMENT_BRACKET stage configured `nonPow2: "REJECT"`
 *    (`entryNotPowerOfTwo`) — unless the feeding rule's `tieAtCut` is
 *    `ALL_ADVANCE`, whose field is known only at the close. A KNOCKOUT /
 *    KNOCKOUT_TEAM stage takes any field: its generators pad it to the next
 *    power of two with byes for the top seeds (`standardBracketSeeding`), in
 *    single and double elimination. Entry size for `kind: "ALL"` is
 *    unknowable without a live roster, so it is not checked here.
 */
/** The stages a WAM stage may feed: a knockout or a placement bracket (individual). */
const WAM_FOLLOWERS = ["KNOCKOUT", "PLACEMENT_BRACKET"] as const;

/**
 * What a stage route knows beyond the pipeline itself (review finding 2(a)
 * of the WAM knockout on stages): the facts a rule can be checked against at
 * authoring.
 */
export interface PipelineFacts {
  /**
   * A WAM's drawn groups: the active players of each cut group, in group
   * order (`loadWamCutGroups`, src/lib/wam/cut-groups.ts). Empty or absent:
   * not drawn yet, nothing to check (the close checks then).
   */
  wamCutGroups?: readonly number[];
}

export function validatePipeline(stages: PipelineStageInput[], facts: PipelineFacts = {}): PipelineIssue[] {
  const issues: PipelineIssue[] = [];

  if (stages.length === 0) {
    issues.push({ path: [], messageKey: "pipelineEmpty" });
    return issues;
  }

  const sorted = [...stages].sort((a, b) => a.index - b.index);

  sorted.forEach((stage, i) => {
    const isTerminal = i === sorted.length - 1;
    const rule = stage.transitionRule;
    const wam = isSystem(stage.pairingSystem, "WAM");

    // WAM is stage 0 only — alone (a WAM tournament's own stage) or followed by
    // the bracket its group standings seed (A9: the WAM knockout phase on
    // stages). Its groups are the `Player.group` labels the group draw writes
    // later, not authored StageGroup rows.
    if (wam && (i > 0 || (!isTerminal && !WAM_FOLLOWERS.some((s) => isSystem(sorted[i + 1].pairingSystem, s))))) {
      issues.push({ path: [stage.index, "pairingSystem"], messageKey: "wamNotAllowed" });
    }
    // …and that bracket is the last stage (review finding 7): the runtime that
    // seeds a bracket from WAM groups and ranks the non-qualifiers by group
    // place is proven for WAM + one bracket stage only.
    if (i === 2 && isSystem(sorted[0].pairingSystem, "WAM")) {
      issues.push({ path: [stage.index, "pairingSystem"], messageKey: "wamNotAllowed" });
    }

    if (isTerminal) {
      // A rule on the terminal stage is allowed and inert — see rule 3 above.
      // Nothing further to check: every remaining rule relates a stage to the
      // one that follows it, and there is none.
      return;
    }

    if (rule === null) {
      issues.push({
        path: [stage.index, "transitionRule"],
        messageKey: "nonTerminalMissingTransitionRule",
      });
      return;
    }

    const grouped = Boolean(stage.groupCount && stage.groupCount > 1);

    // A WAM's group count is unknown until its groups are drawn: a per-group
    // cut (several groups) or a whole-field one (a single group) is checked
    // when the stage closes (GROUPS_REQUIRED / PER_GROUP_CUT_REQUIRED).
    if (rule.kind === "TOP_K_PER_GROUP" && !grouped && !wam) {
      issues.push({
        path: [stage.index, "transitionRule", "kind"],
        messageKey: "topKPerGroupRequiresGroups",
      });
    }

    // …and the mirror image: a grouped stage is ranked per group, so a whole-stage
    // TOP_K would slice the concatenated per-group tables and silently advance the
    // first group's top k alone.
    if (rule.kind === "TOP_K" && grouped && !wam) {
      issues.push({
        path: [stage.index, "transitionRule", "kind"],
        messageKey: "groupedStageNeedsPerGroupCut",
      });
    }

    // Cross-group seeding interleaves the group tables, so it needs groups just
    // as much as a per-group cut does. Caught at authoring time rather than as a
    // runtime GROUPS_REQUIRED when the arbiter closes the stage.
    if (rule.seeding === "CROSS_GROUP_SNAKE" && !grouped && !wam) {
      issues.push({
        path: [stage.index, "transitionRule", "seeding"],
        messageKey: "groupsRequired",
      });
    }

    // A WAM whose groups are drawn: its rule is checked against them as the
    // close will cut (review finding 2(a)). Two or more groups — the cut is
    // per group, K at most the smallest group's active players; one group —
    // one table (a per-group rule is its plain top K), K at most its players.
    const cutGroups = wam ? (facts.wamCutGroups ?? []) : [];
    if (cutGroups.length >= 2 && rule.kind === "TOP_K") {
      issues.push({ path: [stage.index, "transitionRule", "kind"], messageKey: "groupedStageNeedsPerGroupCut" });
    }
    if (cutGroups.length > 0 && rule.k !== undefined && rule.k > Math.min(...cutGroups)) {
      issues.push({ path: [stage.index, "transitionRule", "k"], messageKey: "kExceedsGroup" });
    }

    // One qualifier per group is a real cut (the group winners) when there are
    // several groups (review finding 7); one qualifier of a whole field — or of
    // a WAM drawn as one group — is not.
    const perGroupOverSeveral =
      rule.kind === "TOP_K_PER_GROUP" && (wam ? cutGroups.length !== 1 : grouped);
    if (rule.k !== undefined && rule.k < (perGroupOverSeveral ? 1 : 2)) {
      issues.push({
        path: [stage.index, "transitionRule", "k"],
        messageKey: "kTooSmall",
      });
    }

    const next = sorted[i + 1];

    if (isTeamSystem(stage.pairingSystem) !== isTeamSystem(next.pairingSystem)) {
      issues.push({
        path: [next.index, "pairingSystem"],
        messageKey: "teamIndividualMixForbidden",
      });
    }

    // Team placement brackets are v2 (plan §Architecture decisions 7): the
    // bracket structure carries over unchanged, but the team match-scoring surface
    // does not. The generic mix rule above already catches SWISS_TEAM →
    // PLACEMENT_BRACKET — but only because PLACEMENT_BRACKET happens not to be a
    // team system, which is the right answer for the wrong reason. An explicit rule
    // says WHY, gives the builder the actionable message, and leaves exactly one
    // line to delete when the team variant lands.
    if (
      isSystem(next.pairingSystem, "PLACEMENT_BRACKET") &&
      isTeamSystem(stage.pairingSystem)
    ) {
      issues.push({
        path: [next.index, "pairingSystem"],
        messageKey: "teamPlacementNotSupported",
      });
    }

    const entrySize =
      rule.kind === "TOP_K"
        ? rule.k
        : rule.kind === "TOP_K_PER_GROUP" && rule.k !== undefined && stage.groupCount
          ? rule.k * stage.groupCount
          : undefined;

    // Only a placement bracket set to REJECT refuses a field that is not a
    // power of two; a knockout bracket (individual or team, single or double
    // elimination) pads it with byes (review finding 7).
    if (entrySize !== undefined && rule.tieAtCut !== "ALL_ADVANCE") {
      const feedsRejectingPlacement =
        isSystem(next.pairingSystem, "PLACEMENT_BRACKET") && next.nonPow2 === "REJECT";
      if (feedsRejectingPlacement && !isPowerOfTwo(entrySize)) {
        issues.push({
          path: [next.index, "index"],
          messageKey: "entryNotPowerOfTwo",
        });
      }
    }
  });

  return issues;
}
