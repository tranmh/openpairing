import type { Tournament } from "@/generated/prisma/client";
import { db as defaultDb } from "@/lib/db";
import { loadStageContext, resolveActiveStage } from "./active-stage";
import { getStageEngine } from "./registry";
import { loadEntrantNames } from "./standings";
import { findNextStage } from "./transition";
import { entrantKind } from "@/lib/tournament-types";
import { isStageError, type StageExecutor } from "./types";

/**
 * What the arbiter's manage surface (`/tournaments/[id]/pairings`) needs to know
 * about a stage pipeline (Phase 9, docs/plans/multi-stage-pipeline.md
 * §Transition flow (arbiter)).
 *
 * Deliberately cheap and fail-soft:
 *
 * - one `stage.findMany` for every tournament. A **single-stage** tournament —
 *   i.e. every classic one after the Phase-1 backfill — returns immediately with
 *   `multiStage: false` and the page renders literally nothing new (no stepper,
 *   no CTA, no name map, no engine call). That is the zero-DOM-change guarantee.
 * - a broken pipeline never breaks the pairings page. `resolveActiveStage`
 *   throws on NO_STAGES / AMBIGUOUS_ACTIVE_STAGE / ALL_STAGES_COMPLETED; the
 *   authoritative complaint about those belongs to `POST /rounds`, which is what
 *   the arbiter is about to press. Here they degrade to "no CTA".
 */
export interface StageSummary {
  id: string;
  index: number;
  name: string;
  pairingSystem: string;
  status: "PENDING" | "ACTIVE" | "COMPLETED";
  isPlayoff: boolean;
  /** Rounds stamped with this stage, any status. Drives the reopen affordance. */
  roundCount: number;
  /**
   * PLANNED rounds of this stage (`Stage.rounds`; 0 = derived, i.e. a bracket).
   * The per-stage round budget the pairings views compare against — not
   * `Tournament.rounds`, which is the whole pipeline's length.
   */
  rounds: number;
}

export interface StageTransitionReady {
  stageId: string;
  stageName: string;
  nextStageId: string;
  nextStageName: string;
  /** `individual` → the name map holds players, `team` → teams. */
  kind: "individual" | "team";
}

export interface StagePipelineSummary {
  multiStage: boolean;
  stages: StageSummary[];
  activeStageId: string | null;
  /**
   * Set when the stage being played is finished AND owes a transition, i.e. the
   * arbiter's next action is "close the stage", not "generate the next round".
   *
   * Same predicate the rounds route refuses generation on (`transitionRule !==
   * null AND findNextStage(...) !== null AND engine.isComplete(...)`) — a
   * terminal stage's inert rule must not raise the CTA.
   */
  transitionReady: StageTransitionReady | null;
  /** entrantId → display name, only populated when `transitionReady` is set. */
  entrantNames: Record<string, string>;
  /**
   * The system a single-stage tournament's one stage pairs (null: none, or a
   * pipeline). A lone authored stage or a mismatched implicit one may pair
   * another system than the type; the pairings page passes it as the system
   * in effect (final review, finding 9).
   */
  loneStageSystem: string | null;
}

const EMPTY: StagePipelineSummary = {
  multiStage: false,
  stages: [],
  activeStageId: null,
  transitionReady: null,
  entrantNames: {},
  loneStageSystem: null,
};

export async function loadStagePipelineSummary(
  tournament: Tournament,
  client: StageExecutor = defaultDb,
): Promise<StagePipelineSummary> {
  const rows = await client.stage.findMany({
    where: { tournamentId: tournament.id },
    orderBy: { index: "asc" },
    include: { _count: { select: { roundsList: true } } },
  });

  if (rows.length <= 1) return { ...EMPTY, loneStageSystem: rows[0]?.pairingSystem ?? null };

  const stages: StageSummary[] = rows.map((stage) => ({
    id: stage.id,
    index: stage.index,
    name: stage.name,
    pairingSystem: stage.pairingSystem,
    status: stage.status,
    isPlayoff: stage.isPlayoff,
    roundCount: stage._count.roundsList,
    rounds: stage.rounds,
  }));

  let activeStageId: string | null = null;
  let transitionReady: StageTransitionReady | null = null;

  try {
    const resolution = await resolveActiveStage(tournament.id, client);
    const active = resolution.stage;
    activeStageId = active.id;

    const next = findNextStage(resolution.stages, active);
    if (active.transitionRule !== null && next) {
      const ctx = await loadStageContext(tournament, active, client);
      if (await getStageEngine(active.pairingSystem).isComplete(ctx)) {
        transitionReady = {
          stageId: active.id,
          stageName: active.name,
          nextStageId: next.id,
          nextStageName: next.name,
          kind: entrantKind(active.pairingSystem),
        };
      }
    }
  } catch (err) {
    if (!isStageError(err)) throw err;
    // A pipeline that cannot resolve an active stage has no CTA to offer; the
    // stepper still renders what the pipeline looks like, which is exactly the
    // information an arbiter needs to understand the 409 they are about to get.
  }

  const entrantNames = transitionReady
    ? await loadEntrantNames(tournament.id, transitionReady.kind, client)
    : {};

  return { multiStage: true, stages, activeStageId, transitionReady, entrantNames, loneStageSystem: null };
}

// Display names for the transition dialog come from `loadEntrantNames`
// (src/lib/stages/standings.ts) — the same bounded query the read surfaces use,
// deliberately including INACTIVE players: a withdrawn entrant still appears in the
// stage table (flagged, never a qualifier), and an unnamed row would be the least
// helpful possible rendering of "why did this player not advance".
