import type {
  FideModeStatus,
  Tournament,
  TournamentType,
} from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import {
  isKnockoutSystem,
  isRoundRobinSystem,
  isSwissSystem,
  isSystem,
  isTeamTournament,
} from "@/lib/tournament-types";
import { tournamentDefaults } from "@/lib/validations/tournament";
import { checkWamKnockoutCut } from "@/lib/wam/cut-groups";

/**
 * Tournament type conversion (`PUT /api/tournaments/:id
 * {action:"convertType"}`): before round 1 (docs/plans/convert-type-stage-sync.md)
 * and after rounds were played (docs/plans/arbiter-flexibility.md, Phase 3 —
 * see `planTypeConversion`).
 *
 * A tournament converts into any other type of its own family:
 *   individual: SWISS, ROUND_ROBIN, WAM, KNOCKOUT
 *   team:       SWISS_TEAM, RR_TEAM, KNOCKOUT_TEAM
 * Crossing the family boundary is refused — the entrants are players in one
 * and teams in the other, so the roster (and the implicit stage's slots) would
 * not carry over.
 *
 * The plan is the tournament `data` to write: the source system's own settings
 * reset to their creation defaults, the target system's settings seeded with
 * the defaults the creation wizard sends. The converted tournament must be
 * pairable with the target system right away and must still pass
 * `tournamentFormSchema` when the arbiter next saves the settings form. The
 * caller re-points the implicit stage afterwards (`syncImplicitStageToType`).
 */

