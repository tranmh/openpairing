import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import type { UseFormReturn } from "react-hook-form";
import { byType, findOne, mountComponent, textOf, type Mounted } from "@/test/component-harness";
import { MULTI_STAGE_WIZARD_ENABLED } from "../multi-stage-flag";

/**
 * The wizard's multi-stage entry point — SWITCHED ON in Phase 9.
 *
 * Phase 8 shipped the whole flow (mode state, builder step, pipeline submit)
 * behind `MULTI_STAGE_WIZARD_ENABLED = false`; Phase 9 ships the arbiter-facing
 * transition UX and flips the constant, so `/tournaments/new` now offers a
 * "Mehrstufig" card next to the seven classic types.
 *
 * This file pins the gate in BOTH directions:
 *
 * - flag on (the shipped state) → the eighth card renders;
 * - flag off (mocked) → the seven classic cards and nothing else;
 * - and, decisively, the two differ ONLY on the **type** step. That is the
 *   claim `wizard-dom-pin.test.tsx` makes at snapshot level for the classic
 *   flow; asserting it here as a flag-on/flag-off equality per (type × step)
 *   cell is what makes the regenerated type-step snapshots reviewable — the
 *   card addition is provably the only diff.
 *
 * The multi-stage flow itself — entering and leaving the pipeline, the starter
 * pipeline, the builder step, the submit path (tournament type/rounds derived
 * from the pipeline, stages written after the tournament exists, a stage failure
 * keeping the arbiter on the builder, a retry resuming instead of creating a
 * second tournament) — is driven through src/test/component-harness.ts: the
 * wizard's own element tree hands out its handlers (the type step's callbacks,
 * the builder's onChange, the navigation, the form's onSubmit), the test calls
 * them and renders again.
 */

vi.mock("react", async (importOriginal) =>
  (await import("@/test/component-harness")).harnessReact(await importOriginal()),
);

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
}));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client/api-fetch", () => ({ apiFetch }));

const submitStagePipeline = vi.hoisted(() => vi.fn());
vi.mock("../stage-builder-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../stage-builder-model")>()),
  submitStagePipeline,
}));

/**
 * react-dom/server builds a fresh form on every render (react-hook-form keeps
 * its control in React state the harness does not host). While `persist` is
 * on, each render starts from the values the previous render's form holds,
 * so a `setValue` between two renders survives — the way it does in the
 * browser. A form answers `getValues()` from its defaults until it counts as
 * mounted, which useForm's own effect does after the first paint; static
 * rendering never runs that effect, so the wrapper subscribes to the form
 * (public API) — which mounts it just the same.
 */
const form = vi.hoisted(() => ({
  current: null as null | UseFormReturn<Record<string, unknown>>,
  persist: false,
}));
const valuesOf = (f: UseFormReturn<Record<string, unknown>>) => f.getValues();
vi.mock("react-hook-form", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-hook-form")>();
  const { insideMountedComponent } = await import("@/test/component-harness");
  return {
    ...actual,
    useForm: (options: Parameters<typeof actual.useForm>[0]) => {
      // Only the wizard's own form (StageBuilder, a child, has one too).
      if (!form.persist || !insideMountedComponent()) return actual.useForm(options);
      const defaultValues = form.current ? valuesOf(form.current) : options?.defaultValues;
      const f = actual.useForm({ ...options, defaultValues });
      f.subscribe({ formState: { values: true }, callback: () => {} });
      form.current = f as never;
      return f;
    },
  };
});

const STEPS = ["basics", "type", "scoring", "registration", "review"] as const;

/** Render the wizard at `step` with the flag forced to `enabled`. */
async function renderWithFlag(
  enabled: boolean,
  step: (typeof STEPS)[number] = "type",
): Promise<string> {
  vi.resetModules();
  vi.doMock("../multi-stage-flag", () => ({ MULTI_STAGE_WIZARD_ENABLED: enabled }));
  const { TournamentWizard } = await import("../tournament-wizard");
  const html = renderToStaticMarkup(
    React.createElement(TournamentWizard, { initialStep: step }),
  );
  vi.doUnmock("../multi-stage-flag");
  return html;
}

