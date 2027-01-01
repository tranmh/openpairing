/**
 * Switch for the user-visible multi-stage entry point.
 *
 * The whole multi-stage path lives in `tournament-wizard.tsx` (mode state,
 * builder step, pipeline submit); this constant decides whether the "Mehrstufig"
 * card on the type step is rendered at all.
 *
 * **Phase 9 flipped it to `true`** (docs/plans/multi-stage-pipeline.md §Phased
 * PRs 9: "Enables the 'Mehrstufig' wizard card"), because the arbiter-facing
 * transition UX — stage stepper, qualifier preview, close/reopen dialog — now
 * ships with it. Before that an authored pipeline could be created but never
 * advanced past its first stage, so offering it would have been a dead end.
 *
 * **What flipping it changed, exactly**: the type step gained an eighth card.
 * Nothing else — the stepper still reads "Format" until the card is clicked, and
 * `__tests__/wizard-dom-pin.test.tsx` keeps every other (type × step) cell
 * byte-identical, with `wizard-multi-stage.test.tsx` proving flag-on and flag-off
 * markup differ ONLY on the type step.
 *
 * **`false` again** since further stages are tournaments of their own
 * (docs/plans/follow-up-stages-and-wam-groups.md): the wizard's "more stages
 * follow" checkbox leads to the "Stages" page instead. Pipelines created before
 * keep working.
 *
 * Deliberately a plain module constant, not a runtime/env flag: the plan's
 * decision 6 is "no runtime feature flag — protection by PR ordering". Keeping it
 * as a constant also lets a test mock it in either direction, which is how the
 * classic-flow pin above is expressed.
 */
export const MULTI_STAGE_WIZARD_ENABLED = false;