const INDIVIDUAL_FAMILY = ["SWISS", "ROUND_ROBIN", "WAM", "KNOCKOUT"] as const;
const TEAM_FAMILY = ["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const;
const ALL_TYPES: readonly TournamentType[] = [...INDIVIDUAL_FAMILY, ...TEAM_FAMILY];

/**
 * Target of the historical one-click toggle, used when a client sends no
 * `targetType` (pre-Part-B UI, MCP callers that omit it). WAM and the two
 * knockout types never had one.
 */
const LEGACY_TOGGLE_TARGET: Partial<Record<TournamentType, TournamentType>> = {
  SWISS: "ROUND_ROBIN",
  ROUND_ROBIN: "SWISS",
  SWISS_TEAM: "RR_TEAM",
  RR_TEAM: "SWISS_TEAM",
};

function isTournamentType(type: string): type is TournamentType {
  return (ALL_TYPES as readonly string[]).includes(type);
}

/** The types `type` may convert into, in canonical order (empty if unknown). */
export function allowedConversionTargets(type: TournamentType | string): TournamentType[] {
  if (!isTournamentType(type)) return [];
  const family: readonly TournamentType[] = isTeamTournament(type)
    ? TEAM_FAMILY
    : INDIVIDUAL_FAMILY;
  return family.filter((t) => t !== type);
}

/**
 * The targets the convert dialog offers. Normally `allowedConversionTargets`.
 * When the started tournament's type disagrees with the system its single
 * stage pairs by (`pairedAs`, see `implicitStageTypeMismatch`), the rounds
 * belong to that system: every type of ITS family is offered — the
 * tournament's own type repairs the stage through the mid-event conversion,
 * the stage's system keeps every round and only corrects the type
 * (`adopt-stage`). A stage system that is no tournament type: nothing.
 */
export function conversionTargets(
  type: TournamentType | string,
  pairedAs: string | null | undefined,
): TournamentType[] {
  if (!pairedAs || pairedAs === type) return allowedConversionTargets(type);
  if (!isTournamentType(pairedAs)) return [];
  return [pairedAs, ...allowedConversionTargets(pairedAs)].sort(
    (a, b) => ALL_TYPES.indexOf(a) - ALL_TYPES.indexOf(b),
  );
}

/**
 * The target the convert dialog opens on for a repair (`?convert=repair`):
 * the tournament's own type when the stage's family contains it (the stage
 * follows the type), otherwise the stage's system (the type follows the
 * stage). Null without a mismatch.
 */
export function repairTarget(
  type: TournamentType | string,
  pairedAs: string | null | undefined,
): TournamentType | null {
  if (!pairedAs || pairedAs === type) return null;
  const targets = conversionTargets(type, pairedAs);
  if (targets.length === 0) return null;
  return targets.includes(type as TournamentType) ? (type as TournamentType) : (pairedAs as TournamentType);
}

/** The legacy toggle's target for a request without `targetType`, or null. */
export function defaultConversionTarget(type: TournamentType | string): TournamentType | null {
  return isTournamentType(type) ? (LEGACY_TOGGLE_TARGET[type] ?? null) : null;
}

/** A round of the tournament as the planner sees it. */
export interface ConversionRound {
  roundNumber: number;
  /** RoundStatus: PENDING placeholders are ignored, COMPLETED rounds are kept. */
  status: string;
  /** No pairings, or every pairing placed by hand (a round made by hand). */
  handMade?: boolean;
  /** WAM: "GROUP" for the group phase; anything else is a WAM knockout round. */
  wamPhase?: string | null;
}

export type ConversionContext = {
  /**
   * Active entrants (players; teams for the team family) — a round robin plans
   * its length from it, a knockout cut is bounded by it.
   */
  activePlayerCount: number;
  fideMode: FideModeStatus | null | undefined;
  /** The tournament's rounds. Absent or without a started round: conversion before round 1. */
  rounds?: readonly ConversionRound[];
  /** Stages of the tournament (an authored pipeline is never converted). */
  stageCount?: number;
  /** `Tournament.rounds` today. */
  currentRounds?: number;
  /** Requested planned rounds after the conversion (Swiss / round-robin target). */
  totalRounds?: number;
  /** Requested knockout cut: how many of the current standings enter the bracket. */
  cutSize?: number;
  /**
   * WAM: players per group who are active or played (`loadWamGroupSizes`;
   * groups of different sizes played different numbers of games).
   */
  wamGroupSizes?: readonly number[];
  /**
   * WAM: the active players of each group of the knockout cut, in group
   * order (`loadWamCutGroups`, src/lib/wam/cut-groups.ts — the groups and
   * eligibility the close cuts by). Absent: the cut is taken over the active
   * field.
   */
  wamCutGroups?: readonly number[];
  /**
   * The system the started tournament's single implicit stage pairs by, when
   * it differs from the type (`implicitStageTypeMismatch`). The rounds belong
   * to it, so the conversion plans from it; converting to it keeps every
   * round and only corrects the type (`adopt-stage`). Ignored before round 1.
   */
  pairedAs?: string | null;
};

export type ConversionRefusal =
  /** `to` equals the current type. */
  | "SAME_TYPE"
  /** Individual <-> team, or an unknown type on either side. */
  | "CROSS_FAMILY"
  /** The requested total leaves no round to play (min = played + 1) or exceeds 99. */
  | "TOTAL_ROUNDS_TOO_SMALL"
  /** A knockout stage needs the cut size. */
  | "CUT_SIZE_REQUIRED"
  /** The cut is below 2 or above the active field. */
  | "CUT_SIZE_INVALID";

/**
 * `in-place`: the tournament (and its single stage) takes the new type; the
 * played rounds stay as history of the new system. `append-stage`: the type
 * stays (it is stage 0's system), a knockout stage seeded from the current
 * standings follows. `adopt-stage`: the type and the single stage disagree
 * (`ConversionContext.pairedAs`) and the type becomes the stage's system —
 * every round stays, the stage keeps pairing as before.
 */
export type ConversionMode = "in-place" | "append-stage" | "adopt-stage";

/** Columns a conversion may write (all scalar `Tournament` fields). */
export type ConversionData = Partial<Omit<Tournament, "id" | "createdAt" | "updatedAt" | "koRoundGames">> & {
  type: TournamentType;
};

export type ConversionPlan =
  | {
      ok: true;
      mode: ConversionMode;
      data: ConversionData;
      /**
       * Delete the tournament's PENDING rounds in the same transaction. Before
       * round 1 a tournament can carry PENDING placeholders (a Swiss bye
       * request, a TRF import, a restored backup). Only the Swiss generators
       * reuse them; every other system creates its own rounds from 1 and would
       * collide on `(tournamentId, roundNumber)`. Bye requests are Swiss-only,
       * so nothing they hold applies after leaving Swiss; the conversion's
       * auto-backup keeps them.
       */
      discardPendingRounds: boolean;
      /** Played (COMPLETED) rounds the conversion keeps. */
      keptRounds: number[];
      /** Rounds without results after them the conversion deletes. */
      deletedRounds: number[];
      /** Kept rounds that were made by hand. */
      handMadeKept: number[];
      /** `Tournament.rounds` after the conversion; null when only the creation defaults apply. */
      totalRounds: number | null;
      /**
       * The appended knockout stage (`append-stage` only). `cutSize` is the
       * number of entrants in the bracket; `perGroup` the qualifiers of each
       * WAM group when the cut is taken per group (a WAM of two or more
       * groups), else null (one cut over the whole standings).
       */
      stage: {
        pairingSystem: "KNOCKOUT" | "KNOCKOUT_TEAM";
        cutSize: number;
        perGroup: number | null;
        rounds: number;
      } | null;
      /** Acknowledgeable (class i) blocks the request must accept first. */
      blocks: BlockInstance[];
    }
  | { ok: false; reason: ConversionRefusal; params?: Record<string, number> }
  /** Class-ii blocks (the first one answers): not convertible now, with ways out. */
  | { ok: false; reason: "BLOCKED"; blocks: BlockInstance[] };

/** Swiss-only options (acceleration, colour, Vereinsschutz) back to defaults. */
const SWISS_RESET = {
  accelerationType: "NONE",
  initialColor: "AUTO",
  clubProtection: false,
  // Clear thresholds alongside the boolean — otherwise the saved tournament
  // would carry dead config that the form rejects.
  clubProtectionUntilRound: null,
  clubProtectionMinScore: null,
} satisfies Partial<Tournament>;

/** Round-robin-only options (Scheveningen/simultaneous modes, host) reset. */
const ROUND_ROBIN_RESET = {
  rrSortOrder: "rank",
  rrMode: "standard",
  rrHostPlayerId: null,
} satisfies Partial<Tournament>;

/**
 * The knockout settings the creation wizard sends with every tournament
 * (`tournamentDefaults`), used both to seed a knockout target and to reset a
 * knockout source. `koTotalRounds` is derived when round 1 is generated.
 */
const KNOCKOUT_CREATION_DEFAULTS = {
  koBracketFormat: tournamentDefaults.koBracketFormat!,
  koGrandFinalMode: tournamentDefaults.koGrandFinalMode!,
  koGamesPerMatch: tournamentDefaults.koGamesPerMatch!,
  koSeedingMethod: tournamentDefaults.koSeedingMethod!,
  koThirdPlaceMatch: tournamentDefaults.koThirdPlaceMatch!,
  koTiebreakPolicy: tournamentDefaults.koTiebreakPolicy!,
  koTiebreakRapidTime: tournamentDefaults.koTiebreakRapidTime!,
  koTiebreakBlitzTime: tournamentDefaults.koTiebreakBlitzTime!,
  koTiebreakArmageddonWhiteTime: tournamentDefaults.koTiebreakArmageddonWhiteTime!,
  koTiebreakArmageddonBlackTime: tournamentDefaults.koTiebreakArmageddonBlackTime!,
  koPlayAllGames: tournamentDefaults.koPlayAllGames!,
  // A 1-against-1 match is no other system: its settings go with it.
  isMatch: false,
  matchFirstWhite: "FIRST",
  matchSections: null,
  koRoundSections: null,
  koAllStartUpper: tournamentDefaults.koAllStartUpper!,
  koUpperStartCount: null,
  koLowerStartCount: null,
  koArmageddonBidding: tournamentDefaults.koArmageddonBidding!,
  koArmageddonMaxSeconds: tournamentDefaults.koArmageddonMaxSeconds!,
  koTotalRounds: null,
} satisfies Partial<Tournament>;

/**
 * WAM group size lives in `boardCount`. Creation never sets it for WAM, so it
 * is the column default 1, which the group draw (`POST /wam-groups`) and the
 * group dialog treat as their default size of 4. Individual non-WAM types
 * ignore `boardCount`; resetting it to 1 leaves no stale group size behind.
 */
const WAM_GROUP_SIZE_DEFAULT = { boardCount: 1 } satisfies Partial<Tournament>;

/** WAM knockout-final settings (not in the settings form) back to column defaults. */
const WAM_RESET = {
  ...WAM_GROUP_SIZE_DEFAULT,
  wamGameForm: "ROUND_ROBIN",
  wamKoEnabled: false,
  wamKoGamesPerMatch: 1,
  wamKoQualifyCount: null,
  wamKoSeedingMethod: "BY_GROUP_RANK",
  wamKoBracketMode: "BYES_TOP_SEEDS",
} satisfies Partial<Tournament>;

/**
 * The settings a conversion writes before round 1: the source system's own
 * options reset, the target's creation defaults seeded.
 *
 * Rounds: an individual round-robin plans `active players - 1` (as the
 * toggle always did); every other target keeps `tournament.rounds`, exactly
 * like creation — round-robin teams, WAM and both knockouts derive their real
 * length when round 1 is generated, and Swiss keeps the arbiter's number.
 */
function creationDefaults(from: TournamentType, target: TournamentType, ctx: ConversionContext): ConversionData {
  const data: ConversionData = { type: target };

  // Leaving a system: its own options back to their creation defaults.
  if (isSwissSystem(from)) Object.assign(data, SWISS_RESET);
  if (isRoundRobinSystem(from)) Object.assign(data, ROUND_ROBIN_RESET);
  if (isKnockoutSystem(from)) Object.assign(data, KNOCKOUT_CREATION_DEFAULTS);
  if (isSystem(from, "WAM")) Object.assign(data, WAM_RESET);

  // Entering a system: what creation would have stored for it.
  if (isSystem(target, "ROUND_ROBIN")) {
    data.rounds = ctx.activePlayerCount > 1 ? ctx.activePlayerCount - 1 : 1;
  }
  if (isKnockoutSystem(target)) {
    Object.assign(data, KNOCKOUT_CREATION_DEFAULTS);
    // Team knockout is single-elimination only (src/lib/knockout/CLAUDE.md);
    // the wizard pins it the same way when KNOCKOUT_TEAM is picked.
    if (isSystem(target, "KNOCKOUT_TEAM")) data.koBracketFormat = "SINGLE_ELIMINATION";
  }
  if (isSystem(target, "WAM")) Object.assign(data, WAM_GROUP_SIZE_DEFAULT);
  // A team round robin is paired as a standard schedule or by hand (no
  // Scheveningen / simultaneous mode, src/lib/team/system-options.ts —
  // altbach-day FINDING-18): the source's stored mode (a hidden field of a
  // Swiss or knockout) does not carry over; creation's default does.
  if (isSystem(target, "RR_TEAM")) data.rrMode = "standard";

  return data;
}

/**
 * `tournamentApi` keys the planner names: the `error` of its blocks and the
 * route's answer to each refusal. src/i18n/__tests__/lib-message-keys.test.ts
 * checks each exists.
 */
export const CONVERSION_MESSAGE_KEYS = [
  "convertRoundInProgress",
  "cannotConvertMultiStage",
  "cannotConvertFideMode",
  "convertFromKnockoutAfterRounds",
  "convertToWamAfterRounds",
  "convertWamKnockoutStarted",
  "convertWamToKnockout",
  "convertWamGroupsUneven",
  "convertAfterRoundsNeedsConfirmation",
  "convertTotalRoundsTooSmall",
  "convertCutSizeRequired",
  "convertCutSizeInvalid",
  "convertStateChanged",
  "cannotConvertSameType",
  "cannotConvertAcrossFamilies",
  "convertKeepPairingSystem",
  "stageTypeMismatch",
] as const;

/** Upper bound of `Tournament.rounds` (the settings form's). */
const MAX_ROUNDS = 99;

/** Round numbers as a short list: [1, 2, 3, 5] → "1–3, 5". */
export function formatRoundList(rounds: readonly number[]): string {
  const sorted = [...rounds].sort((a, b) => a - b);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j === i ? `${sorted[i]}` : `${sorted[i]}–${sorted[j]}`);
    i = j + 1;
  }
  return parts.join(", ");
}

