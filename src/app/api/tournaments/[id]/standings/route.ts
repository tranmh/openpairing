import { isClassicSingleStage } from "@/lib/stages/type-mismatch";
import { NextResponse } from "next/server";
import { requireTournamentReadAccess } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { loadClassicStandings } from "@/lib/standings/classic-standings";
import { loadFinalRanking } from "@/lib/stages/final-ranking";
import { pickActiveStage } from "@/lib/stages/active-stage";
import { loadStageStandings, loadEntrantNames } from "@/lib/stages/standings";
import { isStageError } from "@/lib/stages/types";
import { getTranslations } from "next-intl/server";
import { standingsQuerySchema } from "@/lib/validations/standings-query";
import { errorResponse } from "@/lib/api-error";
import { authed, route } from "@/lib/api/route";

/**
 * Standings, optionally scoped to one stage of a pipeline or combined across the
 * whole pipeline (docs/plans/multi-stage-pipeline.md §API surface).
 *
 * Three modes, and the FIRST one is the contract every existing client relies on:
 *
 * - **No `stageId`, no `view`, single-stage tournament** → byte-identical to what
 *   this route returned before the stage pipeline existed. Same branches (WAM / KO /
 *   team KO / team / individual), same payload, no extra key. Every classic
 *   tournament is single-stage after the Phase-1 backfill, so this is the
 *   overwhelmingly common path and it must not move.
 *   `?stageId=` naming that one stage answers the same, plus the `stages`
 *   summary, when the stage IS the tournament (the type's own system, no
 *   groups: `isClassicSingleStage`); a mismatched or grouped lone stage
 *   answers like a pipeline stage (below), with or without `stageId`.
 * - **No `stageId`, no `view`, multi-stage pipeline** → the ACTIVE stage's
 *   standings plus a `stages` summary, so a client can render the tab strip from
 *   one request. Defaulting to the whole-tournament table instead would fold a
 *   knockout's games into the qualifier's Buchholz — round numbering is continuous
 *   across stages, so "all rounds" is never a meaningful scope for a pipeline.
 * - **`view=final`** → the combined Endstand (`src/lib/stages/final-ranking.ts`),
 *   with `status: "PARTIAL"` until the terminal stage is COMPLETED. The status is
 *   part of the payload rather than a 409 on purpose: a live view legitimately wants
 *   the partial table, and a publishing client checks the status.
 */

interface StandingsStageSummary {
  id: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: string;
  isPlayoff: boolean;
}

