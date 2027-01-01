"use client";

import { RoundPhasesSection } from "./form/round-phases-section";
import { wamGroupSize } from "@/lib/wam/group-size-solver";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Stepper, type StepperStep } from "@/components/ui/stepper";
import {
  tournamentFormSchema,
  type TournamentFormValues,
  tournamentDefaults,
  divisionFieldsClearedFor,
} from "@/lib/validations/tournament";
import {
  isTeamTournament,
  isKnockoutTournament,
  isRoundRobinSystem,
  isSystem,
} from "@/lib/tournament-types";
import { teamOptionPatch } from "@/lib/team/system-options";
import { suggestRounds } from "@/lib/wizard/round-suggestion";
import { StageBuilder } from "./stage-builder";
import {
  convertDraftsToMode,
  createStageDraft,
  keyServerIssues,
  normalizePipeline,
  submitStagePipeline,
  systemOf,
  totalPlannedRounds,
  tournamentTypeForFirstStage,
  type BuilderIssue,
  type BuilderSystem,
  type StageDraft,
} from "./stage-builder-model";
import { toast } from "sonner";
import { apiFetch } from "@/lib/client/api-fetch";
import {
  STEP_FIELDS,
  STEP_ORDER,
  TOURNAMENT_TYPES,
  type StepKey,
} from "./form/wizard-steps";
import { WizardTypeStep } from "./form/wizard-type-step";
import { WizardFormatStep } from "./form/wizard-format-step";
import { WizardScoringStep } from "./form/wizard-scoring-step";
import { EncounterSection } from "./form/encounter-section";
import { Review } from "./form/wizard-review";
import { MATCH_PRESET, NO_MATCH_PRESET } from "@/lib/match-format/preset";
import { WizardNavigation } from "./form/wizard-navigation";
import { RegistrationSection } from "./form/registration-section";
import { WizardStagesSection } from "./form/wizard-stages-section";
import { useFieldErrors, WizardIssues } from "./form/wizard-issues";
import { SectionsToggle } from "@/components/match-format/sections-editor";
import { MAX_MATCH_GAMES, SECTION_DEFAULTS, type MatchSection } from "@/lib/match-format/sections";
import { NO_STAGES, offersStages, planFor, wizardIssues, type StagePlan } from "@/lib/wizard/stage-plan";
import { writeStagePlan } from "./wizard-api";
import { keepEntries, readEntries } from "./wizard-storage";

/**
 * Guided, step-by-step create-tournament flow for arbiters. Collects only the
 * must-have fields needed for a valid tournament — everything else keeps its
 * schema default and is tuned afterwards on the tournament page (tiebreaks,
 * categories, schedule, prizes) or via the expert form. Shares the exact same
 * Zod schema and POST /api/tournaments contract as <TournamentForm>.
 *
 * `initialStep` is a seam, not a feature: the wizard's step content can only be
 * reached by clicking, and this repo has no DOM test environment (no
 * jsdom/@testing-library — see src/components/tournament/__tests__/*), so the
 * DOM pins in `wizard-dom-pin.test.tsx` (which prove the stage-config-fields
 * extraction changed no markup) need a way to render step 3 statically. The
 * production caller (src/app/(dashboard)/tournaments/new/page.tsx) omits it, so
 * the rendered wizard is byte-identical to before this prop existed.
 */