/** A full round robin's length: n - 1 rounds for an even field, n (one bye each) for an odd one. */
function roundRobinLength(entrants: number): number {
  if (entrants < 2) return 1;
  return entrants % 2 === 0 ? entrants - 1 : entrants;
}

/** The played rounds, the rounds a conversion deletes, and the round that stops it. */
export function classifyConversionRounds(rounds: readonly ConversionRound[]): {
  started: ConversionRound[];
  kept: ConversionRound[];
  deleted: ConversionRound[];
  /** A round with some results, or one without results below a played round. */
  unfinished: ConversionRound | null;
} {
  const started = rounds
    .filter((r) => r.status !== "PENDING")
    .sort((a, b) => a.roundNumber - b.roundNumber);
  const lastCompleted = started.reduce(
    (max, r) => (r.status === "COMPLETED" ? Math.max(max, r.roundNumber) : max),
    0,
  );
  const unfinished =
    started.find(
      (r) => r.status !== "COMPLETED" && (r.status === "IN_PROGRESS" || r.roundNumber < lastCompleted),
    ) ?? null;
  return {
    started,
    kept: started.filter((r) => r.status === "COMPLETED"),
    deleted: started.filter((r) => r.status !== "COMPLETED" && r.roundNumber > lastCompleted),
    unfinished,
  };
}