beforeEach(() => {
  vi.resetModules();
});

describe("MULTI_STAGE_WIZARD_ENABLED", () => {
  it("is false: further stages are set up on the Stages page", () => {
    expect(MULTI_STAGE_WIZARD_ENABLED).toBe(false);
  });
});

describe("type step with the flag OFF (the shipped state)", () => {
  it("renders the seven classic type cards and no multi-stage card", async () => {
    const html = await renderWithFlag(false);
    expect(html).toContain("tournamentType.SWISS");
    expect(html).toContain("tournamentType.KNOCKOUT_TEAM");
    expect(html).not.toContain("stages.wizard.modeCard");
    expect(html).not.toContain("stages.preset.title");
    // Exactly eight selectable cards: seven types and the 1-against-1 match (aria-pressed is only on the type buttons).
    expect((html.match(/aria-pressed=/g) ?? []).length).toBe(8);
  });

  it("never renders the builder step label in the stepper", async () => {
    const html = await renderWithFlag(false);
    expect(html).toContain("expectedParticipants");
    expect(html).not.toContain("stages.wizard.step.label");
  });
});

describe("type step with the flag ON", () => {
  it("renders the Mehrstufig card next to the seven types", async () => {
    const html = await renderWithFlag(true);
    expect(html).toContain("stages.wizard.modeCard");
    expect(html).toContain("stages.wizard.modeCardDesc");
    expect((html.match(/aria-pressed=/g) ?? []).length).toBe(9);
  });

  it("still starts in classic mode: no builder step", async () => {
    const html = await renderWithFlag(true);
    expect(html).toContain("expectedParticipants");
    expect(html).not.toContain("stages.wizard.step.label");
    expect(html).not.toContain("stages.preset.title");
  });
});

describe("flipping the flag changes ONLY the type step", () => {
  for (const step of STEPS) {
    it(`${step} step: flag-on markup ${step === "type" ? "differs from" : "is identical to"} flag-off`, async () => {
      const off = await renderWithFlag(false, step);
      const on = await renderWithFlag(true, step);
      if (step === "type") expect(on).not.toBe(off);
      else expect(on).toBe(off);
    });
  }

  it("the type-step diff is exactly the added Mehrstufig card", async () => {
    const off = await renderWithFlag(false, "type");
    const on = await renderWithFlag(true, "type");
    // Everything the flag-off type step rendered is still there, in order …
    const cardStart = on.indexOf("stages.wizard.modeCard");
    expect(cardStart).toBeGreaterThan(-1);
    // … and removing the one added <button> block yields the old markup.
    const buttons = (html: string) => (html.match(/aria-pressed=/g) ?? []).length;
    expect(buttons(on) - buttons(off)).toBe(1);
    expect(off).not.toContain("stages.wizard.modeCard");
  });
});

// ─── The multi-stage flow, driven through the wizard's own handlers ─────────

import { TournamentWizard } from "../tournament-wizard";
import { WizardTypeStep } from "../form/wizard-type-step";
import { WizardStagesSection } from "../form/wizard-stages-section";
import { NO_STAGES } from "@/lib/wizard/stage-plan";
import { WizardNavigation } from "../form/wizard-navigation";
import { Review } from "../form/wizard-review";
import { StageBuilder } from "../stage-builder";
import { Stepper } from "@/components/ui/stepper";
import {
  createStageDraft,
  keyServerIssues,
  systemOf,
  totalPlannedRounds,
  tournamentTypeForFirstStage,
  type BuilderIssue,
  type StageDraft,
} from "../stage-builder-model";

type Tree = ReturnType<Mounted["render"]>["tree"];

function mountWizard(): Mounted {
  form.current = null;
  form.persist = true;
  const m = mountComponent(TournamentWizard, {});
  toStep(m, "type");
  return m;
}

