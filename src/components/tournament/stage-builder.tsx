"use client";

/**
 * Multi-stage pipeline builder — the wizard's format step when the arbiter
 * chose "Mehrstufig" (docs/plans/multi-stage-pipeline.md §UI "Wizard").
 *
 * Ordered, drag-reorderable stage cards; each card carries the stage's system,
 * its planned rounds, a collapsible per-system config block (shared with the
 * classic wizard, see stage-config-fields.tsx) and — on every card except the
 * last — the transition strip that defines the cut into the next stage. The
 * terminal card is badged "Endstand".
 *
 * Three deliberate design points:
 *
 * - **Every mutation goes through `stage-builder-model.ts`.** The component
 *   never edits a draft inline; it calls a pure function and stores the result.
 *   That keeps the reorder/normalization rules (terminal stage loses its rule,
 *   a grouped stage cuts per group, bracket rounds are derived) testable without
 *   a DOM, which this repo has no environment for.
 * - **Live validation runs the server's own `validatePipeline`.** It is a pure,
 *   isomorphic-safe function, so the arbiter sees the very sentence the API would
 *   answer with, rendered from `stagesApi.*` message keys — never a re-worded
 *   client copy.
 * - **React Hook Form owns the value, Zod validates it.** `stageBuilderSchema`
 *   (src/lib/validations/stage.ts) is the same shape the stage routes accept, so
 *   an invalid card is caught before any request is made.
 */

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, ChevronRight, GripVertical, Plus, X } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { stageBuilderSchema, type StageBuilderValues } from "@/lib/validations/stage";
import type { PresetName, PresetStageNameKey } from "@/lib/stages/presets";
import { isSystem } from "@/lib/tournament-types";
import { suggestPipeline, type PipelineSuggestion } from "@/lib/wizard/pipeline-suggestion";
import { StageConfigFields } from "./stage-config-fields";
import {
  MAX_BUILDER_STAGES,
  addStageDraft,
  builderSystems,
  clearServerIssuesForStage,
  createStageDraft,
  draftsFromPreset,
  draftsFromSuggestion,
  entrySizeOf,
  groupCountOf,
  issuesForStage,
  pipelineIssues,
  pipelineLevelIssues,
  rationaleMessageKey,
  removeStageDraft,
  reorderDrafts,
  roundsAreDerived,
  setStageSystem,
  suggestionsFor,
  systemOf,
  updateStageDraft,
  updateTransitionRule,
  type BuilderIssue,
  type BuilderSystem,
  type StageDraft,
} from "./stage-builder-model";

const PRESETS: PresetName[] = ["SWISS_TO_KO", "GROUPS_TO_KO", "SWISS_TO_PLACEMENT"];

/** i18n sub-key per preset (message bundles are camelCase, the enum is not). */
const PRESET_KEY: Record<PresetName, string> = {
  SWISS_TO_KO: "swissToKo",
  GROUPS_TO_KO: "groupsToKo",
  SWISS_TO_PLACEMENT: "swissToPlacement",
};

const SEEDING_OPTIONS = ["PRESERVE_RANK", "CROSS_GROUP_SNAKE", "SEEDING_MAP", "MANUAL"] as const;
const TIE_OPTIONS = ["TIEBREAK", "PLAYOFF", "ALL_ADVANCE"] as const;

/** The three transition-strip controls, as an edit patch. */
export type TransitionStripPatch = {
  k?: number;
  seeding?: (typeof SEEDING_OPTIONS)[number];
  tieAtCut?: (typeof TIE_OPTIONS)[number];
};

function help(text: string) {
  return (
    <small style={{ color: "var(--bg-muted)", fontSize: "0.6875rem", marginTop: 4 }}>{text}</small>
  );
}

/**
 * Label for a stage system. The six systems that are also `TournamentType`s
 * reuse the existing `tournamentType.*` labels (one translation, one wording);
 * `PLACEMENT_BRACKET` has no counterpart and gets its own key.
 */
export function useSystemLabel(): (system: BuilderSystem) => string {
  const tType = useTranslations("tournamentType");
  const tStages = useTranslations("stages");
  return (system) =>
    isSystem(system, "PLACEMENT_BRACKET")
      ? tStages("system.PLACEMENT_BRACKET")
      : tType(system);
}

