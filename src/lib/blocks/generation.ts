/**
 * Why the next round cannot be generated right now — the one pure answer
 * shared by the round-generation prelude (POST /api/tournaments/[id]/rounds)
 * and the readiness panel (GET …/rounds/next/readiness), so the panel and the
 * server cannot disagree (docs/plans/arbiter-flexibility.md, Phase 1).
 *
 * The state is loaded by `loadGenerationState`
 * (src/lib/pairing/round-generation/generation-state.ts). Blocks that only a
 * generator can see (too few participants, missing groups, a tied KO match,
 * unrated players in round 1, …) are the refusals of the per-type planner
 * (`plan<X>()`, src/lib/pairing/round-generation/dispatch.ts): the POST and
 * the preview meet them when they plan, and the readiness GET runs the same
 * planner in check mode (`checkRoundGeneration`), so all three report the
 * same block. Only an engine that finds no pairing (ENGINE_FAILED) is known
 * after the engine ran: the preview and the POST report it, readiness cannot.
 */
import type { StagePairingSystem } from "@/generated/prisma/client";
import { isSystem } from "@/lib/tournament-types";
import type { UnsupportedTeamOption } from "@/lib/team/system-options";
import type { BlockCode, WorkaroundId } from "./definitions";
import type { BlockInstance } from "./response";

export interface SortCheckFinding {
  violations: unknown;
  criterion: string;
  fideRatingType: string | null | undefined;
  fideRelevant: boolean;
  fideModeActive: boolean;
  /**
   * FIDE mode is active and the list breaks the FIDE starting order (players
   * or team order, not the board order inside a team): accepting the sort
   * block would meet FIDE_UNSORTED_START.
   */
  fideBlocksForcedStart?: boolean;
}

export interface GenerationState {
  tournamentStatus: string;
  /**
   * A 409 stage-resolution error (`ALL_STAGES_COMPLETED`): nothing after the
   * stage can be judged, so the stage fields below are empty.
   */
  stageError: { code: string } | null;
  /** Pairing system of the active stage (what the next round will be paired as); null after a stage error. */
  stageSystem: StagePairingSystem | null;
  /**
   * A cut-seeded Swiss / round-robin stage, whose generation is not wired yet
   * (the engines pair the whole field); a round made by hand serves it.
   */
  stageNotWired: boolean;
  /** Multi-stage: the active stage is finished and owes its transition. */
  stageTransitionPending: boolean;
  /** `rrMode` for the two round-robin systems, null otherwise. */
  rrMode: string | null;
  isPlayoffRoundRobin: boolean;
  /** The earliest started round that is not COMPLETED (null for manual round robin, which skips the check). */
  /** `postponed`: team rounds — open matches of the round that were postponed (Phase 3). */
  incompleteRound: { roundNumber: number; postponed?: number } | null;
  nextRoundNumber: number;
  /** Pre-R1 sort check finding, null when the list is fine or the check did not run. */
  sortCheck: SortCheckFinding | null;
  /** Round budget, null for bracket systems (KO / placement), whose length is derived. */
  roundsLimit: { limit: number; reached: boolean } | null;
  /**
   * A hand-made round (`?manual=1`, docs/plans/arbiter-flexibility.md Phase 2):
   * an unfinished earlier round and a finished round-robin / WAM schedule
   * become acknowledgeable (`BlockInstance.manual`). Nothing else changes.
   */
  manual: boolean;
  /**
   * A round of the tournament was paired by another system (a round robin
   * converted mid-event, docs/plans/arbiter-flexibility.md Phase 3). Only
   * read for a round robin in an automatic mode past round 1.
   */
  mixedHistory?: boolean;
  /**
   * The request accepted the sort block (`acknowledge` / `?force=1`): false
   * for a generation without it, absent for the readiness answer (which has
   * no request and reports what accepting it would meet).
   */
  sortAcknowledged?: boolean;
  /**
   * `?unratedLottery=1` (round-1 draw without ratings): whether it applies here
   * (a Swiss system, round 1, the "rating required" policy) and whether FIDE
   * mode forbids it. Null / absent without the flag.
   */
  unratedLottery?: { applicable: boolean; fideModeActive: boolean } | null;
  /**
   * The tournament type and its single implicit stage's system disagree on a
   * started tournament (`implicitStageTypeMismatch`; before round 1 the stage
   * is healed instead). Null / absent when they agree.
   */
  typeMismatch?: { tournamentType: string; stageSystem: StagePairingSystem } | null;
  /**
   * A team system set to an option it does not have (`unsupportedTeamOption`,
   * src/lib/team/system-options.ts): KNOCKOUT_TEAM with double elimination,
   * RR_TEAM in the Scheveningen / simultaneous mode. Stored before the
   * settings refused them. Null / absent when the settings fit.
   */
  unsupportedTeamOption?: UnsupportedTeamOption | null;
}

