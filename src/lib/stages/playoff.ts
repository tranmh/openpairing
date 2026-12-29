import type { StageStatus } from "@/generated/prisma/client";
import { getRoundRobinRoundCount } from "@/lib/pairing/round-robin";
import type { StageConfig, TransitionRule } from "@/lib/validations/stage";
import { isSystem } from "@/lib/tournament-types";
import { shiftStageIndexes } from "./stage-index";
import { markStageCompleted } from "./stage-status";
import { slotEntrantRef } from "./slot-entrant";
import type { EntrantKind, PlayoffPlan, SeedAssignment } from "./transition";
import type { StageNameTranslator } from "./stage-names";
import type { StageExecutor } from "./types";

/**
 * ─── Playoff (Stichkampf) mini-stages ──────────────────────────────────────
 *
 * `tieAtCut: "PLAYOFF"` (docs/plans/multi-stage-pipeline.md §Cut-tie semantics):
 * when a cut boundary is undecidable, `POST /stages/[stageId]/close` does not
 * fail — it INSERTS a stage between the closing stage and the real next one, with
 * exactly the tied entrants on it, and lets them play for the disputed seats.
 *
 * Three design points worth knowing:
 *
 * **1. Index insertion.** `Stage.index` is an `Int` under
 * `@@unique([tournamentId, index])`, so there is no fractional index to slot in
 * between (the schema comment "indexes are ordered but not necessarily dense" only
 * means the app must never assume `index + 1`). The playoff therefore takes
 * `closing.index + 1` and everything above it shifts up by one, using the
 * two-phase negative-parking write from `PUT /stages/reorder`
 * (src/lib/stages/stage-index.ts). `findNextStage` already resolves "next" as
 * "lowest index above mine", so no other code has to learn about the insertion.
 *
 * **2. The definite qualifiers are materialized immediately.** The final roster of
 * the real next stage is "definite qualifiers + playoff winners". Writing the
 * definite part at insertion time (with `entryRank` set, seeds 1..m) means the
 * next stage's roster is always the truth as currently known, the arbiter can see
 * the partially-filled bracket, and the playoff's own close simply APPENDS its
 * winners (`executeTransition({ append: true })`, seeds continuing after the
 * existing maximum). The alternative — recomputing the whole cut when the playoff
 * closes — would have to re-derive the closing stage's ranking from a stage that is
 * already COMPLETED and whose preview hash nobody holds any more.
 *
 * **3. Time control is not modelled.** A Stichkampf is normally faster than the
 * main event, but time control is not part of `Stage.config` — it is a
 * tournament-level/arbiter concern. What *is* modelled: a two-entrant playoff is a
 * KNOCKOUT stage, so a drawn Stichkampf automatically falls into the tournament's
 * configured KO tiebreak chain (rapid → blitz → armageddon,
 * `src/lib/knockout/tiebreak-policy.ts`). Three or more entrants play a
 * single-cycle ROUND_ROBIN, because a bracket would hand somebody a free bye.
 */

export interface PlayoffStageDraft {
  index: number;
  name: string;
  pairingSystem: PlayoffPlan["pairingSystem"];
  /** 0 = derived from the bracket (KNOCKOUT); the Berger length for ROUND_ROBIN. */
  rounds: number;
  config: StageConfig;
  /** Promotes exactly the disputed seats into the real next stage. */
  transitionRule: TransitionRule;
}

/**
 * The `Stage` row a playoff plan describes — pure, so the shape is unit-testable
 * and the wizard/dialog can preview it without writing anything.
 *
 * Named through `t` (the `stages` namespace, see src/lib/stages/stage-names.ts):
 * de "Stichkampf" / "Stichkampf Gruppe B" — exactly the names that used to be
 * hardcoded — en "Playoff" / "Playoff Group B". The group part is the group's
 * stored label, verbatim.
 */
export function playoffStageDraft(
  plan: PlayoffPlan,
  index: number,
  t: StageNameTranslator,
): PlayoffStageDraft {
  const entrants = plan.tiedEntrantIds.length;
  const isRoundRobin = isSystem(plan.pairingSystem, "ROUND_ROBIN");

  return {
    index,
    name: plan.groupLabel
      ? t("defaultStageName.playoffForGroup", { group: plan.groupLabel })
      : t("defaultStageName.playoff"),
    pairingSystem: plan.pairingSystem,
    // Bracket stages keep `rounds = 0` ("derived from the bracket"); a
    // round-robin's length is known from the field size, and the rounds route's
    // per-stage round limit needs it.
    rounds: isRoundRobin ? getRoundRobinRoundCount(entrants, 1) : 0,
    config: isRoundRobin
      ? { pairingSystem: "ROUND_ROBIN", doubleRound: false }
      : isSystem(plan.pairingSystem, "KNOCKOUT_TEAM")
        ? { pairingSystem: "KNOCKOUT_TEAM", bracketFormat: "SINGLE_ELIMINATION" }
        : { pairingSystem: "KNOCKOUT", bracketFormat: "SINGLE_ELIMINATION" },
    transitionRule: {
      kind: "TOP_K",
      k: plan.disputedSeats,
      // The playoff's own ranking IS the order the disputed seats are filled in.
      seeding: "PRESERVE_RANK",
      // A playoff that ends level again is a genuine arbiter decision (lot, or a
      // further Stichkampf the arbiter authors by hand) — never another automatic
      // playoff, which could recurse forever.
      tieAtCut: "TIEBREAK",
    },
  };
}