/**
 * Plan the conversion of a tournament of type `from` into `to`.
 *
 * **Before round 1** (no round has left PENDING): the creation defaults of
 * the target (`creationDefaults`), refused only for the same type and across
 * families. Two explained blocks to accept (final review): a stage plan
 * (`ctx.stageCount` > 1) is replaced by the new type's single stage
 * (CONVERT_REPLACES_STAGE_PLAN), and leaving Swiss in active FIDE mode is the
 * FIDE break-glass (CONVERT_FIDE_MODE, ack FIDE_MODE_LOCKED) — before and
 * after round 1.
 *
 * **After rounds were played** (docs/plans/arbiter-flexibility.md, Phase 3):
 * played (COMPLETED) rounds are kept, rounds without results after them are
 * deleted, and the next round is paired by the new system.
 *
 * | after rounds were played                     | plan                                  |
 * |----------------------------------------------|---------------------------------------|
 * | RR → Swiss, RR team → Swiss team, WAM → Swiss | in place; total rounds asked          |
 * | Swiss / WAM → RR, Swiss team → RR team        | in place, RR by hand (no rematches)   |
 * | Swiss / RR / WAM → knockout (and team)        | an appended knockout stage, cut asked |
 * |   (a WAM of 2+ groups: the cut per group)     |                                       |
 * | knockout → anything, anything → WAM           | explained block (copy / by hand)      |
 * | a round in progress, a pipeline               | explained block                       |
 * | FIDE mode, leaving Swiss                      | the FIDE break-glass to accept        |
 *
 * Every plan with a started round carries CONVERT_AFTER_ROUNDS (class i):
 * the arbiter sees what is kept and deleted and accepts it. A round that was
 * paired but has no result is "not played" — with nothing played at all the
 * conversion is the one before round 1, after deleting that round.
 */
