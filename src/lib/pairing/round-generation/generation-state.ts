import { readSwissGroups } from "@/lib/swiss-groups/assign";
import { isGroupKnockout } from "@/lib/wam/game-form";
import type { Stage, StageGroup, StagePairingSystem, Tournament } from "@/generated/prisma/client";
import { isLineupDivision } from "@/lib/league/lineup-mode";
import { db } from "@/lib/db";
import type { GenerationState } from "@/lib/blocks/generation";
import { checkPairingOrder, type PairingOrderViolations } from "@/lib/pairing/preflight-sort-check";
import { getSortCheckScope, hasStartingOrderViolation, type SortCheckScope } from "@/lib/pairing/sort-check-scope";
import { loadStageContext, type StageResolution } from "@/lib/stages/active-stage";
import { getStageEngine } from "@/lib/stages/registry";
import { findNextStage } from "@/lib/stages/transition";
import { implicitStageTypeMismatch } from "@/lib/stages/type-mismatch";
import { isStageError, type StageError } from "@/lib/stages/types";
import { unsupportedTeamOption } from "@/lib/team/system-options";
import {
  isKnockoutSystem,
  isRoundRobinSystem,
  isSystem,
  isTeamSystem,
} from "@/lib/tournament-types";
import { isCutSeededScoreStage, STAGE_ERROR_STATUS } from "./stage-support";

/** Everything the loader read, for the prelude to build its context from. */
export interface StageFacts {
  resolution: StageResolution;
  activeStage: Stage;
  stageSystem: StagePairingSystem;
  isMultiStage: boolean;
  nextStageAfterActive: Stage | null;
  isPlayoffRoundRobin: boolean;
  isKnockout: boolean;
  /** A WAM whose groups play a knockout each: its rounds are bracket rounds. */
  groupKnockout: boolean;
  isPlacement: boolean;
  rrMode: string | null;
  stageGroups: StageGroup[];
  sortScope: SortCheckScope;
  sortViolations: PairingOrderViolations | null;
  /**
   * The latest non-PENDING round read here — the round the next one follows
   * on (`RoundGenerationContext.predecessorRoundId`); null before round 1.
   */
  predecessorRoundId: string | null;
}

export type GenerationFacts =
  | { state: GenerationState; stage: StageFacts }
  /** A 409 stage-resolution error: `state.stageError` is set, there is no stage. */
  | { state: GenerationState; stage: null }
  /** A 5xx stage-resolution error: a broken pipeline invariant, not a block. */
  | { fatal: StageError; status: number };

/**
 * Read what decides whether the next round can be generated, in the order the
 * round-generation prelude has always read it (its route tests pin the query
 * order): stage resolution → cut-seeded slots → stage completion → stage
 * groups → the earliest unfinished round → the last paired round → the pre-R1
 * sort check → the active stage's round count.
 *
 * `resolveStage` is the only difference between the two callers: the POST
 * prelude passes `resolveOrCreateActiveStage` (may materialize or heal the
 * implicit stage), the readiness GET the read-only `previewActiveStage`.
 * Nothing else here writes.
 */