/**
 * Every block on the way to the next round, in the prelude's guard order.
 * Empty when the next round can be generated (as far as the prelude can tell).
 */
export function explainGenerationBlockers(state: GenerationState): BlockInstance[] {
  const blocks: BlockInstance[] = [];

  if (state.tournamentStatus === "COMPLETED") {
    blocks.push({
      code: "TOURNAMENT_COMPLETED",
      error: { ns: "tournamentApi", key: "tournamentAlreadyCompleted" },
    });
  }

  if (state.stageError) {
    // Stage resolution failed: there is no stage to judge the rest against.
    blocks.push({
      code: "STAGES_ALL_COMPLETED",
      legacyCode: `STAGE_${state.stageError.code}`,
      error: { ns: "tournamentApi", key: "tournamentAlreadyCompleted" },
    });
    return blocks;
  }

  if (state.typeMismatch && !state.manual) {
    // The type says one system, the stage pairs by another (a conversion
    // that rewrote only the type, a restored backup). Every later guard
    // (open round, finished schedule, round budget) is judged against a
    // system the repair replaces, so this block answers alone. A round made
    // by hand pairs nothing automatically: it is not stopped.
    const { tournamentType, stageSystem } = state.typeMismatch;
    return [
      {
        code: "STAGE_TYPE_MISMATCH",
        error: { ns: "tournamentApi", key: "stageTypeMismatch" },
        params: { type: tournamentType, system: stageSystem },
      },
    ];
  }

  if (state.unsupportedTeamOption) {
    const block = unsupportedTeamOptionBlock(state.unsupportedTeamOption);
    // A team double elimination has no bracket even by hand (manual.ts); a
    // round made by hand of a team round robin is paired by the arbiter, so
    // the mode is no matter there.
    if (block.code === "KO_TEAM_DOUBLE_ELIMINATION" || !state.manual) blocks.push(block);
  }

  if (state.stageNotWired) {
    // The engine is refused (way out: a round made by hand); a round made by
    // hand accepts it — seeded with the stage's roster (manual.ts).
    blocks.push({
      code: "STAGE_SYSTEM_NOT_WIRED",
      legacyCode: "STAGE_SYSTEM_NOT_WIRED",
      error: { ns: "stagesApi", key: "stageSystemNotYetSupported" },
      ...(state.manual
        ? { manual: true, params: { next: state.nextRoundNumber }, workarounds: [] }
        : { workarounds: ["pairManually"] }),
    });
  }

  if (state.stageTransitionPending) {
    blocks.push({
      code: "STAGE_TRANSITION_PENDING",
      legacyCode: "STAGE_TRANSITION_PENDING",
      error: { ns: "stagesApi", key: "stageTransitionPending" },
    });
  }

  if (state.incompleteRound) {
    const roundNumber = state.incompleteRound.roundNumber;
    blocks.push({
      code: "PREVIOUS_ROUND_INCOMPLETE",
      ...(state.manual ? { manual: true } : {}),
      error: { ns: "tournamentApi", key: "roundNotCompletedYet", params: { roundNumber } },
      params: {
        roundNumber,
        ...(state.manual ? { next: state.nextRoundNumber } : {}),
        ...(state.incompleteRound.postponed ? { postponed: state.incompleteRound.postponed } : {}),
      },
      // Team leagues (Phase 3): the open match was postponed — it must be
      // played (or decided) before the engine can pair the next round.
      ...(state.incompleteRound.postponed ? { note: "postponedMatch" as const } : {}),
      workaroundParams: {
        enterResults: { roundNumber },
        forceCompleteRound: { roundNumber },
      },
    });
  }

  if (state.sortCheck) {
    const { violations, criterion, fideRatingType, fideRelevant, fideModeActive } = state.sortCheck;
    blocks.push({
      code: "PARTICIPANTS_NOT_SORTED",
      legacyCode: "PARTICIPANTS_NOT_SORTED",
      error: { ns: "pairing", key: "participantsNotSorted" },
      // The sort-warning dialog reads these (src/components/pairing/sort-warning-dialog.tsx).
      extra: { violations, criterion, fideRatingType, fideRelevant, fideModeActive },
    });
    // Under FIDE mode "pair as it stands" is not on offer: a request that
    // accepted the sort block meets this one (the dialog itself only offers
    // "sort now" then). Not for a request without the acknowledgement, which
    // still answers the sort block first so the sort dialog opens.
    if (state.sortCheck.fideBlocksForcedStart && state.sortAcknowledged !== false) {
      blocks.push({
        code: "FIDE_UNSORTED_START",
        legacyCode: "FIDE_MODE_LOCKED",
        error: { ns: "tournamentApi", key: "fideModeUnsortedStartBlocked" },
      });
    }
  }

  // A cut-seeded round-robin stage never had a schedule: its rounds are made
  // by hand (STAGE_SYSTEM_NOT_WIRED), its planned rounds are the stage budget.
  const scheduleGenerated = !state.stageNotWired && isScheduleAlreadyGenerated(state);

  // A round robin / WAM schedule's length follows from the field, so raising
  // the round budget would not help: only the schedule block is shown.
  if (state.roundsLimit?.reached && !scheduleGenerated) {
    const rounds = state.roundsLimit.limit;
    blocks.push({
      code: "ROUNDS_LIMIT_REACHED",
      error: { ns: "tournamentApi", key: "tournamentRoundsLimit", params: { rounds } },
      params: { rounds, next: rounds + 1 },
    });
  }

  if (scheduleGenerated && state.mixedHistory && !state.manual) {
    // A converted round robin set back to an automatic mode: a Berger
    // schedule from round 1 would make players who already met play again.
    blocks.push({
      code: "RR_SCHEDULE_FORCES_REMATCHES",
      error: { ns: "tournamentApi", key: "rrScheduleForcesRematches" },
    });
  } else if (scheduleGenerated) {
    // A hand-made round is appended after the schedule: the planned number of
    // rounds grows to cover it (`rounds`, what the override writes).
    const manualFields = state.manual
      ? {
          manual: true,
          params: {
            next: state.nextRoundNumber,
            rounds: Math.max(state.roundsLimit?.limit ?? 0, state.nextRoundNumber),
          },
        }
      : {};
    blocks.push({
      code: "SCHEDULE_ALREADY_GENERATED",
      ...manualFields,
      error: {
        ns: "tournamentApi",
        key: isSystem(state.stageSystem, "WAM") ? "wamRoundsAlreadyGenerated" : "roundRobinAlreadyGenerated",
      },
    });
  }

  // The round-1 lottery without ratings (docs/plans/unrated-lottery-round-one.md).
  if (state.unratedLottery) {
    if (!state.unratedLottery.applicable) {
      blocks.push(unratedLotteryNotApplicableBlock());
    } else if (state.unratedLottery.fideModeActive) {
      blocks.push({
        code: "FIDE_UNRATED_LOTTERY",
        legacyCode: "FIDE_MODE_LOCKED",
        error: { ns: "tournamentApi", key: "fideModeActionBlocked" },
      });
    }
  }

  return blocks;
}

