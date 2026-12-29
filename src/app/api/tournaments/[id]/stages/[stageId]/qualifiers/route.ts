import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { isArbiterResolvableStageError } from "@/lib/stages/close-plan";
import { computeQualifiers, effectiveTransitionRule, rankStageFromContext } from "@/lib/stages/transition";
import { entrantKind } from "@/lib/tournament-types";
import { isStageError } from "@/lib/stages/types";
import { isGuardFailure, loadTransitionTarget } from "@/lib/stages/transition-target";
import { stageErrorMessageKey } from "@/lib/stages/stage-error-keys";
import { authed, route } from "@/lib/api/route";

/**
 * GET /api/tournaments/[id]/stages/[stageId]/qualifiers
 *
 * Preview of a stage's cut (docs/plans/multi-stage-pipeline.md §API surface).
 * Persists NOTHING: it ranks the stage, applies its `transitionRule` and returns
 * who advances, who is out, which ties straddle the cut line and in what seed
 * order the next stage would start — plus a `previewHash` the arbiter echoes
 * back to `POST .../close`, which refuses a hash that no longer matches.
 *
 * Read guard, not a mutation guard: a foreign ARBITER may look at any
 * tournament's pipeline, exactly like every other tournament-dashboard GET.
 *
 * 409s (never a partial preview): the stage isn't the one being played, is not
 * finished, has no transition rule / nothing behind it, or its rule variant isn't
 * implemented yet.
 *
 * Three of them mean "this cut cannot be resolved without an arbiter" —
 * ARBITER_MUST_RESOLVE, MULTIPLE_PLAYOFFS_REQUIRED, TEAM_PLAYOFF_UNSUPPORTED —
 * and all three are escaped identically at close time by an explicit
 * `confirmedQualifierIds`. They therefore carry the same material a 200 does
 * (`stage`, `nextStage`, `rule`, `ranking`) plus the error's `details`, whose
 * `previewHash` + `expectedQualifierCount` are exactly what the transition
 * dialog's mandatory-override mode has to submit. Re-deriving any of it from a
 * second request would race the very ranking the override is computed against.
 */
export const GET = route<{ id: string; stageId: string }>(
  "GET /api/tournaments/[id]/stages/[stageId]/qualifiers",
  // A 500 out of a preview is a real defect: route() logs it and alerts.
  { ns: "apiError" },
  async (_request, { id, stageId }) => {
    const tApi = await getTranslations("stagesApi");
    authed(await requireTournamentReadAccess(id));

    const target = await loadTransitionTarget(id, stageId, {
      requireActiveAndComplete: true,
    });
    if (isGuardFailure(target)) {
      return NextResponse.json(
        { code: target.code, error: tApi(target.messageKey) },
        { status: target.status },
      );
    }

    const { stage, nextStage, ctx } = target;
    const ranking = await rankStageFromContext(ctx);
    // A WAM of one group cuts a per-group rule as its plain top K (the close
    // cuts — and hashes — by the same rule).
    const rule = effectiveTransitionRule(target.rule, ranking, stage.pairingSystem);
    /**
     * Echoed unchanged on the 2xx body AND on the three 409s an arbiter escapes
     * with a manual qualifier list. Without it the transition dialog could not
     * offer the override it is told to offer: the names, the policy badge and —
     * decisively — the `previewHash` that `POST .../close` demands all live here,
     * and a second request could only re-derive a ranking that may have moved.
     */
    const context = {
      stage: {
        id: stage.id,
        index: stage.index,
        name: stage.name,
        // Carried for the dialog's entrant kind: on the 2xx path `preview.kind`
        // says it, but a mandatory-override 409 has no preview to read it from.
        pairingSystem: stage.pairingSystem,
      },
      nextStage: {
        id: nextStage.id,
        index: nextStage.index,
        name: nextStage.name,
        pairingSystem: nextStage.pairingSystem,
      },
      rule,
      // Full stage table so the dialog can draw the cut line in context
      // without a second request.
      ranking,
    };

    try {
      const preview = computeQualifiers({
        stageId: stage.id,
        nextStageId: nextStage.id,
        kind: entrantKind(stage.pairingSystem),
        rule,
        ranking,
      });

      return NextResponse.json({ ...preview, ...context });
    } catch (err) {
      // The three codes that mean "this cut cannot be resolved without an
      // arbiter" — all escaped identically by `confirmedQualifierIds` at close
      // time (see planStageClose, src/lib/stages/close-plan.ts), so all three
      // must hand the dialog the same material: the tied entrants (`details`),
      // the ranking to pick from, the rule for the policy badge and the
      // `previewHash` inside `details` that the close will be validated against.
      if (isArbiterResolvableStageError(err)) {
        return NextResponse.json(
          {
            code: `STAGE_${err.code}`,
            error: tApi(stageErrorMessageKey(err.code)),
            details: err.details,
            ...context,
          },
          { status: 409 },
        );
      }
      if (isStageError(err) && err.code === "NOT_IMPLEMENTED") {
        return NextResponse.json(
          {
            code: "STAGE_NOT_IMPLEMENTED",
            error: tApi("notImplementedTransition"),
            details: err.details,
          },
          { status: 409 },
        );
      }
      if (isStageError(err)) {
        return NextResponse.json(
          { code: `STAGE_${err.code}`, error: tApi(stageErrorMessageKey(err.code)) },
          { status: 409 },
        );
      }
      throw err;
    }
  },
);