export function planTypeConversion(
  type: TournamentType | string,
  to: TournamentType | string,
  ctx: ConversionContext,
): ConversionPlan {
  // The type disagrees with the system the single stage paired the rounds
  // with (final review, the "Saturday state"): the rounds belong to the
  // stage's system, so the conversion plans from it. Before round 1 the stage
  // is healed from the type instead, so `pairedAs` is ignored there.
  const startedAny = (ctx.rounds ?? []).some((r) => r.status !== "PENDING");
  const pairedAs =
    startedAny && ctx.pairedAs && ctx.pairedAs !== type && isTournamentType(ctx.pairedAs) ? ctx.pairedAs : null;
  if (pairedAs && to === pairedAs) return planAdoptStageSystem(type, pairedAs, ctx);
  const from = pairedAs ?? type;

  if (from === to) return { ok: false, reason: "SAME_TYPE" };
  if (!isTournamentType(from) || !allowedConversionTargets(from).includes(to as TournamentType)) {
    return { ok: false, reason: "CROSS_FAMILY" };
  }
  const target = to as TournamentType;
  const { started, kept, deleted, unfinished } = classifyConversionRounds(ctx.rounds ?? []);

  // FIDE mode is Swiss-only and cannot be switched off: leaving Swiss is the
  // FIDE break-glass (class i, ack FIDE_MODE_LOCKED) — accepting revokes it.
  // A Swiss target keeps it (the repair of a Swiss tournament whose stage
  // paired another system).
  const fideBlocks: BlockInstance[] =
    ctx.fideMode === "ACTIVE" && !isSystem(target, "SWISS") ? [fideModeBlock()] : [];

  if (started.length === 0) {
    // Before round 1 nothing was played in any stage: a stage plan is
    // replaced by the new type's single stage once the arbiter accepts it.
    const stageCount = ctx.stageCount ?? 1;
    const stagePlan: BlockInstance[] =
      stageCount > 1
        ? [
            {
              code: "CONVERT_REPLACES_STAGE_PLAN",
              error: { ns: "tournamentApi", key: "cannotConvertMultiStage" },
              params: { count: stageCount },
            },
          ]
        : [];
    return {
      ok: true,
      mode: "in-place",
      data: creationDefaults(from, target, ctx),
      discardPendingRounds: !isSwissSystem(target),
      keptRounds: [],
      deletedRounds: [],
      handMadeKept: [],
      totalRounds: null,
      stage: null,
      blocks: [...stagePlan, ...fideBlocks],
    };
  }

  const played = kept.length;
  const keptRounds = kept.map((r) => r.roundNumber);
  const deletedRounds = deleted.map((r) => r.roundNumber);

  // ── What cannot be accepted: explained, with the ways out ──
  const refusals: BlockInstance[] = [];
  if (unfinished) {
    const roundNumber = unfinished.roundNumber;
    refusals.push({
      code: "CONVERT_ROUND_IN_PROGRESS",
      error: { ns: "tournamentApi", key: "convertRoundInProgress", params: { roundNumber } },
      params: { roundNumber },
      workaroundParams: {
        enterResults: { roundNumber },
        forceCompleteRound: { roundNumber },
        deleteRound: { roundNumber },
      },
    });
  }
  if ((ctx.stageCount ?? 1) > 1) {
    refusals.push({ code: "CONVERT_MULTI_STAGE", error: { ns: "tournamentApi", key: "cannotConvertMultiStage" } });
  }
  if (played > 0) {
    if (isKnockoutSystem(from)) {
      refusals.push({ code: "CONVERT_FROM_KNOCKOUT", error: { ns: "tournamentApi", key: "convertFromKnockoutAfterRounds" } });
    } else if (isSystem(target, "WAM")) {
      refusals.push({ code: "CONVERT_TO_WAM", error: { ns: "tournamentApi", key: "convertToWamAfterRounds" } });
    } else if (isSystem(from, "WAM") && started.some((r) => r.wamPhase != null && r.wamPhase !== "GROUP")) {
      // A round of the legacy WAM knockout phase (`wamPhase` other than
      // "GROUP"; nothing writes one any more, A9).
      refusals.push({
        code: "CONVERT_WAM_KNOCKOUT_STARTED",
        error: { ns: "tournamentApi", key: "convertWamKnockoutStarted" },
      });
    }
  }
  if (refusals.length > 0) return { ok: false, reason: "BLOCKED", blocks: refusals };

  const afterRounds = (params: Record<string, string | number>): BlockInstance => ({
    code: "CONVERT_AFTER_ROUNDS",
    error: { ns: "tournamentApi", key: "convertAfterRoundsNeedsConfirmation" },
    params: {
      keptList: formatRoundList(keptRounds),
      keptCount: played,
      deletedList: formatRoundList(deletedRounds),
      deletedCount: deletedRounds.length,
      ...params,
    },
  });
  const handMadeKept = kept.filter((r) => r.handMade).map((r) => r.roundNumber);
  const common = { keptRounds, deletedRounds, handMadeKept };

  // Nothing played: the conversion before round 1, once the paired but
  // unplayed rounds are gone.
  if (played === 0) {
    return {
      ok: true,
      mode: "in-place",
      data: creationDefaults(from, target, ctx),
      discardPendingRounds: !isSwissSystem(target),
      ...common,
      totalRounds: null,
      stage: null,
      blocks: [afterRounds({ mode: "restart", total: 0, cut: 0 }), ...fideBlocks],
    };
  }

  // ── An appended knockout stage seeded from the current standings ──
  if (isKnockoutSystem(target)) {
    if (ctx.cutSize === undefined || ctx.cutSize === null) return { ok: false, reason: "CUT_SIZE_REQUIRED" };
    const cut = wamKnockoutCut(from, ctx);
    if (!cut.ok) return { ok: false, reason: "CUT_SIZE_INVALID", params: cut.params };
    const koRounds = Math.ceil(Math.log2(ctx.cutSize));
    const totalRounds = played + koRounds;
    // The type stays: it is stage 0's system (docs/plans/multi-stage-pipeline.md,
    // "tournament.type stays = stage-0's system"). The knockout settings are
    // the creation defaults the stage's bracket reads.
    const data: ConversionData = {
      type: from,
      rounds: totalRounds,
      ...KNOCKOUT_CREATION_DEFAULTS,
      ...(isSystem(target, "KNOCKOUT_TEAM") ? { koBracketFormat: "SINGLE_ELIMINATION" as const } : {}),
    };
    return {
      ok: true,
      mode: "append-stage",
      data,
      discardPendingRounds: true,
      ...common,
      totalRounds,
      stage: {
        pairingSystem: isSystem(target, "KNOCKOUT_TEAM") ? "KNOCKOUT_TEAM" : "KNOCKOUT",
        cutSize: ctx.cutSize,
        perGroup: cut.perGroup,
        rounds: koRounds,
      },
      blocks: [afterRounds({ mode: "knockout", total: totalRounds, cut: ctx.cutSize }), ...fideBlocks],
    };
  }

  // ── In place: Swiss with the played rounds as history, or a round robin
  // continued by hand (pre-filled with pairs who have not met yet). A full
  // Berger schedule from round 1 would repeat games already played. ──
  const roundRobinTarget = isRoundRobinSystem(target);
  // The suggestion (no total requested) never exceeds the settings form's
  // maximum: a round robin of 100+ entrants is planned at 99 rounds rather
  // than refused as "too small" for a total the arbiter never asked for.
  const suggested = Math.min(
    MAX_ROUNDS,
    roundRobinTarget
      ? Math.max(roundRobinLength(ctx.activePlayerCount), played + 1)
      : Math.max(ctx.currentRounds ?? 0, played + 1),
  );
  const totalRounds = ctx.totalRounds ?? suggested;
  if (!Number.isInteger(totalRounds) || totalRounds < played + 1 || totalRounds > MAX_ROUNDS) {
    return { ok: false, reason: "TOTAL_ROUNDS_TOO_SMALL", params: { min: played + 1 } };
  }
  const data: ConversionData = {
    ...creationDefaults(from, target, ctx),
    rounds: totalRounds,
    ...(roundRobinTarget ? { rrMode: "manual" } : {}),
  };
  const blocks = [afterRounds({ mode: roundRobinTarget ? "roundRobin" : "swiss", total: totalRounds, cut: 0 })];
  const sizes = ctx.wamGroupSizes ?? [];
  if (isSystem(from, "WAM") && new Set(sizes).size > 1) {
    blocks.push({
      code: "CONVERT_WAM_GROUPS_UNEVEN",
      error: { ns: "tournamentApi", key: "convertWamGroupsUneven" },
      params: { smallest: Math.min(...sizes), largest: Math.max(...sizes) },
    });
  }
  blocks.push(...fideBlocks);
  return {
    ok: true,
    mode: "in-place",
    data,
    discardPendingRounds: !isSwissSystem(target),
    ...common,
    totalRounds,
    stage: null,
    blocks,
  };
}