export interface InsertPlayoffStageInput {
  tournamentId: string;
  /** The stage being closed; flipped to COMPLETED here. */
  stage: { id: string; index: number; status: StageStatus; rounds: number };
  /** The REAL next stage, with its index BEFORE the shift. */
  nextStage: { id: string; index: number };
  kind: EntrantKind;
  plan: PlayoffPlan;
  /** Seeding of the definite qualifiers on the real next stage (may be empty). */
  definiteSeeding: SeedAssignment[];
  /** Names the playoff stage: the closing arbiter's stage-name translator. */
  stageNames: StageNameTranslator;
}

export interface InsertPlayoffStageResult {
  playoffStageId: string;
  playoffIndex: number;
  playoffSlotsCreated: number;
  definiteSlotsCreated: number;
  /** True when a playoff for this parent already existed (retried close). */
  alreadyApplied: boolean;
}

/**
 * Insert the playoff mini-stage. Call inside the caller's `$transaction` so the
 * index shift, the new stage, both rosters and the closing stage's status commit
 * together.
 *
 * Idempotent: a playoff already attached to `stage` (via `parentStageId`) is
 * reused and nothing is shifted or written twice.
 */
export async function insertPlayoffStage(
  tx: StageExecutor,
  input: InsertPlayoffStageInput,
): Promise<InsertPlayoffStageResult> {
  const { tournamentId, stage, nextStage, kind, plan, definiteSeeding, stageNames } = input;

  const existing = await tx.stage.findFirst({
    where: { tournamentId, parentStageId: stage.id, isPlayoff: true },
    select: { id: true, index: true },
  });
  if (existing) {
    // A retried close. Heal the closing stage's status (a half-applied close
    // otherwise blocks the pipeline forever) and touch nothing else.
    await markStageCompleted(tx, stage);
    return {
      playoffStageId: existing.id,
      playoffIndex: existing.index,
      playoffSlotsCreated: 0,
      definiteSlotsCreated: 0,
      alreadyApplied: true,
    };
  }

  const draft = playoffStageDraft(plan, stage.index + 1, stageNames);

  // Make room. Every stage above the closing one moves up by one — including the
  // real next stage, whose id we already hold, so the caller's `nextStage`
  // reference stays valid.
  await shiftStageIndexes(tx, { tournamentId, afterIndex: stage.index, delta: 1 });

  const playoff = await tx.stage.create({
    data: {
      tournamentId,
      index: draft.index,
      name: draft.name,
      pairingSystem: draft.pairingSystem,
      // PENDING, not ACTIVE: the stage activates when its first round is
      // generated, exactly like every other stage (see the transition module doc).
      // `resolveActiveStage` picks it up as the lowest-index incomplete stage.
      status: "PENDING",
      rounds: draft.rounds,
      config: draft.config,
      transitionRule: draft.transitionRule,
      isPlayoff: true,
      parentStageId: stage.id,
    },
  });

  // The tied entrants, seeded in the closing stage's ranking order. They all share
  // the same rank by definition, so `entryRank` is the shared cut rank.
  await tx.stageSlot.createMany({
    data: plan.tiedEntrantIds.map((entrantId, i) => ({
      stageId: playoff.id,
      seed: i + 1,
      entryRank: plan.cutRank,
      ...(kind === "team" ? { teamId: entrantId } : { playerId: entrantId }),
    })),
  });

  let definiteSlotsCreated = 0;
  if (definiteSeeding.length > 0) {
    const alreadySeeded = await tx.stageSlot.count({ where: { stageId: nextStage.id } });
    if (alreadySeeded === 0) {
      await tx.stageSlot.createMany({
        data: definiteSeeding.map((slot) => ({
          stageId: nextStage.id,
          seed: slot.seed,
          entryRank: slot.entryRank,
          ...slotEntrantRef(slot),
        })),
      });
      definiteSlotsCreated = definiteSeeding.length;
    }
  }

  await markStageCompleted(tx, stage);

  return {
    playoffStageId: playoff.id,
    playoffIndex: draft.index,
    playoffSlotsCreated: plan.tiedEntrantIds.length,
    definiteSlotsCreated,
    alreadyApplied: false,
  };
}