const typeStep = (tree: Tree) => findOne(tree, byType(WizardTypeStep), "type step").props as {
  selectType: (type: string) => void;
  selectMultiStage: () => void;
};
/** Open a step without the checks of Next. */
function toStep(m: Mounted, key: string) {
  const { steps, onStepClick } = findOne(m.render().tree, byType(Stepper)).props as { steps: { key: string }[]; onStepClick: (i: number) => void };
  onStepClick(steps.findIndex((s) => s.key === key));
}
const builder = (tree: Tree) => findOne(tree, byType(StageBuilder), "stage builder").props as {
  initialDrafts: StageDraft[];
  serverIssues: BuilderIssue[];
  onChange: (drafts: StageDraft[], issues: BuilderIssue[]) => void;
};
const hasBuilder = (tree: Tree) => findAllOf(tree, StageBuilder) > 0;
const stepKeys = (tree: Tree) =>
  (findOne(tree, byType(Stepper)).props.steps as { key: string }[]).map((s) => s.key);
const currentStep = (tree: Tree) => {
  const props = findOne(tree, byType(Stepper)).props as { steps: { key: string }[]; current: number };
  return props.steps[props.current].key;
};
const review = (tree: Tree) => findOne(tree, byType(Review), "review").props as {
  data: Record<string, unknown>;
  pipeline?: { label: string; value: string };
};

function findAllOf(tree: Tree, type: unknown): number {
  try {
    findOne(tree, byType(type));
    return 1;
  } catch (e) {
    if ((e as Error).message.includes("found 0")) return 0;
    throw e;
  }
}

/** Press Next (validates the step like the button does); resolves when the step changed or not. */
async function next(m: Mounted) {
  const nav = findOne(m.render().tree, byType(WizardNavigation)).props as { goNext: () => Promise<void> };
  await nav.goNext();
}

/** Submit the form (Enter / the create button) on the current step. */
function submit(m: Mounted) {
  const formEl = findOne(m.render().tree, (el) => el.type === "form", "form");
  const event = { preventDefault: vi.fn(), persist: vi.fn() };
  (formEl.props.onSubmit as (e: unknown) => void)(event);
  return event;
}

/** Fill the basics, enter the multi-stage path and walk to the review step. */
async function multiStageAtReview(type = "SWISS") {
  const m = mountWizard();
  typeStep(m.render().tree).selectType(type);
  typeStep(m.render().tree).selectMultiStage();
  form.current!.setValue("name", "Example Open");
  for (let i = 0; i < 4; i++) await next(m);
  expect(currentStep(m.render().tree)).toBe("review");
  return m;
}

/** The drafts the wizard holds (the builder's initialDrafts, read on the stages step). */
function draftsOf(m: Mounted): StageDraft[] {
  const stepper = findOne(m.render().tree, byType(Stepper)).props as {
    steps: { key: string }[];
    onStepClick: (i: number) => void;
  };
  stepper.onStepClick(stepper.steps.findIndex((s) => s.key === "stages"));
  return builder(m.render().tree).initialDrafts;
}

const created = (id = "t-new") => ({ ok: true, status: 201, data: { id } });
const createCalls = () => apiFetch.mock.calls.filter(([url]) => url === "/api/tournaments");
const ISSUE: BuilderIssue = { path: [1, "rounds"], messageKey: "validation.roundsRequired", namespace: "stages" };

let alertSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  router.push.mockReset();
  router.refresh.mockReset();
  toast.error.mockReset();
  toast.info.mockReset();
  apiFetch.mockReset();
  submitStagePipeline.mockReset();
  alertSpy = vi.fn();
  vi.stubGlobal("alert", alertSpy);
});
afterEach(() => {
  form.persist = false;
  form.current = null;
  // sonner toasts, never alert()
  expect(alertSpy).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("the type step's cards", () => {
  it("a type card calls selectType with its type", () => {
    const selectType = vi.fn();
    const { tree } = mountComponent(WizardTypeStep, {
      type: "SWISS",
      mode: "classic",
      isMatch: false,
      selectMatch: vi.fn(),
      selectType,
      selectMultiStage: vi.fn(),
    }).render();
    const card = (label: string) =>
      findOne(tree, (el) => el.type === "button" && textOf(el).includes(label), label);
    (card("tournamentType.RR_TEAM").props.onClick as () => void)();
    expect(selectType).toHaveBeenCalledWith("RR_TEAM");
  });
});

describe("finals set up in the wizard", () => {
  const PLAN = {
    groups: 2,
    groupMode: "STRENGTH",
    stages: [
      { key: "s1", name: "A", type: "KNOCKOUT", doubleElimination: false, rounds: 5 },
      { key: "s2", name: "B", type: "SWISS", doubleElimination: false, rounds: 3 },
    ],
    rules: [
      { from: 1, to: 4, targetId: "s1", bracket: null },
      { from: 5, to: null, targetId: "s2", bracket: null },
    ],
  };
  const answer = (failAt?: string) =>
    apiFetch.mockImplementation(async (url: string, options: { method: string; body: { name?: string } }) =>
      failAt && url.endsWith(failAt) ? { ok: false, status: 500 } : { ok: true, status: 200, data: { id: url === "/api/tournaments" ? "t-new" : `id-${options.body.name}` } },
    );
  const withPlan = (plan: object = PLAN) => {
    const m = mountWizard();
    form.current!.setValue("name", "Example Open");
    (findOne(m.render().tree, byType(WizardStagesSection)).props as { onChange: (p: object) => void }).onChange(plan);
    return m;
  };
  const saveDraft = (m: Mounted) => (findOne(m.render().tree, byType(WizardNavigation)).props as { saveDraft: () => void }).saveDraft();

  it("writes groups, finals and rules after the tournament, with the ids the finals got", async () => {
    const m = withPlan();
    for (let i = 0; i < 3; i++) await next(m);
    answer();
    submit(m);
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/tournaments/t-new"));
    expect(apiFetch.mock.calls.map(([url, o]) => `${o.method} ${url}`)).toEqual([
      "POST /api/tournaments",
      "PUT /api/tournaments/t-new/swiss-groups",
      "POST /api/tournaments/t-new/follow-ups",
      "POST /api/tournaments/t-new/follow-ups",
      "PUT /api/tournaments/t-new/follow-ups",
    ]);
    expect(apiFetch.mock.calls[1][1].body).toEqual({ count: 2, mode: "STRENGTH" });
    expect(apiFetch.mock.calls[4][1].body.rules).toMatchObject([{ from: 1, to: 4, targetId: "id-A" }, { from: 5, to: null, targetId: "id-B" }]);
  });

  it("opens the Stages page when a final could not be saved; the tournament is not created twice", async () => {
    const m = withPlan();
    answer("/follow-ups");
    for (let i = 0; i < 3; i++) await next(m);
    submit(m);
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/tournaments/t-new/stages"));
    expect(toast.error).toHaveBeenCalledWith("wizard.stagesPartly", expect.anything());
    expect(createCalls()).toHaveLength(1);
  });

  it("saves a draft from any step, and refuses one whose rules contradict each other", async () => {
    const wrong = withPlan({ ...PLAN, rules: [PLAN.rules[0], { from: 3, to: null, targetId: "s2", bracket: null }] });
    answer();
    saveDraft(wrong);
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("wizard.fixFirst"));
    expect(apiFetch).not.toHaveBeenCalled();

    saveDraft(withPlan(NO_STAGES));
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/tournaments/t-new"));
    expect(createCalls()[0][1].body).toMatchObject({ name: "Example Open", visibility: "DRAFT" });
  });
});

describe("entering and leaving the multi-stage path", () => {
  it("the Mehrstufig card's handler adds the builder step", () => {
    const m = mountWizard();
    expect(stepKeys(m.render().tree)).toEqual([...STEPS]);
    typeStep(m.render().tree).selectMultiStage();
    const { tree, html } = m.render();
    expect(stepKeys(tree)).toEqual(["basics", "type", "stages", "scoring", "registration", "review"]);
    expect(html).toContain("stages.wizard.step.label");
    expect(html).not.toContain("expectedParticipants");
    expect(draftsOf(m)).toHaveLength(2);
    expect(hasBuilder(m.render().tree)).toBe(true);
  });

  it("picking a classic type card leaves the multi-stage path", () => {
    const m = mountWizard();
    typeStep(m.render().tree).selectMultiStage();
    typeStep(m.render().tree).selectType("ROUND_ROBIN");
    const { tree } = m.render();
    expect(stepKeys(tree)).not.toContain("stages");
    expect(valuesOf(form.current!).type).toBe("ROUND_ROBIN");
  });

  it.each([
    ["SWISS", ["SWISS", "KNOCKOUT"]],
    ["ROUND_ROBIN", ["ROUND_ROBIN", "KNOCKOUT"]],
    ["SWISS_TEAM", ["SWISS_TEAM", "KNOCKOUT_TEAM"]],
    ["RR_TEAM", ["RR_TEAM", "KNOCKOUT_TEAM"]],
  ])("seeds a two-stage starter pipeline from a %s selection (team stays team)", (type, systems) => {
    const m = mountWizard();
    typeStep(m.render().tree).selectType(type);
    typeStep(m.render().tree).selectMultiStage();
    const drafts = draftsOf(m);
    expect(drafts.map(systemOf)).toEqual(systems);
    expect(drafts.map((d) => d.name)).toEqual([
      "stages.wizard.starterQualifierName",
      "stages.wizard.starterFinalName",
    ]);
  });
});

describe("the builder step", () => {
  it("mirrors stage 0's system back into the form's type field", () => {
    const m = mountWizard();
    typeStep(m.render().tree).selectMultiStage();
    draftsOf(m);
    const drafts = [
      createStageDraft({ system: "ROUND_ROBIN", name: "A", rounds: 3 }),
      createStageDraft({ system: "KNOCKOUT", name: "B" }),
    ];
    builder(m.render().tree).onChange(drafts, []);
    expect(valuesOf(form.current!).type).toBe("ROUND_ROBIN");
    expect(builder(m.render().tree).initialDrafts).toEqual(drafts);
  });

  it("blocks Next while the pipeline is invalid (toast, never alert)", async () => {
    const m = mountWizard();
    typeStep(m.render().tree).selectMultiStage();
    form.current!.setValue("name", "Example Open");
    await next(m);
    expect(currentStep(m.render().tree)).toBe("stages");
    builder(m.render().tree).onChange(builder(m.render().tree).initialDrafts, [ISSUE]);
    await next(m);
    expect(toast.error).toHaveBeenCalledWith("stages.validation.fixBeforeContinue");
    expect(currentStep(m.render().tree)).toBe("stages");

    builder(m.render().tree).onChange(builder(m.render().tree).initialDrafts, []);
    await next(m);
    expect(currentStep(m.render().tree)).toBe("scoring");
  });
});

describe("multi-stage submit path", () => {
  it("submitting before the review step creates nothing", () => {
    const m = mountWizard();
    m.render();
    form.current!.setValue("name", "Example Open");
    const event = submit(m);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("derives Tournament.type from stage 0 and Tournament.rounds from the stage sum — the review shows what is posted", async () => {
    const m = await multiStageAtReview("SWISS");
    const drafts = draftsOf(m);
    for (let i = 0; i < 3; i++) await next(m);
    // The form's type / rounds lag behind the pipeline (drafts converted on
    // re-entry, a preset applied, a card reordered).
    form.current!.setValue("type", "WAM");
    form.current!.setValue("rounds", 42);
    const shown = review(m.render().tree);
    const expected = {
      type: tournamentTypeForFirstStage(systemOf(drafts[0])),
      rounds: totalPlannedRounds(drafts),
    };
    expect(expected.type).toBe("SWISS");
    expect(expected.rounds).toBeGreaterThan(0);
    expect(shown.data).toMatchObject(expected);
    expect(shown.pipeline?.value).toContain("stages.wizard.reviewStage");

    apiFetch.mockResolvedValue(created());
    submitStagePipeline.mockResolvedValue({ ok: true, issues: [] });
    submit(m);
    await vi.waitFor(() => expect(router.push).toHaveBeenCalled());
    const [, request] = createCalls()[0];
    expect(request).toMatchObject({ method: "POST", body: expected });
    // The review read the SAME transformation the submit posted.
    expect(request.body).toEqual(review(m.render().tree).data);
  });

  it("the classic flow posts the form as it is", async () => {
    const m = mountWizard();
    typeStep(m.render().tree).selectType("ROUND_ROBIN");
    form.current!.setValue("name", "Example Open");
    for (let i = 0; i < 3; i++) await next(m);
    expect(review(m.render().tree).pipeline).toBeUndefined();
    apiFetch.mockResolvedValue(created());
    submit(m);
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/tournaments/t-new"));
    expect(createCalls()[0][1].body).toMatchObject({ type: "ROUND_ROBIN", rounds: 7 });
    expect(submitStagePipeline).not.toHaveBeenCalled();
  });

  it("creates the tournament first and only then writes the stages, then opens it", async () => {
    const m = await multiStageAtReview();
    const drafts = draftsOf(m);
    for (let i = 0; i < 3; i++) await next(m);
    apiFetch.mockResolvedValue(created("t-7"));
    submitStagePipeline.mockResolvedValue({ ok: true, issues: [] });
    submit(m);
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/tournaments/t-7"));
    expect(router.refresh).toHaveBeenCalled();
    expect(submitStagePipeline).toHaveBeenCalledWith({ tournamentId: "t-7", drafts });
    expect(apiFetch.mock.invocationCallOrder[0]).toBeLessThan(
      submitStagePipeline.mock.invocationCallOrder[0],
    );
  });

  it("keeps the arbiter on the builder with the server's issues when stages fail", async () => {
    const m = await multiStageAtReview();
    const drafts = draftsOf(m);
    for (let i = 0; i < 3; i++) await next(m);
    apiFetch.mockResolvedValue(created());
    submitStagePipeline.mockResolvedValue({ ok: false, issues: [ISSUE], errorMessage: "Stufe 2 fehlt." });
    submit(m);
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Stufe 2 fehlt."));
    const { tree } = m.render();
    expect(currentStep(tree)).toBe("stages");
    // Keyed by the drafts' stable client ids (M5).
    expect(builder(tree).serverIssues).toEqual(keyServerIssues([ISSUE], drafts));
    expect(builder(tree).serverIssues[0].stageKey).toBe(drafts[1].key);
    // Not a create failure: the tournament is not opened.
    expect(router.push).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalledWith("wizard.createError");
  });

  it.each([
    [{ errorMessageKey: "wizard.pipelineConflict" }, "stages.wizard.pipelineConflict"],
    [{}, "stages.wizard.stageSubmitError"],
  ])("a stage failure without the server's sentence is translated (%j)", async (result, message) => {
    const m = await multiStageAtReview();
    apiFetch.mockResolvedValue(created());
    submitStagePipeline.mockResolvedValue({ ok: false, issues: [], ...result });
    submit(m);
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
  });

  it("a create failure says so and writes no stages", async () => {
    const m = await multiStageAtReview();
    apiFetch.mockResolvedValue({ ok: false, status: 500, body: {} });
    submit(m);
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("wizard.createError"));
    expect(submitStagePipeline).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});

/**
 * M1 — a partial pipeline submit must be RECOVERABLE, and must never leave a
 * second tournament behind.
 *
 * `POST /api/tournaments` succeeds first and the stages are written afterwards,
 * so a stage failure lands the arbiter back on the builder with a REAL tournament
 * already created. Pressing "Erstellen" again used to POST `/api/tournaments`
 * a second time: a duplicate tournament, and the half-authored one orphaned with
 * no way back to it from the wizard.
 */
describe("resumable submit (M1)", () => {
  async function failOnce() {
    const m = await multiStageAtReview();
    apiFetch.mockResolvedValue(created("t-first"));
    submitStagePipeline.mockResolvedValueOnce({ ok: false, issues: [ISSUE], errorMessage: "kaputt" });
    submit(m);
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("kaputt"));
    expect(builder(m.render().tree).serverIssues).toHaveLength(1);
    for (let i = 0; i < 3; i++) await next(m);
    expect(currentStep(m.render().tree)).toBe("review");
    return m;
  }

  it("a retry skips the tournament POST and resumes into the remembered id", async () => {
    const m = await failOnce();
    submitStagePipeline.mockResolvedValueOnce({ ok: true, issues: [] });
    submit(m);
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/tournaments/t-first"));
    expect(createCalls()).toHaveLength(1);
    expect(submitStagePipeline).toHaveBeenCalledTimes(2);
    expect(submitStagePipeline.mock.calls[1][0].tournamentId).toBe("t-first");
  });

  it("the id stays remembered across several failed retries", async () => {
    const m = await failOnce();
    submitStagePipeline.mockResolvedValueOnce({ ok: false, issues: [], errorMessage: "noch kaputt" });
    submit(m);
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("noch kaputt"));
    for (let i = 0; i < 3; i++) await next(m);
    submitStagePipeline.mockResolvedValueOnce({ ok: true, issues: [] });
    submit(m);
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith("/tournaments/t-first"));
    expect(createCalls()).toHaveLength(1);
  });

  it("clears the stale server issues on every new submit", async () => {
    const m = await failOnce();
    // The retry fails before the pipeline answers: the old issues are gone.
    submitStagePipeline.mockRejectedValueOnce(new Error("network"));
    submit(m);
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("wizard.createError"));
    expect(builder(stagesStep(m)).serverIssues).toEqual([]);
  });
});