/**
 * The cut of an appended knockout stage. A WAM is cut by its cut groups
 * (A9; `checkWamKnockoutCut`, src/lib/wam/cut-groups.ts — the same groups
 * and the same eligible players the close cuts by, review finding 1): two or
 * more groups — the best `perGroup` of each go through (`TOP_K_PER_GROUP`),
 * so `cutSize` is a multiple of the group count and `perGroup` at most the
 * active players of the smallest group (groups of different sizes are fine);
 * one group — one table. Every other source (and a WAM context without the
 * groups): between 2 and the active field.
 */
function wamKnockoutCut(
  from: TournamentType,
  ctx: ConversionContext,
): { ok: true; perGroup: number | null } | { ok: false; params: Record<string, number> } {
  const cutSize = ctx.cutSize ?? 0;
  if (isSystem(from, "WAM") && ctx.wamCutGroups !== undefined) return checkWamKnockoutCut(ctx.wamCutGroups, cutSize);
  const max = ctx.activePlayerCount;
  if (!Number.isInteger(cutSize) || cutSize < 2 || cutSize > max) return { ok: false, params: { max } };
  return { ok: true, perGroup: null };
}

/**
 * The type takes the system the single stage paired every round with
 * (`adopt-stage`): the way out of a type / stage mismatch for every pair a
 * mid-event conversion cannot do (a bracket, a WAM, across the families) and
 * the choice to go on as the rounds were paired. Nothing is deleted — not
 * even a round in progress or the rest of a round-robin schedule — and the
 * stage is not touched; only `type` changes and `rounds` covers every round
 * that exists. FIDE mode stays Swiss-only.
 */
