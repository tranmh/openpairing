/**
 * Pure decisions of the convert dialog (`ConvertTypeButton`), unit-tested
 * without a DOM (__tests__/convert-type-logic.test.ts).
 *
 * After rounds were played (docs/plans/arbiter-flexibility.md, Phase 3) the
 * dialog states — before the arbiter confirms — which rounds are kept, which
 * are deleted, the new round count or knockout cut and that a backup is
 * taken. It runs the same planner the server answers from
 * (`planTypeConversion`), so what the dialog says is what the server does;
 * the server re-checks under its lock and answers an explained block if the
 * rounds changed meanwhile.
 */
import type { FideModeStatus, StagePairingSystem, TournamentType } from "@/generated/prisma/client";
import { BLOCKS, WORKAROUNDS, type BlockCode, type WorkaroundId } from "@/lib/blocks/definitions";
import { classifyConversionRounds, formatRoundList, planTypeConversion } from "@/lib/tournament-conversion";
import {
  isKnockoutSystem,
  isRoundRobinSystem,
  isSwissSystem,
  isSystem,
  STAGE_SYSTEM_BY_TOURNAMENT_TYPE,
} from "@/lib/tournament-types";
import { wamKnockoutCutLimits } from "@/lib/wam/cut-groups";

export interface ConvertRoundSummary {
  roundNumber: number;
  status: string;
  handMade?: boolean;
  wamPhase?: string | null;
}

export interface ConvertPreviewInput {
  tournamentId: string;
  currentType: TournamentType | string;
  target: TournamentType | string;
  rounds: readonly ConvertRoundSummary[];
  /** Active players (teams for the team family). */
  activeEntrants: number;
  fideMode: FideModeStatus | null | undefined;
  stageCount: number;
  currentRounds: number;
  totalRounds?: number;
  cutSize?: number;
  wamGroupSizes?: readonly number[];
  /** WAM: the active players of each cut group, in group order (`loadWamCutGroups`). */
  wamCutGroups?: readonly number[];
  /**
   * The system the single implicit stage paired the rounds with when it
   * differs from the type (final review, the "Saturday state"): the plan
   * starts from it (`ConversionContext.pairedAs`).
   */
  pairedAs?: string | null;
}

export interface PreviewWorkaround {
  id: WorkaroundId;
  /** Where the dialog sends the arbiter: a link's own target, the pairings for an action. */
  href: string;
  params?: Record<string, string | number>;
}

export interface PreviewBlock {
  code: BlockCode;
  params: Record<string, string | number>;
  workarounds: PreviewWorkaround[];
}

export type ConvertPreview =
  /** No round has left PENDING: the conversion before round 1. */
  | { kind: "before-start" }
  /** Not possible now: what blocks it and the ways out. */
  | { kind: "blocked"; blocks: PreviewBlock[] }
  /** The arbiter's total / cut does not fit. */
  | { kind: "invalid"; reason: string; params: Record<string, number> }
  | {
      kind: "ready";
      mode: "in-place" | "append-stage" | "adopt-stage";
      keptList: string;
      keptCount: number;
      deletedList: string;
      deletedCount: number;
      handMadeList: string;
      /** `Tournament.rounds` after the conversion (planned rounds; knockout: qualifier + bracket). */
      totalRounds: number | null;
      /** The smallest total the planner accepts (played + 1). */
      minTotal: number;
      /** The dialog asks for the total (Swiss / round-robin target). */
      needsTotal: boolean;
      /** The dialog asks for the cut (knockout target). */
      needsCut: boolean;
      cutSize: number | null;
      maxCut: number;
      /**
       * ICU arguments of `blocks.consequence.CONVERT_AFTER_ROUNDS`, or of
       * `blocks.consequence.CONVERT_KEEP_PAIRING_SYSTEM` when adopting.
       */
      consequence: Record<string, string | number>;
      /** Further acceptable blocks the dialog explains (WAM groups of different sizes). */
      extraBlocks: { code: BlockCode; params: Record<string, string | number> }[];
      /** Every acknowledgement the request carries. */
      acks: string[];
      /** The system the next round is paired by. */
      nextSystem: StagePairingSystem;
    };

/** The default knockout cut: the largest power of two the field allows, at most 8 (at least 2). */
export function defaultCutSize(activeEntrants: number): number {
  let cut = 2;
  while (cut * 2 <= Math.min(activeEntrants, 8)) cut *= 2;
  return cut;
}

/**
 * What the dialog's knockout cut may be: for a WAM, the limits of its cut
 * groups (`wamKnockoutCutLimits`, src/lib/wam/cut-groups.ts — the planner's
 * and the close's): two or more groups — a multiple of the group count, at
 * most the smallest group's active players per group, the default sends the
 * top half of that group from each group; one group — its active players.
 * Every other source (and a WAM without its cut groups): 2 to the active
 * field, `defaultCutSize`.
 */