export async function loadGenerationState(
  tournament: Tournament,
  opts: {
    resolveStage: (tournament: Tournament) => Promise<StageResolution>;
    /** False skips the sort check (the unrated lottery shuffles on purpose). */
    runSortCheck: boolean;
    manual: boolean;
  },
): Promise<GenerationFacts> {
  const id = tournament.id;

  let resolution: StageResolution;
  try {
    resolution = await opts.resolveStage(tournament);
  } catch (err) {
    if (!isStageError(err)) throw err;
    console.error(
      `[rounds] stage resolution failed for tournament ${id} (${err.code}): ${err.message}`,
    );
    const status = STAGE_ERROR_STATUS[err.code];
    if (status !== 409) return { fatal: err, status };
    return {
      state: {
        tournamentStatus: tournament.status,
        stageError: { code: err.code },
        stageSystem: null,
        stageNotWired: false,
        stageTransitionPending: false,
        rrMode: null,
        isPlayoffRoundRobin: false,
        incompleteRound: null,
        nextRoundNumber: 1,
        sortCheck: null,
        roundsLimit: null,
        manual: opts.manual,
      },
      stage: null,
    };
  }

  const activeStage = resolution.stage;
  const groupKnockout = isGroupKnockout(tournament, activeStage.pairingSystem);
  const stageSystem = groupKnockout ? ("KNOCKOUT" as const) : activeStage.pairingSystem;
  const isMultiStage = resolution.stages.length > 1;
  // A terminal stage may carry an inert transitionRule (validatePipeline rule
  // 3), so "owes a transition" is `rule !== null AND a following stage`.
  const nextStageAfterActive = findNextStage(resolution.stages, activeStage);
  // The type and the single implicit stage disagree. Before round 1 the
  // resolver healed (or, read-only, previewed) the stage already, so what is
  // left is a started tournament: STAGE_TYPE_MISMATCH (pure, no query).
  const mismatchSystem = implicitStageTypeMismatch(resolution.stages, tournament.type);
  const typeMismatch = mismatchSystem
    ? { tournamentType: tournament.type, stageSystem: mismatchSystem }
    : null;

  // A team system set to an option it has not (KNOCKOUT_TEAM double
  // elimination, RR_TEAM Scheveningen / simultaneous), stored before the
  // settings refused it: KO_TEAM_DOUBLE_ELIMINATION / RR_TEAM_MODE_UNSUPPORTED.
  const teamOption = unsupportedTeamOption(stageSystem, {
    rrMode: (tournament as { rrMode?: string }).rrMode,
    koBracketFormat: tournament.koBracketFormat,
  });

  // Silence is the bug here: a Swiss/RR stage fed by a cut would pair the WHOLE
  // field instead of its StageSlot roster. The playoff round robin is the one
  // roster-scoped score stage that is wired. `entryRank` is only ever set by a
  // stage transition, so it is precisely "this roster came from a cut".
  const isPlayoffRoundRobin = activeStage.isPlayoff && isSystem(stageSystem, "ROUND_ROBIN");
  const stageNotWired = await isCutSeededScoreStage(activeStage, isMultiStage);

  // Multi-stage only: never pair past a finished stage that still owes its
  // transition. Single-stage tournaments rely on the round budget instead.
  // Judged for a cut-seeded stage too: its rounds are made by hand, and a
  // finished one owes its transition like any other.
  let stageTransitionPending = false;
  if (isMultiStage && activeStage.transitionRule !== null && nextStageAfterActive) {
    const stageCtx = await loadStageContext(tournament, activeStage);
    stageTransitionPending = await getStageEngine(activeStage.pairingSystem).isComplete(stageCtx);
  }

  const rrMode = isRoundRobinSystem(stageSystem)
    ? ((tournament as { rrMode?: string }).rrMode ?? "standard")
    : null;

  // Grouped round-robin stages: queried for the round-robin systems only, empty
  // for every classic round robin.
  const stageGroups =
    rrMode !== null || (isSystem(stageSystem, "SWISS") && readSwissGroups(activeStage.config) !== null)
      ? await db.stageGroup.findMany({
          where: { stageId: activeStage.id },
          orderBy: { index: "asc" },
        })
      : [];

  // Every started round must be COMPLETED (a manual round robin adds rounds
  // one by one and skips the check).
  let incompleteRound: { roundNumber: number; postponed?: number } | null = null;
  if (rrMode !== "manual") {
    // Team leagues, Phase 3: for a team system the round's postponed matches
    // still open (`TeamPairing.postponedFrom`, a board without a result) come
    // with it — the block stays (the engine pairs from the results) and its
    // reason names them. Individual rounds have no match.
    const row = await db.round.findFirst({
      where: { tournamentId: id, status: { notIn: ["COMPLETED", "PENDING"] } },
      // The earliest one: a round robin / WAM has every scheduled round PAIRED.
      orderBy: { roundNumber: "asc" },
      ...(isTeamSystem(stageSystem)
        ? {
            include: {
              teamPairings: {
                where: {
                  postponedFrom: { not: null },
                  boardPairings: { some: { result: "NOT_PLAYED" as const, blackPlayerId: { not: null } } },
                },
                select: { id: true },
              },
            },
          }
        : {}),
    });
    if (row) {
      const postponed = (row as { teamPairings?: readonly unknown[] }).teamPairings?.length ?? 0;
      incompleteRound = postponed > 0 ? { roundNumber: row.roundNumber, postponed } : { roundNumber: row.roundNumber };
    }
  }

  // Next round number: after the last non-PENDING round (PENDING rounds come
  // from a backup restore / TRF import and are not "played").
  const lastPairedRound = await db.round.findFirst({
    where: { tournamentId: id, status: { not: "PENDING" } },
    orderBy: { roundNumber: "desc" },
  });
  const nextRoundNumber = (lastPairedRound?.roundNumber ?? 0) + 1;

  // A round robin in an automatic mode past round 1 that holds rounds paired
  // by another system (converted mid-event): its Berger schedule would force
  // rematches (RR_SCHEDULE_FORCES_REMATCHES). Read only on that path.
  let mixedHistory = false;
  if (isRoundRobinSystem(stageSystem) && rrMode !== "manual" && !isPlayoffRoundRobin && nextRoundNumber > 1) {
    const foreign = await db.round.count({
      where: {
        tournamentId: id,
        status: { not: "PENDING" },
        AND: [{ pairingSystem: { not: null } }, { pairingSystem: { not: stageSystem } }],
      },
    });
    mixedHistory = (foreign ?? 0) > 0;
  }

  // Pre-R1 sort check (a no-op past round 1). Type-aware: only the checks
  // where `startingRank` decides round 1 run (getSortCheckScope).
  // See docs/plans/pre-r1-sort-transparency.md.
  const sortSettings = {
    rrSortOrder: (tournament as { rrSortOrder?: string }).rrSortOrder,
    rrMode: (tournament as { rrMode?: string }).rrMode,
    grouped: stageGroups.length > 0,
    leagueLineups: isLineupDivision(tournament),
  };
  const sortScope = getSortCheckScope(tournament.type, sortSettings);
  const sortViolations = opts.runSortCheck
    ? await checkPairingOrder(
        id,
        tournament.type,
        tournament.sortingDisplay,
        nextRoundNumber,
        sortSettings,
      )
    : null;

  // Round budget. KO and placement brackets derive their length from the
  // bracket. A multi-stage pipeline bounds the ACTIVE stage by its own
  // `rounds` (numbering is continuous across stages); a single-stage
  // tournament keeps `nextRoundNumber > tournament.rounds`. A pipeline stage
  // with `rounds = 0` falls back to the tournament total.
  const isKnockout = isKnockoutSystem(stageSystem);
  const isPlacement = isSystem(stageSystem, "PLACEMENT_BRACKET");
  let roundsLimit: GenerationState["roundsLimit"] = null;
  if (!isKnockout && !isPlacement) {
    if (isMultiStage && activeStage.rounds > 0) {
      const stageRoundsSoFar = await db.round.count({
        where: { tournamentId: id, stageId: activeStage.id, status: { not: "PENDING" } },
      });
      roundsLimit = { limit: activeStage.rounds, reached: stageRoundsSoFar >= activeStage.rounds };
    } else {
      roundsLimit = { limit: tournament.rounds, reached: nextRoundNumber > tournament.rounds };
    }
  }

  return {
    state: {
      tournamentStatus: tournament.status,
      stageError: null,
      stageSystem,
      stageNotWired,
      stageTransitionPending,
      rrMode,
      mixedHistory,
      typeMismatch,
      unsupportedTeamOption: teamOption,
      isPlayoffRoundRobin,
      incompleteRound,
      nextRoundNumber,
      sortCheck: sortViolations
        ? {
            violations: sortViolations,
            // The criterion the order was checked against — the tournament's
            // one `sortingDisplay` setting (also what "sort now" uses).
            criterion: tournament.sortingDisplay,
            fideRatingType: tournament.fideRatingType,
            fideRelevant: sortScope.fideRelevant,
            fideModeActive: tournament.fideMode === "ACTIVE",
            // FIDE C.04.2: under FIDE mode a Swiss round 1 is never paired from
            // an unsorted list (the board order inside a team is a DSB rule).
            fideBlocksForcedStart:
              tournament.fideMode === "ACTIVE" &&
              sortScope.fideRelevant &&
              hasStartingOrderViolation(sortViolations),
          }
        : null,
      roundsLimit,
      manual: opts.manual,
    },
    stage: {
      resolution,
      activeStage,
      stageSystem,
      isMultiStage,
      nextStageAfterActive,
      isPlayoffRoundRobin,
      isKnockout,
      groupKnockout,
      isPlacement,
      rrMode,
      stageGroups,
      sortScope,
      sortViolations,
      predecessorRoundId: lastPairedRound?.id ?? null,
    },
  };
}