function planAdoptStageSystem(type: string, target: TournamentType, ctx: ConversionContext): ConversionPlan {
  const { started, kept } = classifyConversionRounds(ctx.rounds ?? []);
  const fideBlocks = ctx.fideMode === "ACTIVE" && !isSystem(target, "SWISS") ? [fideModeBlock()] : [];
  const startedRounds = started.map((r) => r.roundNumber);
  const totalRounds = Math.max(ctx.currentRounds ?? 0, ...startedRounds);
  return {
    ok: true,
    mode: "adopt-stage",
    data: { type: target, rounds: totalRounds },
    discardPendingRounds: false,
    keptRounds: startedRounds,
    deletedRounds: [],
    handMadeKept: started.filter((r) => r.handMade).map((r) => r.roundNumber),
    totalRounds,
    stage: null,
    blocks: [
      {
        code: "CONVERT_KEEP_PAIRING_SYSTEM",
        error: { ns: "tournamentApi", key: "convertKeepPairingSystem" },
        params: {
          type,
          system: target,
          playedList: formatRoundList(kept.map((r) => r.roundNumber)),
          playedCount: kept.length,
          openList: formatRoundList(started.filter((r) => r.status !== "COMPLETED").map((r) => r.roundNumber)),
          openCount: started.length - kept.length,
          total: totalRounds,
        },
      },
      ...fideBlocks,
    ],
  };
}

/** CONVERT_FIDE_MODE: the FIDE break-glass of a conversion that leaves Swiss. */
function fideModeBlock(): BlockInstance {
  return { code: "CONVERT_FIDE_MODE", error: { ns: "tournamentApi", key: "cannotConvertFideMode" } };
}