/**
 * A team system set to an option it does not have (altbach-day FINDING-17 /
 * FINDING-18): KO_TEAM_DOUBLE_ELIMINATION, RR_TEAM_MODE_UNSUPPORTED. Class
 * ii; the way out is the settings, where the option is set to single
 * elimination / the standard round robin.
 */
export function unsupportedTeamOptionBlock(option: UnsupportedTeamOption): BlockInstance {
  return option.option === "DOUBLE_ELIMINATION"
    ? {
        code: "KO_TEAM_DOUBLE_ELIMINATION",
        error: { ns: "tournamentApi", key: "doubleEliminationTeamNotImplemented" },
      }
    : {
        code: "RR_TEAM_MODE_UNSUPPORTED",
        error: { ns: "tournamentApi", key: "rrTeamModeNotSupported", params: { mode: option.mode } },
        params: { mode: option.mode },
      };
}

/**
 * The lottery where it does not apply: not a Swiss system, not round 1, not
 * the "rating required" policy — or, found when it is drawn, nobody unrated.
 */
export function unratedLotteryNotApplicableBlock(): BlockInstance {
  return {
    code: "UNRATED_LOTTERY_NOT_APPLICABLE",
    legacyCode: "UNRATED_LOTTERY_NOT_APPLICABLE",
    error: { ns: "tournamentApi", key: "unratedLotteryNotApplicable" },
  };
}