export const GET = route<{ id: string }>(
  "GET /api/tournaments/[id]/standings",
  {
    ns: "common",
    // A stage-level failure (EMPTY_ROSTER on a pipeline whose transition was
    // reverted, an unwired system) is the caller's problem to understand, not an
    // internal error — answer 409 with the stage's own sentence.
    onError: async (err) => {
      if (isStageError(err)) {
        const tStages = await getTranslations("stagesApi");
        return NextResponse.json(
          { error: tStages("pipelineInvalid"), code: err.code, details: err.details },
          { status: 409 },
        );
      }
    },
  },
  async (request, { id }) => {
    const tc = await getTranslations("common");
    const tApi = await getTranslations("tournamentApi");
    const tStages = await getTranslations("stagesApi");
    authed(await requireTournamentReadAccess(id));

    // requireTournamentAccess only selects { id, createdById }; refetch the
    // type so the per-format branches below can dispatch correctly.
    const tournament = await db.tournament.findUnique({
      where: { id },
      select: { id: true, type: true },
    });
    if (!tournament) {
      // Should be unreachable because requireTournamentAccess already 404s,
      // but the type guard keeps the linter and TS happy without forcing a
      // non-null assertion on the dispatch chain below.
      return errorResponse(500, tc("internalServerError"), {
        route: "GET /api/tournaments/[id]/standings",
      });
    }

    const url = new URL(request.url);
    const rawQuery = {
      ...(url.searchParams.get("round") !== null
        ? { round: url.searchParams.get("round") as string }
        : {}),
      ...(url.searchParams.get("stageId") !== null
        ? { stageId: url.searchParams.get("stageId") as string }
        : {}),
      ...(url.searchParams.get("view") !== null
        ? { view: url.searchParams.get("view") as string }
        : {}),
    };
    const parsed = standingsQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      // `round` keeps its own long-standing message (and its 400) so no existing
      // client has to learn a new error shape for an input it already handles.
      const roundIssue = parsed.error.issues.some(
        (issue) => issue.path[0] === "round",
      );
      return NextResponse.json(
        roundIssue
          ? { error: tApi("invalidRoundParameter") }
          : { error: tc("validationFailed"), details: parsed.error.issues },
        { status: 400 },
      );
    }
    const { round: upToRound, stageId, view } = parsed.data;

    const stages = await db.stage.findMany({
      where: { tournamentId: id },
      orderBy: { index: "asc" },
    });
    const stageSummaries: StandingsStageSummary[] = stages.map((stage) => ({
      id: stage.id,
      index: stage.index,
      name: stage.name,
      pairingSystem: stage.pairingSystem,
      status: stage.status,
      isPlayoff: stage.isPlayoff,
    }));

    if (view === "final") {
      const full = await db.tournament.findUnique({ where: { id } });
      if (!full) {
        return errorResponse(500, tc("internalServerError"), {
          route: "GET /api/tournaments/[id]/standings",
        });
      }
      const ranking = await loadFinalRanking(full, db);
      const entrantNames = await loadEntrantNames(id, ranking.kind, db);
      return NextResponse.json({ view: "final", ...ranking, entrantNames });
    }

    // The one stage of a single-stage tournament that IS the tournament (the
    // type's own system, no groups: `isClassicSingleStage`) answers its
    // stageId the classic way below, as the request without it, plus the
    // `stages` summary (decision 2026-12-13, open-issues A13; review F3 —
    // the stage loader's one score table would drop the WAM groups and the
    // knockout tables). A mismatched or grouped lone stage keeps its stage
    // answer.
    // Final review, finding 1: the request without stageId follows the same
    // rule — a lone stage that is not the tournament (mismatched, grouped)
    // answers its stage, as `?stageId=` of it does.
    const loneStage = stages.length === 1 ? stages[0] : null;
    const classicLone =
      loneStage !== null &&
      isClassicSingleStage(stages, tournament.type, await db.stageGroup.count({ where: { stageId: loneStage.id } }));
    const implicitStage = classicLone && loneStage.id === stageId;
    const scopedStageId = stageId ?? (loneStage && !classicLone ? loneStage.id : undefined);
    if (scopedStageId && !implicitStage) {
      const stage = stages.find((candidate) => candidate.id === scopedStageId);
      if (!stage) {
        return NextResponse.json(
          { error: tStages("stageNotFound") },
          { status: 404 },
        );
      }
      const full = await db.tournament.findUnique({ where: { id } });
      if (!full) {
        return errorResponse(500, tc("internalServerError"), {
          route: "GET /api/tournaments/[id]/standings",
        });
      }
      const standings = await loadStageStandings(full, stage, {
        upToRound,
        client: db,
      });
      return NextResponse.json({ ...standings, stages: stageSummaries });
    }

    if (stages.length > 1) {
      // Default for a pipeline: the stage currently on show. `resolveActiveStage`
      // is deliberately not used — it throws on an inconsistent pipeline, and a
      // read endpoint must degrade to "the last stage" rather than 500.
      const active = pickActiveStage(stages, {
        single: "none",
        onAmbiguous: "first",
        onAllCompleted: "last",
      })!;
      const full = await db.tournament.findUnique({ where: { id } });
      if (!full) {
        return errorResponse(500, tc("internalServerError"), {
          route: "GET /api/tournaments/[id]/standings",
        });
      }
      const standings = await loadStageStandings(full, active, {
        upToRound,
        client: db,
      });
      return NextResponse.json({ ...standings, stages: stageSummaries });
    }

    // Single-stage tail: the type-specific calculators, with `upToRound` going to
    // the score calculators only (`(id, undefined)` when no round was given).
    const { standings } = await loadClassicStandings(id, tournament.type, {
      round: upToRound,
    });
    // A caller that named the implicit stage also gets the tab strip's
    // summary; the answer without stageId stays exactly the calculator's.
    return NextResponse.json(implicitStage ? { ...standings, stages: stageSummaries } : standings);
  },
);