export function knockoutCutBounds(
  source: TournamentType | string,
  activeEntrants: number,
  wamCutGroups?: readonly number[],
): { groups: number | null; max: number; defaultCut: number } {
  if (isSystem(source, "WAM") && wamCutGroups !== undefined) {
    const { groups, max } = wamKnockoutCutLimits(wamCutGroups);
    if (groups !== null) {
      return { groups, max, defaultCut: groups * Math.max(1, Math.ceil(max / groups / 2)) };
    }
    return { groups: null, max, defaultCut: defaultCutSize(max) };
  }
  return { groups: null, max: activeEntrants, defaultCut: defaultCutSize(activeEntrants) };
}

function workaroundsOf(code: BlockCode, params: Record<string, string | number>, tournamentId: string) {
  const pairings = `/tournaments/${tournamentId}/pairings`;
  return BLOCKS[code].workarounds.map((id): PreviewWorkaround => {
    const w = WORKAROUNDS[id];
    const href = w.kind === "link" && w.href ? w.href.replace("{id}", tournamentId) : pairings;
    const roundNumber = params.roundNumber;
    return {
      id,
      href,
      ...(w.kind === "action" && roundNumber !== undefined ? { params: { roundNumber } } : {}),
    };
  });
}

/** The acceptance the dialog states as its consequence: an ordinary conversion, or adopting the stage's system. */
const MAIN_BLOCKS: readonly BlockCode[] = ["CONVERT_AFTER_ROUNDS", "CONVERT_KEEP_PAIRING_SYSTEM"];

export function previewConversion(input: ConvertPreviewInput): ConvertPreview {
  const { started } = classifyConversionRounds(input.rounds);
  if (started.length === 0) return { kind: "before-start" };

  const plan = planTypeConversion(input.currentType, input.target, {
    activePlayerCount: input.activeEntrants,
    fideMode: input.fideMode,
    rounds: input.rounds,
    stageCount: input.stageCount,
    currentRounds: input.currentRounds,
    totalRounds: input.totalRounds,
    cutSize: input.cutSize,
    wamGroupSizes: input.wamGroupSizes,
    ...(input.wamCutGroups !== undefined ? { wamCutGroups: input.wamCutGroups } : {}),
    pairedAs: input.pairedAs,
  });
  if (!plan.ok) {
    if (plan.reason === "BLOCKED") {
      return {
        kind: "blocked",
        blocks: plan.blocks
          .filter((b) => !BLOCKS[b.code].overridable)
          .map((b) => ({
            code: b.code,
            params: b.params ?? {},
            workarounds: workaroundsOf(b.code, b.params ?? {}, input.tournamentId),
          })),
      };
    }
    return { kind: "invalid", reason: plan.reason, params: plan.params ?? {} };
  }

  const after = plan.blocks.find((b) => MAIN_BLOCKS.includes(b.code));
  const target = input.target as TournamentType;
  const nextSystem: StagePairingSystem = plan.stage
    ? plan.stage.pairingSystem
    : STAGE_SYSTEM_BY_TOURNAMENT_TYPE[target];
  const adopt = plan.mode === "adopt-stage";
  const played = adopt
    ? classifyConversionRounds(input.rounds).kept.length
    : plan.keptRounds.length;
  return {
    kind: "ready",
    mode: plan.mode,
    keptList: formatRoundList(plan.keptRounds),
    keptCount: plan.keptRounds.length,
    deletedList: formatRoundList(plan.deletedRounds),
    deletedCount: plan.deletedRounds.length,
    handMadeList: formatRoundList(plan.handMadeKept),
    totalRounds: plan.totalRounds,
    minTotal: played + 1,
    needsTotal: !adopt && played > 0 && (isSwissSystem(target) || isRoundRobinSystem(target)),
    needsCut: !adopt && played > 0 && isKnockoutSystem(target),
    cutSize: plan.stage?.cutSize ?? null,
    maxCut: knockoutCutBounds(input.pairedAs ?? input.currentType, input.activeEntrants, input.wamCutGroups).max,
    consequence: after?.params ?? {},
    extraBlocks: plan.blocks
      .filter((b) => !MAIN_BLOCKS.includes(b.code))
      .map((b) => ({ code: b.code, params: b.params ?? {} })),
    // What each acknowledgement names: the code, or FIDE_MODE_LOCKED for the FIDE break-glass.
    acks: plan.blocks.map((b) => BLOCKS[b.code].ack ?? b.code),
    nextSystem,
  };
}

/** The PUT body of the dialog's confirm. */
export function convertRequestBody(
  targetType: string,
  preview: ConvertPreview,
  opts: { applyRecommendedTiebreaks: boolean },
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    action: "convertType",
    targetType,
    applyRecommendedTiebreaks: opts.applyRecommendedTiebreaks,
  };
  if (preview.kind !== "ready") return body;
  if (preview.needsTotal && preview.totalRounds !== null) body.totalRounds = preview.totalRounds;
  if (preview.needsCut && preview.cutSize !== null) body.cutSize = preview.cutSize;
  if (preview.acks.length > 0) body.acknowledge = preview.acks;
  return body;
}