/**
 * Refusals only a per-type generator can see, by their `tournamentApi` key:
 * too few participants (individual / team), missing groups (WAM, a
 * Scheveningen round robin) or a WAM group of one player, a missing
 * simultaneous host, a bracket round without a result to advance. Class ii;
 * the workaround points at the list that has to change.
 */
export const GENERATOR_REFUSALS = {
  minOneActivePlayerRequired: { code: "NOT_ENOUGH_PARTICIPANTS", workarounds: ["openPlayers"] },
  minTwoActivePlayersRequired: { code: "NOT_ENOUGH_PARTICIPANTS", workarounds: ["openPlayers"] },
  // A 1-against-1 match: two players, no more and no fewer.
  matchNeedsTwoPlayers: { code: "NOT_ENOUGH_PARTICIPANTS", workarounds: ["openPlayers"] },
  // Double elimination with a split start: too few in one of the brackets.
  koSplitNeedsTwoPerBracket: { code: "NOT_ENOUGH_PARTICIPANTS", workarounds: ["openPlayers", "openSettings"] },
  minThreePlayersForRoundRobin: { code: "NOT_ENOUGH_PARTICIPANTS", workarounds: ["openPlayers"] },
  minTwoTeamsRequired: { code: "NOT_ENOUGH_PARTICIPANTS", workarounds: ["openTeams"] },
  minThreeTeamsForRoundRobin: { code: "NOT_ENOUGH_PARTICIPANTS", workarounds: ["openTeams"] },
  minTwoTeamsWithMembersRequired: { code: "NOT_ENOUGH_PARTICIPANTS", workarounds: ["openTeams"] },
  playersInGroupsRequired: { code: "GROUPS_INCOMPLETE", workarounds: ["openPlayers", "pairManually"] },
  playersWithoutGroup: { code: "GROUPS_INCOMPLETE", workarounds: ["openPlayers", "pairManually"] },
  wamPlayersNeedGroup: { code: "GROUPS_INCOMPLETE", workarounds: ["openPlayers", "pairManually"] },
  wamNoGroupsFound: { code: "GROUPS_INCOMPLETE", workarounds: ["openPlayers", "pairManually"] },
  wamGroupsHaveNoMembers: { code: "GROUPS_INCOMPLETE", workarounds: ["openPlayers", "pairManually"] },
  hostPlayerRequired: { code: "RR_HOST_REQUIRED", workarounds: ["chooseRrHost", "pairManually"] },
  hostPlayerNotInTournament: { code: "RR_HOST_REQUIRED", workarounds: ["chooseRrHost", "pairManually"] },
  // A WAM group of one player: its round robin has no game (FINDING-29).
  wamGroupTooSmall: { code: "GROUPS_INCOMPLETE", workarounds: ["openPlayers", "pairManually"] },
  // A bracket round to advance from without a result to advance (knockout, placement).
  noResultsToAdvance: { code: "KO_NOTHING_TO_ADVANCE", workarounds: ["openPairings", "pairManually"] },
  noCompletedRoundToAdvance: { code: "KO_NOTHING_TO_ADVANCE", workarounds: ["openPairings", "pairManually"] },
  // A team round robin's draw numbers (team leagues, Phase 3) outside the
  // table or one number twice: the draw numbers have to be set again.
  drawNumbersInvalid: { code: "DRAW_NUMBERS_INVALID", workarounds: ["openTeams"] },
  // Draw numbers or schedule options in a grouped team round-robin stage,
  // which has no single table to apply them to (Phase 3 review finding 15).
  scheduleOptionsGroupedStage: { code: "SCHEDULE_OPTIONS_GROUPED_STAGE", workarounds: ["openTeams", "openSettings"] },
} as const satisfies Record<string, { code: BlockCode; workarounds: readonly WorkaroundId[] }>;