export function TournamentWizard({ initialStep }: { initialStep?: StepKey }) {
  const router = useRouter();
  const t = useTranslations("tournament");
  const tw = useTranslations("wizard");
  const tStages = useTranslations("stages");

  const [stepIndex, setStepIndex] = useState(
    initialStep ? Math.max(0, STEP_ORDER.indexOf(initialStep)) : 0,
  );
  const [loading, setLoading] = useState(false);
  // Advisory only — drives the round-count suggestion, never persisted.
  const [expected, setExpected] = useState<number | "">("");
  /**
   * Classic single-format flow vs. authored multi-stage pipeline. Only the
   * classic value is reachable while `MULTI_STAGE_WIZARD_ENABLED` is false —
   * nothing renders the switch (Phase 9 does).
   */
  const [mode, setMode] = useState<"classic" | "multiStage">("classic");
  const [stageDrafts, setStageDrafts] = useState<StageDraft[]>([]);
  const [stageIssues, setStageIssues] = useState<BuilderIssue[]>([]);
  /** Issues the stage API returned for the last submit, re-attached to cards. */
  const [serverStageIssues, setServerStageIssues] = useState<BuilderIssue[]>([]);
  /**
   * The tournament this submit already created (M1). `POST /api/tournaments`
   * succeeds before the pipeline is written, so a stage failure leaves a real
   * tournament behind; retrying without remembering it created a SECOND one and
   * orphaned the first. Set once, never cleared — a retry resumes into it.
   */
  /** Groups of the first stage, the finals after it, who goes where. */
  const [stagePlan, setStagePlan] = useState<StagePlan>(NO_STAGES);
  const [restored, setRestored] = useState(false);
  const [createdTournamentId, setCreatedTournamentId] = useState<string | null>(
    null,
  );

  const {
    register,
    handleSubmit,
    formState: { errors: schemaErrors },
    setValue,
    watch,
    trigger,
    reset,
  } = useForm<TournamentFormValues>({
    resolver: zodResolver(tournamentFormSchema) as never,
    defaultValues: tournamentDefaults,
    mode: "onTouched",
  });

  const errors = useFieldErrors(schemaErrors);

  // What was entered in this tab before: read once the page is there (the
  // server knows nothing of it), written after every change.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const kept = initialStep ? null : readEntries();
    if (kept) {
      reset({ ...tournamentDefaults, ...kept.values });
      setStagePlan({ ...NO_STAGES, ...kept.plan });
      setExpected(kept.expected);
      setStepIndex(Math.max(0, STEP_ORDER.indexOf(kept.step as StepKey)));
      setRestored(true);
    }
    setReady(true);
  }, [initialStep, reset]);
  const entered = JSON.stringify({ values: watch(), plan: stagePlan, expected });
  const [untouched] = useState(() => JSON.stringify({ values: tournamentDefaults, plan: NO_STAGES, expected: "" }));
  useEffect(() => {
    if (!ready || createdTournamentId || entered === untouched) return;
    keepEntries({ ...JSON.parse(entered), step: STEP_ORDER[stepIndex] ?? "review" });
  }, [ready, createdTournamentId, entered, untouched, stepIndex]);

  // A long step leaves the page scrolled down: the next one starts at its top.
  const top = useRef<HTMLFormElement>(null);
  const shownStep = useRef(stepIndex);
  useEffect(() => {
    if (shownStep.current !== stepIndex) top.current?.scrollIntoView?.({ block: "start" });
    shownStep.current = stepIndex;
  }, [stepIndex]);

  function startOver() {
    keepEntries(null);
    reset(tournamentDefaults);
    setStagePlan(NO_STAGES);
    setExpected("");
    setMode("classic");
    setStepIndex(0);
    setRestored(false);
  }

  const type = watch("type");
  const isTeam = isTeamTournament(type);
  const isKnockout = isKnockoutTournament(type);
  const isWam = isSystem(type, "WAM");
  const isRoundRobin = isRoundRobinSystem(type);

  const steps: { key: StepKey; label: string; title: string; subtitle: string }[] = [
    { key: "basics", label: tw("step.basics.label"), title: tw("step.basics.title"), subtitle: tw("step.basics.subtitle") },
    { key: "type", label: tw("step.type.label"), title: tw("step.type.title"), subtitle: tw("step.type.subtitle") },
    // The pipeline builder's own step: every stage has its own format there.
    ...(mode === "multiStage"
      ? [{ key: "stages" as const, label: tStages("wizard.step.label"), title: tStages("wizard.step.title"), subtitle: tStages("wizard.step.subtitle") }]
      : []),
    { key: "scoring", label: tw("step.scoring.label"), title: tw("step.scoring.title"), subtitle: tw("step.scoring.subtitle") },
    { key: "registration", label: tw("step.registration.label"), title: tw("step.registration.title"), subtitle: tw("step.registration.subtitle") },
    { key: "review", label: tw("step.review.label"), title: tw("step.review.title"), subtitle: tw("step.review.subtitle") },
  ];
  const stepperSteps: StepperStep[] = steps.map((s) => ({ key: s.key, label: s.label }));
  const current = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;
  const plan = mode === "classic" ? planFor(watch(), stagePlan) : NO_STAGES;
  const expectedCount = typeof expected === "number" && expected > 0 ? expected : null;
  const issues = mode === "classic" ? wizardIssues(watch(), plan, expectedCount) : [];

  /** Set the type; an individual type drops the division settings (hidden fields the schema refuses). */
  function setType(typ: (typeof TOURNAMENT_TYPES)[number]) {
    setValue("type", typ, { shouldValidate: true });
    for (const [field, value] of Object.entries(divisionFieldsClearedFor(typ))) {
      setValue(field as never, value as never);
    }
  }

  /** The 1-against-1 match: a knockout of one match with its own settings. */
  function selectMatch() {
    if (watch("isMatch")) return;
    setMode("classic");
    setType(MATCH_PRESET.type);
    for (const [field, value] of Object.entries(MATCH_PRESET)) setValue(field as never, value as never);
  }

  function leaveMatch() {
    if (!watch("isMatch")) return;
    for (const [field, value] of Object.entries(NO_MATCH_PRESET)) setValue(field as never, value as never);
  }

  function selectType(typ: (typeof TOURNAMENT_TYPES)[number]) {
    // Picking a plain type is also how the arbiter leaves the multi-stage path.
    setMode("classic");
    leaveMatch();
    setType(typ);
    // Smart default: team events need a board count > 1 to be meaningful;
    // seed one the first time a team type is chosen (DB default is 1).
    if (isSystem(typ, "WAM")) {
      setValue("boardCount", wamGroupSize(watch("boardCount")));
    } else if (isTeamTournament(typ) && !watch("boardCount")) {
      setValue("boardCount", 4);
    }
    // Team knockout is single-elimination only, a team round robin standard
    // or manual (src/lib/team/system-options.ts). Clear a lingering choice
    // the type does not offer so the value matches the offered options.
    if (isSystem(typ, "KNOCKOUT_TEAM")) {
      setValue("koBracketFormat", "SINGLE_ELIMINATION");
    }
    const { rrMode } = teamOptionPatch(typ, { rrMode: watch("rrMode") });
    if (rrMode) setValue("rrMode", rrMode);
  }

  /**
   * Enter the multi-stage path with a two-card starter pipeline (qualifier →
   * decisive bracket), seeded from the type the arbiter had selected so a team
   * event stays a team event. This is the only writer of `mode`, and nothing
   * calls it while `MULTI_STAGE_WIZARD_ENABLED` is false.
   */
  function selectMultiStage() {
    leaveMatch();
    setMode("multiStage");
    if (stageDrafts.length > 0) {
      // M2 — the arbiter left the pipeline (picking a plain type), possibly
      // switched between an individual and a team type, and came back. Drafts
      // authored on the other side of that split are invalid here: the builder's
      // dropdown does not offer their systems, and `Tournament.type` would be
      // derived from a system the event is not. Convert instead of keeping them.
      const converted = convertDraftsToMode(stageDrafts, isTeam);
      if (converted.changed) {
        setStageDrafts(converted.drafts);
        // The server issues were raised against the pre-conversion systems.
        setServerStageIssues([]);
        const firstType = tournamentTypeForFirstStage(systemOf(converted.drafts[0]));
        if (firstType && firstType !== type) {
          setType(firstType);
        }
        toast.info(tStages("wizard.draftsConverted"));
      }
      return;
    }

    const qualifier: BuilderSystem = isTeam
      ? isSystem(type, "RR_TEAM")
        ? "RR_TEAM"
        : "SWISS_TEAM"
      : isSystem(type, "ROUND_ROBIN")
        ? "ROUND_ROBIN"
        : "SWISS";
    const drafts = normalizePipeline([
      createStageDraft({
        system: qualifier,
        name: tStages("wizard.starterQualifierName"),
        rounds: typeof expected === "number" ? suggestRounds("SWISS", expected) ?? 5 : 5,
      }),
      createStageDraft({
        system: isTeam ? "KNOCKOUT_TEAM" : "KNOCKOUT",
        name: tStages("wizard.starterFinalName"),
      }),
    ]);
    setStageDrafts(drafts);
  }

  async function goNext() {
    // The builder is validated by validatePipeline, not by the tournament form.
    if (current.key === "stages" && stageIssues.length > 0) {
      toast.error(tStages("validation.fixBeforeContinue"));
      return;
    }
    const fields = STEP_FIELDS[current.key];
    // The 1-against-1 match has its sections in the mode step.
    const valid = await trigger(current.key === "type" && watch("isMatch") ? [...fields, "matchSections"] : fields);
    if (!valid || issues.some((i) => i.blocking && i.step === current.key)) {
      toast.error(tw("fixFirst"));
      return;
    }
    setStepIndex((i) => Math.min(i + 1, steps.length - 1));
  }

  function goBack() {
    setStepIndex((i) => Math.max(i - 1, 0));
  }

  /**
   * Tournament payload for a multi-stage pipeline: `Tournament.type` must equal
   * stage 0's system (plan §Architecture decisions 1 — it is also what the
   * implicit stage the API creates gets stamped with, and PATCH refuses to swap a
   * stage's system), and `Tournament.rounds` is the SUM of the stages' planned
   * rounds, exactly like `POST /stages/from-preset` writes it. Leaving the two
   * disagreeing is what deadlocked preset pipelines (the bracket could not open
   * because the tournament was "already at its last round").
   */
  function multiStagePayload(data: TournamentFormValues): TournamentFormValues {
    if (mode !== "multiStage" || stageDrafts.length === 0) return data;
    const firstType = tournamentTypeForFirstStage(systemOf(stageDrafts[0]));
    const total = totalPlannedRounds(stageDrafts);
    return {
      ...data,
      ...(firstType ? { type: firstType } : {}),
      ...(total > 0 ? { rounds: total } : {}),
    };
  }

  /** To the step with the first error: nothing is refused without a visible reason. */
  function showFirstError(fields: readonly string[]) {
    const index = steps.findIndex((s) => STEP_FIELDS[s.key].some((f) => fields.includes(f)));
    if (index >= 0) setStepIndex(index);
    toast.error(tw("fixFirst"));
  }

  /** The same as Create, from any step, but not public. */
  function saveDraft() {
    void handleSubmit((data) => onSubmit({ ...data, visibility: "DRAFT" }, true), (found) => showFirstError(Object.keys(found)))();
  }

  async function onSubmit(data: TournamentFormValues, draft = false) {
    const blocked = issues.find((i) => i.blocking);
    if (blocked) {
      setStepIndex(steps.findIndex((s) => s.key === blocked.step));
      toast.error(tw("fixFirst"));
      return;
    }
    setLoading(true);
    setServerStageIssues([]);
    try {
      // M1 — RESUME. A previous attempt already created the tournament and got
      // part-way through the pipeline; POSTing again would create a duplicate
      // tournament and orphan the half-authored one. `submitStagePipeline` picks
      // up where it stopped.
      let tournamentId = createdTournamentId;
      if (!tournamentId) {
        const payload = multiStagePayload(data);
        const response = await apiFetch<{ id: string }>("/api/tournaments", {
          method: "POST",
          body: payload,
          errorBody: "skip",
        });
        if (!response.ok) throw new Error("create failed");
        const result = response.data;
        tournamentId = result.id as string;
        setCreatedTournamentId(tournamentId);
      }

      if (mode === "multiStage" && stageDrafts.length > 0) {
        // The tournament exists at this point (with its implicit stage 0), so a
        // stage failure is NOT a create failure: stay on the builder with the
        // server's issues attached to their cards instead of losing the input.
        const stageResult = await submitStagePipeline({
          tournamentId,
          drafts: stageDrafts,
        });
        if (!stageResult.ok) {
          setLoading(false);
          // Keyed by the draft's stable client id, so a card reordered before the
          // retry keeps its own error (M5).
          setServerStageIssues(keyServerIssues(stageResult.issues, stageDrafts));
          setStepIndex(steps.findIndex((step) => step.key === "stages"));
          toast.error(
            stageResult.errorMessage ??
              (stageResult.errorMessageKey
                ? tStages(stageResult.errorMessageKey)
                : tStages("wizard.stageSubmitError")),
          );
          return;
        }
      }

      // The tournament is there: from here on nothing creates it a second time.
      keepEntries(null);
      const complete = mode === "multiStage" || (await writeStagePlan(tournamentId, data.type, plan).catch(() => false));
      if (!complete) toast.error(tw("stagesPartly"), { duration: 10_000 });
      else if (draft) toast.success(tw("draftSaved"), { duration: 10_000 });
      router.push(`/tournaments/${tournamentId}${complete ? "" : "/stages"}`);
      router.refresh();
    } catch {
      setLoading(false);
      toast.error(tw("createError"));
    }
  }

  /**
   * Only Review creates. Before it the form has no submit button, yet it can
   * still be submitted: implicit submission (Enter in a text field when the
   * form has exactly one field that blocks it — today only Base UI's hidden
   * select inputs keep every step above one) or a programmatic submit. Such a
   * submission did run handleSubmit and create the tournament without the
   * arbiter seeing Review. It now does nothing, like Enter already does on
   * every step with several fields; advancing stays with Next.
   */
  function submitForm(event: FormEvent<HTMLFormElement>) {
    if (current.key !== "review") {
      event.preventDefault();
      return;
    }
    void handleSubmit((data) => onSubmit(data), (found) => showFirstError(Object.keys(found)))(event);
  }

  const errMsg = (msg?: string) =>
    msg ? <p style={{ fontSize: "0.75rem", color: "var(--bg-err)" }}>{msg}</p> : null;

  const suggestion =
    typeof expected === "number" ? suggestRounds(type, expected) : null;

  return (
    <form ref={top} onSubmit={submitForm} style={{ scrollMarginTop: 72 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 18,
        }}
      >
        <Stepper
          steps={stepperSteps}
          current={stepIndex}
          onStepClick={(i) => setStepIndex(i)}
        />
        <Link
          href="/tournaments/new/expert"
          className="text-[0.8125rem] underline text-[var(--bg-muted)] hover:text-[var(--bg-ink)]"
        >
          {tw("expertMode")}
        </Link>
      </div>

      {restored && (
        <p role="status" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginBottom: 14, fontSize: "0.875rem" }}>
          {tw("restored")}
          <button type="button" className="bg-btn ghost sm" onClick={startOver}>{tw("startOver")}</button>
        </p>
      )}

      <div className="bg-form-card">
        <h2>{current.title}</h2>
        <p style={{ fontSize: "0.8125rem", color: "var(--bg-muted)", marginTop: -4, marginBottom: 16 }}>
          {current.subtitle}
        </p>

        {/* Mode and stages */}
        {current.key === "type" && (
          <WizardTypeStep
            type={type}
            mode={mode}
            isMatch={watch("isMatch") ?? false}
            selectMatch={selectMatch}
            selectType={selectType}
            selectMultiStage={selectMultiStage}
          />
        )}
        {current.key === "type" && mode === "classic" && (
          <div style={{ marginTop: 20 }}>
            <WizardFormatStep
              type={type}
              isTeam={isTeam}
              isWam={isWam}
              isKnockout={isKnockout}
              isRoundRobin={isRoundRobin}
              register={register}
              errors={errors}
              setValue={setValue}
              watch={watch}
              expected={expected}
              setExpected={setExpected}
              suggestion={suggestion}
            />
            {offersStages({ isMatch: watch("isMatch") }) && (
              <WizardStagesSection values={{ type, rrMode: watch("rrMode") }} plan={plan} expected={expectedCount} onChange={setStagePlan} />
            )}
          </div>
        )}

        {/* The pipeline builder */}
        {current.key === "stages" && (
          <StageBuilder
            teamMode={isTeam}
            initialDrafts={stageDrafts}
            serverIssues={serverStageIssues}
            onChange={(drafts, issues) => {
              setStageDrafts(drafts);
              setStageIssues(issues);
              // Keep the tournament type in lockstep with stage 0's system: the
              // review step, the team-specific fields and the created
              // tournament all read it.
              const firstType = drafts.length > 0 ? tournamentTypeForFirstStage(systemOf(drafts[0])) : null;
              if (firstType && firstType !== type) setType(firstType);
            }}
          />
        )}

        {/* Basics */}
        {current.key === "basics" && (
          <>
            <div className="bg-field" style={{ marginBottom: 14 }}>
              <label htmlFor="name" className="bg-label">{t("tournamentName")}</label>
              <input id="name" className="bg-input" autoFocus {...register("name")} />
              {errMsg(errors.name?.message)}
            </div>
            <div className="bg-grid-2" style={{ marginBottom: 14 }}>
              <div className="bg-field">
                <label htmlFor="dateFrom" className="bg-label">{t("dateFrom")}</label>
                <input id="dateFrom" type="date" className="bg-input" {...register("dateFrom", { deps: ["dateTo"] })} />
                {errMsg(errors.dateFrom?.message)}
              </div>
              <div className="bg-field">
                <label htmlFor="dateTo" className="bg-label">{t("dateTo")}</label>
                <input id="dateTo" type="date" className="bg-input" {...register("dateTo")} />
                {errMsg(errors.dateTo?.message)}
              </div>
            </div>
            <div className="bg-grid-2" style={{ marginBottom: 4 }}>
              <div className="bg-field">
                <label htmlFor="organizer" className="bg-label">{t("organizers")}</label>
                <input id="organizer" className="bg-input" {...register("organizer")} />
              </div>
              <div className="bg-field">
                <label htmlFor="location" className="bg-label">{t("location")}</label>
                <input id="location" className="bg-input" {...register("location")} />
              </div>
            </div>
          </>
        )}

        {/* Formats and weights */}
        {current.key === "scoring" && (
          <WizardScoringStep
            register={register}
            errors={errors}
            setValue={setValue}
            watch={watch}
            isKnockout={isKnockout}
            teamByeScored={isSystem(type, "SWISS_TEAM", "RR_TEAM")}
          >
            {isKnockout && !watch("isMatch") && (
              <SectionsToggle
                sections={watch("matchSections") as MatchSection[] | null | undefined}
                onChange={(sections) => setValue("matchSections", sections, { shouldDirty: true })}
                start={[{ ...SECTION_DEFAULTS[watch("timeControlType")], games: watch("koGamesPerMatch") || 1 }]}
                maxGames={MAX_MATCH_GAMES}
              />
            )}
            <EncounterSection values={watch()} setValue={setValue} register={register} />
            <RoundPhasesSection values={watch()} setValue={setValue} />
          </WizardScoringStep>
        )}

        {current.key === "registration" && (
          <RegistrationSection
            values={watch()}
            setValue={setValue}
            register={register}
            errors={errors}
            readOnly={false}
            mode="create"
            isTeam={isTeam}
            onlyWhenOpen
          />
        )}

        {/* Summary */}
        {current.key === "review" && (
          <Review
            // M2 — the SAME transformation `onSubmit` posts. Reviewing `watch()`
            // showed the form's `type`/`rounds`, which drift from the pipeline
            // whenever stage 0's system changes without the builder's `onChange`
            // running (drafts converted on re-entry, a preset applied, a card
            // reordered), and the arbiter then confirmed a summary that
            // contradicted the tournament they got.
            data={multiStagePayload(watch())}
            plan={plan}
            pipeline={
              mode === "multiStage"
                ? {
                    label: tStages("wizard.reviewPipeline"),
                    value: stageDrafts
                      .map((draft) =>
                        tStages("wizard.reviewStage", {
                          name: draft.name,
                          rounds: draft.rounds,
                        }),
                      )
                      .join(" → "),
                  }
                : undefined
            }
          />
        )}
        <WizardIssues issues={current.key === "review" ? issues : issues.filter((i) => i.step === current.key)} />
      </div>

      {/* Navigation */}
      <WizardNavigation
        stepIndex={stepIndex}
        isLast={isLast}
        loading={loading}
        goBack={goBack}
        goNext={goNext}
        saveDraft={saveDraft}
      />
    </form>
  );
}