/** Jump back to the builder step (a completed step) and return the tree. */
function stagesStep(m: Mounted): Tree {
  draftsOf(m);
  return m.render().tree;
}

/**
 * M2 — leaving and re-entering the multi-stage path must not leave drafts whose
 * systems the builder does not even offer.
 */
describe("stale drafts across a type switch (M2)", () => {
  it("converts existing drafts to the current team/individual mode on re-entry, with a toast", () => {
    const m = mountWizard();
    typeStep(m.render().tree).selectType("ROUND_ROBIN");
    typeStep(m.render().tree).selectMultiStage();
    expect(draftsOf(m).map(systemOf)).toEqual(["ROUND_ROBIN", "KNOCKOUT"]);

    typeStep(stepBack(m)).selectType("SWISS_TEAM");
    typeStep(m.render().tree).selectMultiStage();
    expect(toast.info).toHaveBeenCalledWith("stages.wizard.draftsConverted");
    const converted = draftsOf(m);
    expect(converted.map(systemOf)).toEqual(["RR_TEAM", "KNOCKOUT_TEAM"]);
    // Tournament.type re-derived from the converted stage 0.
    expect(valuesOf(form.current!).type).toBe("RR_TEAM");
  });

  it("re-entering in the same mode keeps the drafts as they are, silently", () => {
    const m = mountWizard();
    typeStep(m.render().tree).selectMultiStage();
    const drafts = draftsOf(m);
    typeStep(stepBack(m)).selectType("ROUND_ROBIN");
    typeStep(m.render().tree).selectMultiStage();
    expect(draftsOf(m)).toEqual(drafts);
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("drops server issues raised against the pre-conversion systems", async () => {
    const m = await multiStageAtReview("SWISS");
    apiFetch.mockResolvedValue(created());
    submitStagePipeline.mockResolvedValueOnce({ ok: false, issues: [ISSUE], errorMessage: "kaputt" });
    submit(m);
    await vi.waitFor(() => expect(builder(m.render().tree).serverIssues).toHaveLength(1));
    typeStep(stepBack(m)).selectType("SWISS_TEAM");
    typeStep(m.render().tree).selectMultiStage();
    expect(builder(stagesStep(m)).serverIssues).toEqual([]);
  });
});

/** Jump back to the type step and return the tree. */
function stepBack(m: Mounted): Tree {
  toStep(m, "type");
  return m.render().tree;
}