export type GeneratorRefusalKey = keyof typeof GENERATOR_REFUSALS;

/** The `tournamentApi` keys of `GENERATOR_REFUSALS`, for the i18n key test. */
export const GENERATOR_REFUSAL_KEYS = Object.keys(GENERATOR_REFUSALS) as GeneratorRefusalKey[];

export function generatorRefusalBlock(
  key: GeneratorRefusalKey,
  params?: Record<string, string | number>,
): BlockInstance {
  const refusal = GENERATOR_REFUSALS[key];
  return {
    code: refusal.code,
    error: { ns: "tournamentApi", key, ...(params ? { params } : {}) },
    workarounds: refusal.workarounds,
  };
}

/**
 * Round robin (individual or team, every rrMode except "manual") and WAM
 * create their whole schedule with the first generation; any later request
 * is refused. The playoff round robin of a pipeline checks its own stage
 * (its generator), so it is not judged here.
 */
export function isScheduleAlreadyGenerated(
  state: Pick<GenerationState, "stageSystem" | "rrMode" | "isPlayoffRoundRobin" | "nextRoundNumber">,
): boolean {
  if (state.nextRoundNumber === 1) return false;
  if (isSystem(state.stageSystem, "WAM")) return true;
  if (!isSystem(state.stageSystem, "ROUND_ROBIN", "RR_TEAM")) return false;
  if (state.isPlayoffRoundRobin) return false;
  return state.rrMode !== "manual";
}

/**
 * The round-1 rating preflight of a Swiss system (`validatePairingInput`,
 * src/lib/pairing/preflight-validation.ts) as its explained block:
 * NO_RATING_FOR_DISPLAY ("rating required") or BLANKET_DEFAULT_NOT_CONFIGURED
 * ("uniform default rating" without a value). `error` is the message the
 * refusal always answered (already translated: it names the rating display),
 * `count` / `affectedNames` / `details` stay at the top level for the
 * clients' lottery dialog, `detail` lists the participants under the reason.
 *
 * The lottery is offered where `?unratedLottery=1` applies (the prelude's
 * rule: a Swiss system, round 1, "rating required") and FIDE mode allows it
 * (FIDE_UNRATED_LOTTERY otherwise).
 */
export function unratedPreflightBlock(args: {
  code: "NO_RATING_FOR_DISPLAY" | "BLANKET_DEFAULT_NOT_CONFIGURED";
  count: number;
  affectedNames: string[];
  message: string;
  details: string[];
  lotteryOffered: boolean;
}): BlockInstance {
  const { code, count, affectedNames, message, details, lotteryOffered } = args;
  const workarounds: WorkaroundId[] =
    code === "NO_RATING_FOR_DISPLAY"
      ? [...(lotteryOffered ? (["drawUnratedLottery"] as const) : []), "sortUnratedToEnd", "changeRatingDisplay", "updateRatings"]
      : ["openSettings", "sortUnratedToEnd", "updateRatings"];
  return {
    code,
    error: { text: message },
    params: { count },
    workarounds,
    // The lottery dialog opened from the readiness panel or the preview shows
    // the same lines as the one opened from the refused POST.
    ...(lotteryOffered
      ? { workaroundParams: { drawUnratedLottery: { count, ...(details.length > 0 ? { details: details.join(" ") } : {}) } } }
      : {}),
    ...(details.length > 0 ? { detail: details.join(" ") } : {}),
    extra: { count, affectedNames, details },
  };
}