/** Renders one issue's sentence from its (namespaced) message key. */
export function useIssueMessage(): (issue: BuilderIssue) => string {
  const tApi = useTranslations("stagesApi");
  const tStages = useTranslations("stages");
  return (issue) =>
    issue.namespace === "stagesApi" ? tApi(issue.messageKey) : tStages(issue.messageKey);
}

function IssueList({ issues }: { issues: BuilderIssue[] }) {
  const t = useTranslations("stages");
  const message = useIssueMessage();
  if (issues.length === 0) return null;
  return (
    <div role="alert" style={{ marginTop: 8 }}>
      <p style={{ fontSize: "0.75rem", color: "var(--bg-err)", marginBottom: 2 }}>
        {t("builder.issuesTitle")}
      </p>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {issues.map((issue, i) => (
          <li key={`${issue.messageKey}-${i}`} style={{ fontSize: "0.75rem", color: "var(--bg-err)" }}>
            {message(issue)}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ─── Transition strip ─────────────────────────────────────────────────────

export function StageTransitionStrip({
  draft,
  grouped,
  idPrefix,
  onChange,
}: {
  draft: StageDraft;
  grouped: boolean;
  idPrefix: string;
  onChange: (patch: TransitionStripPatch) => void;
}) {
  const t = useTranslations("stages");
  const rule = draft.transitionRule;
  if (!rule) return null;

  return (
    <div
      style={{
        borderTop: "1px solid var(--bg-rule)",
        marginTop: 10,
        paddingTop: 10,
        display: "flex",
        flexWrap: "wrap",
        gap: 12,
        alignItems: "flex-end",
      }}
    >
      <div className="bg-field" style={{ marginBottom: 0 }}>
        <label htmlFor={`${idPrefix}k`} className="bg-label">
          {t("transition.advanceLabel")}
        </label>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <input
            id={`${idPrefix}k`}
            type="number"
            // One per group advances the group winners (validatePipeline's kTooSmall).
            min={grouped ? 1 : 2}
            max={500}
            className="bg-input"
            style={{ maxWidth: 90 }}
            value={rule.k ?? ""}
            onChange={(e) => {
              const n = Number.parseInt(e.target.value, 10);
              onChange({ k: Number.isNaN(n) ? 0 : n });
            }}
          />
          <span style={{ fontSize: "0.75rem", color: "var(--bg-muted)" }}>
            {grouped ? t("transition.advanceSuffixPerGroup") : t("transition.advanceSuffix")}
          </span>
        </div>
      </div>

      <div className="bg-field" style={{ marginBottom: 0 }}>
        <label className="bg-label" id={`${idPrefix}seeding-label`}>
          {t("transition.seeding")}
        </label>
        <Select
          value={rule.seeding}
          onValueChange={(v) => onChange({ seeding: v as (typeof SEEDING_OPTIONS)[number] })}
          items={Object.fromEntries(
            SEEDING_OPTIONS.map((o) => [o, t(`transition.seedingOption.${o}`)]),
          )}
        >
          <SelectTrigger aria-labelledby={`${idPrefix}seeding-label`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SEEDING_OPTIONS.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`transition.seedingOption.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="bg-field" style={{ marginBottom: 0 }}>
        <label className="bg-label" id={`${idPrefix}tie-label`}>
          {t("transition.tieAtCut")}
        </label>
        <Select
          value={rule.tieAtCut}
          onValueChange={(v) => onChange({ tieAtCut: v as (typeof TIE_OPTIONS)[number] })}
          items={Object.fromEntries(TIE_OPTIONS.map((o) => [o, t(`transition.tieOption.${o}`)]))}
        >
          <SelectTrigger aria-labelledby={`${idPrefix}tie-label`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIE_OPTIONS.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`transition.tieOption.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

// ─── Stage card ───────────────────────────────────────────────────────────

export interface StageCardProps {
  draft: StageDraft;
  index: number;
  isTerminal: boolean;
  teamMode: boolean;
  /** Entrants this stage receives from the previous stage's cut, when known. */
  entrySize?: number;
  issues: BuilderIssue[];
  canRemove: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  onChange: (patch: Partial<Omit<StageDraft, "key">>) => void;
  onSystemChange: (system: BuilderSystem) => void;
  onTransitionChange: (patch: TransitionStripPatch) => void;
  onRemove: () => void;
  /** Drag handle wiring, supplied by the sortable wrapper (absent = not draggable). */
  dragHandleProps?: Record<string, unknown>;
}

/**
 * Presentational stage card — deliberately free of dnd-kit hooks (those live in
 * `SortableStageCard`) so it can be rendered on its own, which is the only way
 * this repo's test setup can exercise it.
 */
export function StageCard({
  draft,
  index,
  isTerminal,
  teamMode,
  entrySize,
  issues,
  canRemove,
  expanded,
  onToggleExpanded,
  onChange,
  onSystemChange,
  onTransitionChange,
  onRemove,
  dragHandleProps,
}: StageCardProps) {
  const t = useTranslations("stages");
  const tt = useTranslations("tournament");
  const systemLabel = useSystemLabel();
  const system = systemOf(draft);
  // `draft.key` is already "stage-<n>", so this yields ids like "stage-3-name".
  const idPrefix = `${draft.key}-`;
  const derived = roundsAreDerived(system);
  const systems = builderSystems(teamMode);

  return (
    <li
      className="bg-form-card"
      style={{ listStyle: "none", marginBottom: 10, padding: 14 }}
      aria-label={t("builder.stageLabel", { index: index + 1 })}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className="cursor-grab touch-none text-muted-foreground"
          aria-label={t("builder.dragHandle")}
          {...(dragHandleProps ?? {})}
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
        <strong style={{ fontSize: "0.8125rem" }}>{t("builder.stageLabel", { index: index + 1 })}</strong>
        {isTerminal && (
          <span className="bg-chip on" style={{ fontSize: "0.6875rem", padding: "2px 8px" }}>
            {t("builder.terminalBadge")}
          </span>
        )}
        {entrySize !== undefined && (
          <span style={{ fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
            {t("builder.entrySize", { count: entrySize })}
          </span>
        )}
        <span style={{ flex: 1 }} />
        {canRemove && (
          <button
            type="button"
            className="bg-btn ghost"
            style={{ padding: "2px 8px" }}
            aria-label={t("builder.removeStage")}
            onClick={onRemove}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="bg-grid-3" style={{ marginTop: 10 }}>
        <div className="bg-field">
          <label htmlFor={`${idPrefix}name`} className="bg-label">
            {t("builder.stageName")}
          </label>
          <input
            id={`${idPrefix}name`}
            className="bg-input"
            value={draft.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
        </div>
        <div className="bg-field">
          <label className="bg-label" id={`${idPrefix}system-label`}>
            {t("builder.system")}
          </label>
          <Select
            value={system}
            onValueChange={(v) => onSystemChange(v as BuilderSystem)}
            items={Object.fromEntries(systems.map((s) => [s, systemLabel(s)]))}
          >
            <SelectTrigger aria-labelledby={`${idPrefix}system-label`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {systems.map((option) => (
                <SelectItem key={option} value={option}>
                  {systemLabel(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="bg-field">
          {/* No `htmlFor` in the derived case: a bracket stage renders TEXT, not an
              input, and a label pointing at a non-existent control is an a11y
              violation (pinned by stage-builder-render.test.tsx's static sweep). */}
          <label
            {...(derived ? {} : { htmlFor: `${idPrefix}rounds` })}
            className="bg-label"
          >
            {tt("roundsLabel")}
          </label>
          {derived ? (
            <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)" }}>
              {t("builder.roundsDerived", { rounds: draft.rounds })}
            </p>
          ) : (
            <input
              id={`${idPrefix}rounds`}
              type="number"
              min={1}
              max={99}
              className="bg-input"
              style={{ maxWidth: 120 }}
              value={draft.rounds}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10);
                onChange({ rounds: Number.isNaN(n) ? 0 : n });
              }}
            />
          )}
        </div>
      </div>

      <button
        type="button"
        className="bg-btn ghost"
        style={{ padding: "2px 8px", fontSize: "0.75rem" }}
        aria-expanded={expanded}
        aria-controls={`${idPrefix}config`}
        onClick={onToggleExpanded}
      >
        {expanded ? (
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        )}
        {t("builder.configToggle")}
      </button>
      {expanded && (
        <div id={`${idPrefix}config`} style={{ marginTop: 10 }}>
          <StageConfigFields
            config={draft.config}
            onConfigChange={(config) => onChange({ config })}
            idPrefix={idPrefix}
          />
        </div>
      )}

      {!isTerminal && (
        <StageTransitionStrip
          draft={draft}
          grouped={groupCountOf(draft.config) > 1}
          idPrefix={idPrefix}
          onChange={onTransitionChange}
        />
      )}

      <IssueList issues={issues} />
    </li>
  );
}

/** dnd-kit wrapper: adds the sortable transform + drag handle listeners. */
function SortableStageCard(props: StageCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: props.draft.key,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
      }}
    >
      <StageCard {...props} dragHandleProps={{ ...attributes, ...listeners }} />
    </div>
  );
}

// ─── Preset picker ────────────────────────────────────────────────────────

export function PresetPicker({
  teamMode,
  onPick,
}: {
  teamMode: boolean;
  onPick: (preset: PresetName) => void;
}) {
  const t = useTranslations("stages");
  // A team pipeline cannot end in a placement bracket in v1
  // (`teamPlacementNotSupported`), so that preset is not offered at all.
  const presets = teamMode ? PRESETS.filter((p) => p !== "SWISS_TO_PLACEMENT") : PRESETS;

  return (
    <section aria-labelledby="stage-preset-title" style={{ marginBottom: 14 }}>
      <h4 id="stage-preset-title" style={{ fontSize: "0.8125rem", marginBottom: 2 }}>
        {t("preset.title")}
      </h4>
      <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginBottom: 8 }}>
        {t("preset.subtitle")}
      </p>
      <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
        {presets.map((preset) => (
          <button
            key={preset}
            type="button"
            className="bg-chip"
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: 4,
              padding: "10px 12px",
              height: "auto",
              textAlign: "left",
              whiteSpace: "normal",
            }}
            onClick={() => onPick(preset)}
          >
            <span style={{ fontWeight: 600 }}>{t(`preset.${PRESET_KEY[preset]}.name`)}</span>
            <span style={{ fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
              {t(`preset.${PRESET_KEY[preset]}.description`)}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ─── Suggestion banner ────────────────────────────────────────────────────

export function PipelineSuggestionBanner({
  teamMode,
  expectedParticipants,
  roundBudget,
  onExpectedParticipantsChange,
  onRoundBudgetChange,
  onApply,
  onDismiss,
}: {
  teamMode: boolean;
  expectedParticipants: number | "";
  roundBudget: number | "";
  onExpectedParticipantsChange: (value: number | "") => void;
  onRoundBudgetChange: (value: number | "") => void;
  onApply: (suggestion: PipelineSuggestion) => void;
  onDismiss?: () => void;
}) {
  const t = useTranslations("stages");

  const suggestions = useMemo(() => {
    if (typeof expectedParticipants !== "number") return [];
    return suggestionsFor(
      suggestPipeline(
        expectedParticipants,
        typeof roundBudget === "number" ? { totalRounds: roundBudget, teams: teamMode } : { teams: teamMode },
      ),
      teamMode,
    );
  }, [expectedParticipants, roundBudget, teamMode]);

  return (
    <section
      aria-labelledby="stage-suggestion-title"
      style={{
        border: "1px solid var(--bg-rule)",
        borderRadius: 8,
        padding: 12,
        marginBottom: 14,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <h4 id="stage-suggestion-title" style={{ fontSize: "0.8125rem", margin: 0 }}>
          {t("suggestion.title")}
        </h4>
        <span style={{ flex: 1 }} />
        {onDismiss && (
          <button type="button" className="bg-btn ghost" style={{ padding: "2px 8px", fontSize: "0.75rem" }} onClick={onDismiss}>
            {t("suggestion.dismiss")}
          </button>
        )}
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 8 }}>
        <div className="bg-field" style={{ marginBottom: 0 }}>
          <label htmlFor="stage-suggestion-participants" className="bg-label">
            {teamMode ? t("suggestion.teamsLabel") : t("suggestion.participantsLabel")}
          </label>
          <input
            id="stage-suggestion-participants"
            type="number"
            min={4}
            max={500}
            className="bg-input"
            style={{ maxWidth: 120 }}
            value={expectedParticipants}
            onChange={(e) =>
              onExpectedParticipantsChange(
                e.target.value === "" ? "" : Number.parseInt(e.target.value, 10),
              )
            }
          />
        </div>
        <div className="bg-field" style={{ marginBottom: 0 }}>
          <label htmlFor="stage-suggestion-rounds" className="bg-label">
            {t("suggestion.roundsLabel")}
          </label>
          <input
            id="stage-suggestion-rounds"
            type="number"
            min={1}
            max={99}
            className="bg-input"
            style={{ maxWidth: 120 }}
            value={roundBudget}
            onChange={(e) =>
              onRoundBudgetChange(e.target.value === "" ? "" : Number.parseInt(e.target.value, 10))
            }
          />
          {help(t("suggestion.hint"))}
        </div>
      </div>

      {suggestions.length === 0 ? (
        <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginTop: 8 }}>
          {t("suggestion.none")}
        </p>
      ) : (
        <ul style={{ margin: "8px 0 0", padding: 0, listStyle: "none" }}>
          {suggestions.map((suggestion, i) => (
            <li
              key={`${suggestion.preset}-${suggestion.totalRounds}-${i}`}
              style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 4 }}
            >
              <span style={{ fontSize: "0.75rem" }}>
                {t(rationaleMessageKey(suggestion.rationaleKey), suggestion.rationaleParams)}
              </span>
              <button
                type="button"
                className="bg-chip"
                style={{ fontSize: "0.6875rem" }}
                onClick={() => onApply(suggestion)}
              >
                {t("suggestion.apply")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ─── Builder ──────────────────────────────────────────────────────────────

export interface StageBuilderProps {
  /** Team pipeline (SWISS_TEAM / RR_TEAM / KNOCKOUT_TEAM systems only). */
  teamMode: boolean;
  initialDrafts: StageDraft[];
  /** Every change, with the live validation result — the wizard mirrors both. */
  onChange?: (drafts: StageDraft[], issues: BuilderIssue[]) => void;
  /** Issues returned by the stage API on submit, re-attached to their cards. */
  serverIssues?: BuilderIssue[];
}

export function StageBuilder({
  teamMode,
  initialDrafts,
  onChange,
  serverIssues = [],
}: StageBuilderProps) {
  const t = useTranslations("stages");
  const systemLabel = useSystemLabel();

  const { control, setValue } = useForm<StageBuilderValues>({
    resolver: zodResolver(stageBuilderSchema) as never,
    defaultValues: { stages: initialDrafts },
    mode: "onTouched",
  });
  // `useWatch` (a hook), not `watch()` (a function returned by useForm): the
  // latter cannot be memoized safely and makes the React compiler skip this whole
  // component (eslint react-hooks/incompatible-library).
  const drafts = (useWatch({ control, name: "stages" }) ?? initialDrafts) as StageDraft[];

  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [expectedParticipants, setExpectedParticipants] = useState<number | "">("");
  const [roundBudget, setRoundBudget] = useState<number | "">("");
  const [suggestionVisible, setSuggestionVisible] = useState(true);

  /**
   * Server issues minus the ones the arbiter has already acted on (M5). A server
   * complaint is a statement about the card as it was SENT; the moment that card
   * is edited the statement no longer describes it, so it is dropped — while every
   * other card keeps its own. Reset whenever a new submit delivers a new array
   * (the render-time derived-state pattern, cheaper than an effect).
   */
  const [lastServerIssues, setLastServerIssues] = useState(serverIssues);
  const [resolvedIssueKeys, setResolvedIssueKeys] = useState<string[]>([]);
  if (lastServerIssues !== serverIssues) {
    setLastServerIssues(serverIssues);
    setResolvedIssueKeys([]);
  }
  const liveServerIssues = resolvedIssueKeys.reduce(
    (issues, key) => clearServerIssuesForStage(issues, key),
    serverIssues,
  );

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Not memoized on purpose: `pipelineIssues` is a cheap pure pass over at most
  // MAX_BUILDER_STAGES drafts, and memoizing a value derived from RHF's `watch()`
  // is exactly the stale-UI trap the React compiler warns about.
  const issues = [...pipelineIssues(drafts), ...liveServerIssues];

  /**
   * The single funnel for every mutation: pure model in, form state + parent out.
   * `editedKey` names the card the arbiter touched, whose stale server issue is
   * retired; a structural edit (reorder, add, remove, preset) passes none, because
   * moving a card does not answer the server's complaint about it.
   */
  function apply(next: StageDraft[], editedKey?: string) {
    setValue("stages", next, { shouldValidate: true, shouldDirty: true });
    if (editedKey) {
      setResolvedIssueKeys((prev) =>
        prev.includes(editedKey) ? prev : [...prev, editedKey],
      );
    }
    onChange?.(next, pipelineIssues(next));
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    apply(reorderDrafts(drafts, String(active.id), String(over.id)));
  }

  const stageNameFor = ({ index, fallback }: { index: number; fallback: string }) =>
    fallback || t("builder.defaultStageName", { index: index + 1 });
  // Preset / suggestion stage names in the arbiter's locale; the keys come from
  // PRESET_STAGE_NAME_KEYS (src/lib/stages/presets.ts).
  const stageName = (key: PresetStageNameKey) => t(key);

  return (
    <div>
      <PresetPicker
        teamMode={teamMode}
        onPick={(preset) =>
          apply(
            draftsFromPreset(preset, {
              registrationCount:
                typeof expectedParticipants === "number" ? expectedParticipants : undefined,
              totalRounds: typeof roundBudget === "number" ? roundBudget : undefined,
              teamMode,
              stageName,
              nameFor: stageNameFor,
            }),
          )
        }
      />

      {suggestionVisible && (
        <PipelineSuggestionBanner
          teamMode={teamMode}
          expectedParticipants={expectedParticipants}
          roundBudget={roundBudget}
          onExpectedParticipantsChange={setExpectedParticipants}
          onRoundBudgetChange={setRoundBudget}
          onDismiss={() => setSuggestionVisible(false)}
          onApply={(suggestion) =>
            apply(draftsFromSuggestion(suggestion, { teamMode, stageName, nameFor: stageNameFor }))
          }
        />
      )}

      <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginBottom: 8 }}>
        {t("builder.reorderHint")}
      </p>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={drafts.map((d) => d.key)} strategy={verticalListSortingStrategy}>
          <ol style={{ margin: 0, padding: 0 }}>
            {drafts.map((draft, index) => (
              <SortableStageCard
                key={draft.key}
                draft={draft}
                index={index}
                isTerminal={index === drafts.length - 1}
                teamMode={teamMode}
                entrySize={entrySizeOf(drafts, index)}
                issues={issuesForStage(issues, index, draft.key)}
                canRemove={drafts.length > 1}
                expanded={expandedKeys.includes(draft.key)}
                onToggleExpanded={() =>
                  setExpandedKeys((prev) =>
                    prev.includes(draft.key)
                      ? prev.filter((k) => k !== draft.key)
                      : [...prev, draft.key],
                  )
                }
                onChange={(patch) =>
                  apply(updateStageDraft(drafts, draft.key, patch), draft.key)
                }
                onSystemChange={(system) =>
                  apply(setStageSystem(drafts, draft.key, system), draft.key)
                }
                onTransitionChange={(patch) =>
                  apply(updateTransitionRule(drafts, draft.key, patch), draft.key)
                }
                onRemove={() => apply(removeStageDraft(drafts, draft.key))}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>

      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
        <button
          type="button"
          className="bg-chip"
          disabled={drafts.length >= MAX_BUILDER_STAGES}
          onClick={() =>
            apply(
              addStageDraft(
                drafts,
                createStageDraft({
                  // A new stage after a qualifier is almost always the decisive
                  // bracket, so default to the (team) knockout rather than
                  // repeating the previous system.
                  system: teamMode ? "KNOCKOUT_TEAM" : "KNOCKOUT",
                  name: t("builder.defaultStageName", { index: drafts.length + 1 }),
                }),
              ),
            )
          }
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t("builder.addStage")}
        </button>
        <span style={{ fontSize: "0.6875rem", color: "var(--bg-muted)" }}>
          {t("builder.stageCount", { count: drafts.length })}
          {drafts.length >= MAX_BUILDER_STAGES
            ? ` · ${t("builder.maxStages", { count: MAX_BUILDER_STAGES })}`
            : ""}
        </span>
      </div>

      <IssueList issues={pipelineLevelIssues(issues)} />

      {/* Pipeline summary — the same sentence the review step shows. */}
      <p style={{ fontSize: "0.75rem", color: "var(--bg-muted)", marginTop: 10 }}>
        {drafts
          .map((d) => `${d.name} (${systemLabel(systemOf(d))}${d.rounds > 0 ? `, ${d.rounds}` : ""})`)
          .join(" → ")}
      </p>
    </div>
  );
}
