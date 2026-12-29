/**
 * The writes of a type conversion (`PUT /api/tournaments/[id]
 * {action:"convertType"}`), docs/plans/arbiter-flexibility.md Phase 3.
 *
 * The planner (`planTypeConversion`, tournament-conversion.ts) decides; these
 * `tx` writers carry the decision out. The route keeps the guards, the
 * auto-backup, the transaction opener with its lock and re-checks, the audit
 * entries and the response (src/lib/CLAUDE.md, "Route logic split").
 *
 * Lock order (src/lib/rounds/lock.ts): the route takes `lockTournamentRounds`
 * first; the writers then touch the rounds (deleted, stamped), the Tournament
 * row, and the Stage rows last.
 */
import { Prisma, type StagePairingSystem, type Tournament, type TournamentType } from "@/generated/prisma/client";
import { stageSystemForTournamentType } from "@/lib/stages/mapping";
import { syncImplicitStageToType, syncSingleStageRounds } from "@/lib/stages/ensure-stage";
import { isKnockoutSystem, isSystem } from "@/lib/tournament-types";
import { teamOptionPatch } from "@/lib/team/system-options";
import { tournamentDefaults } from "@/lib/validations/tournament";
import type { ConversionData, ConversionPlan, ConversionRound } from "./tournament-conversion";

type Tx = Prisma.TransactionClient;
type AcceptedPlan = Extract<ConversionPlan, { ok: true }>;

/** A round as the conversion reads it (the route's load and its re-read under the lock). */
export interface ConversionRoundRow {
  roundNumber: number;
  status: string;
  wamPhase?: string | null;
  pairings?: { isManual: boolean }[];
  teamPairings?: { isManual: boolean }[];
}

/** The `select` of a ConversionRoundRow. */
export const CONVERSION_ROUND_SELECT = {
  id: true,
  roundNumber: true,
  status: true,
  wamPhase: true,
  pairings: { select: { isManual: true } },
  teamPairings: { select: { isManual: true } },
} as const;

/** The planner's view of the rows: a round is made by hand when it has no pairings or every one was placed by hand. */
export function toConversionRounds(rows: readonly ConversionRoundRow[]): ConversionRound[] {
  return rows.map((r) => {
    const placed = [...(r.pairings ?? []), ...(r.teamPairings ?? [])];
    return {
      roundNumber: r.roundNumber,
      status: r.status,
      wamPhase: r.wamPhase ?? null,
      handMade: placed.length > 0 ? placed.every((p) => p.isManual) : r.pairings !== undefined,
    };
  });
}

/** What a conversion decided on, to compare the read before the transaction with the one under the lock. */
export function conversionFingerprint(plan: ConversionPlan): string {
  if (!plan.ok) return `refused:${plan.reason}`;
  return `${plan.mode}:${plan.keptRounds.join(",")}:${plan.deletedRounds.join(",")}`;
}

/**
 * The transition rule of the stage the appended knockout stage follows: the
 * best `cutSize` of the standings in their order, or — for a WAM of several
 * groups — the best `perGroup` of each group, seeded across the groups
 * (A1, B1, …, A2, B2, …; `src/lib/stages/seeding.ts`). With an EVEN number
 * of groups the bracket never opens with two players of one group; with an
 * odd number it can (3 groups, 2 each: C1–C2 — characterized in
 * src/lib/stages/__tests__/cross-group-snake-odd-groups.test.ts; the convert
 * dialog says so; a seeding that avoids it is an open issue). A tie the
 * tiebreaks cannot split is the arbiter's to resolve in the stage dialog.
 */
export function knockoutCutRule(cut: { cutSize: number; perGroup: number | null }) {
  if (cut.perGroup !== null) {
    return {
      kind: "TOP_K_PER_GROUP" as const,
      k: cut.perGroup,
      seeding: "CROSS_GROUP_SNAKE" as const,
      tieAtCut: "TIEBREAK" as const,
    };
  }
  return { kind: "TOP_K" as const, k: cut.cutSize, seeding: "PRESERVE_RANK" as const, tieAtCut: "TIEBREAK" as const };
}

/**
 * The rounds side of every conversion with rounds: delete the rounds without
 * results (and, for a non-Swiss target, PENDING placeholders), and record on
 * each kept round the system that paired it when it was paired before
 * `Round.pairingSystem` existed — the source system.
 */
async function settleRounds(tx: Tx, tournamentId: string, from: TournamentType, plan: AcceptedPlan) {
  if (plan.deletedRounds.length > 0) {
    await tx.round.deleteMany({ where: { tournamentId, roundNumber: { in: plan.deletedRounds } } });
  }
  if (plan.discardPendingRounds) {
    await tx.round.deleteMany({ where: { tournamentId, status: "PENDING" } });
  }
  if (plan.keptRounds.length > 0) {
    await tx.round.updateMany({
      where: { tournamentId, roundNumber: { in: plan.keptRounds }, pairingSystem: null },
      data: { pairingSystem: stageSystemForTournamentType(from) },
    });
  }
}

/**
 * In place: the tournament and its single stage take the new type. With kept
 * rounds the tournament (and stage) run on; with none it is back before
 * round 1.
 */
export async function applyInPlaceConversion(
  tx: Tx,
  args: { tournamentId: string; from: TournamentType; plan: AcceptedPlan },
): Promise<Tournament> {
  const { tournamentId, from, plan } = args;
  await settleRounds(tx, tournamentId, from, plan);
  const played = plan.keptRounds.length > 0;
  const t = await tx.tournament.update({
    where: { id: tournamentId },
    // Leaving COMPLETED (a finished tournament converted) clears completedAt.
    data: { ...plan.data, status: played ? "IN_PROGRESS" : "SETUP", completedAt: null },
  });
  // Round generation dispatches on the stage's system.
  const stage = await syncImplicitStageToType(tx, t);
  if (stage) {
    await tx.stage.update({ where: { id: stage.id }, data: { status: played ? "ACTIVE" : "PENDING" } });
  }
  return t;
}

/**
 * Replace a stage plan by its first stage before round 1 (an accepted
 * CONVERT_REPLACES_STAGE_PLAN, final review): every later stage is deleted
 * (their slots and groups cascade; nothing was played in them) and the first
 * one becomes terminal, so `syncImplicitStageToType` can then re-point it at
 * the new type like any implicit stage. Run after the Tournament write (Stage
 * rows after the Tournament row in the global lock order). Returns how many
 * stages were deleted.
 */
export async function collapseToFirstStage(tx: Tx, tournamentId: string): Promise<number> {
  const stages = await tx.stage.findMany({
    where: { tournamentId },
    orderBy: { index: "asc" },
    select: { id: true },
  });
  if (stages.length <= 1) return 0;
  const [first] = stages;
  const { count } = await tx.stage.deleteMany({ where: { tournamentId, id: { not: first.id } } });
  await tx.stage.update({
    where: { id: first.id },
    data: { transitionRule: Prisma.DbNull, isPlayoff: false },
  });
  return count;
}

/**
 * Adopt the stage's system (a type that disagreed with its single implicit
 * stage, final review): only the type changes, every round stays — each
 * one stamped with the system that paired it — and the stage keeps its
 * system and config; its planned length follows `Tournament.rounds`
 * (`syncSingleStageRounds`). A knockout type gets the creation defaults for
 * the bracket settings the settings form requires when they are unset.
 */
export async function applyAdoptStageConversion(
  tx: Tx,
  args: { tournamentId: string; plan: AcceptedPlan },
): Promise<Tournament> {
  const { tournamentId, plan } = args;
  const target = plan.data.type;
  // Every round was paired by the stage's system, which the type now names.
  await settleRounds(tx, tournamentId, target, plan);
  const data: ConversionData = { ...plan.data };
  if (isKnockoutSystem(target)) {
    const current = await tx.tournament.findUnique({
      where: { id: tournamentId },
      select: { koBracketFormat: true, koSeedingMethod: true },
    });
    if (!current?.koBracketFormat) data.koBracketFormat = tournamentDefaults.koBracketFormat!;
    if (!current?.koSeedingMethod) data.koSeedingMethod = tournamentDefaults.koSeedingMethod!;
    // KNOCKOUT_TEAM has no double elimination (altbach-day FINDING-17).
    Object.assign(data, teamOptionPatch(target, { koBracketFormat: data.koBracketFormat ?? current?.koBracketFormat }));
  }
  if (isSystem(target, "RR_TEAM")) {
    // RR_TEAM has no Scheveningen / simultaneous mode (altbach-day FINDING-18).
    const current = await tx.tournament.findUnique({ where: { id: tournamentId }, select: { rrMode: true } });
    Object.assign(data, teamOptionPatch(target, { rrMode: current?.rrMode }));
  }
  const t = await tx.tournament.update({ where: { id: tournamentId }, data });
  await syncSingleStageRounds(tx, tournamentId, t.rounds);
  return t;
}

/**
 * Append a knockout stage: stage 0 (the played rounds, its system unchanged)
 * ends after them with a TOP_K cut (per group for a WAM of several groups); the new knockout stage waits (PENDING)
 * for its roster, which the stage close materializes from the standings.
 * Returns the tournament and both stage ids.
 */
export async function applyAppendStageConversion(
  tx: Tx,
  args: { tournamentId: string; from: TournamentType; plan: AcceptedPlan; stageName: string },
): Promise<{ tournament: Tournament; stageId: string; nextStageId: string }> {
  const { tournamentId, from, plan, stageName } = args;
  const stagePlan = plan.stage;
  if (!stagePlan) throw new Error("applyAppendStageConversion needs an append-stage plan");
  await settleRounds(tx, tournamentId, from, plan);
  const tournament = await tx.tournament.update({
    where: { id: tournamentId },
    data: { ...plan.data, status: "IN_PROGRESS", completedAt: null },
  });
  const [stage] = await tx.stage.findMany({ where: { tournamentId }, orderBy: { index: "asc" } });
  if (!stage) throw new Error(`Tournament ${tournamentId} has no stage to append to`);
  await tx.stage.update({
    where: { id: stage.id },
    data: {
      rounds: plan.keptRounds.length,
      transitionRule: knockoutCutRule(stagePlan),
      status: "ACTIVE",
    },
  });
  const pairingSystem: StagePairingSystem = stagePlan.pairingSystem;
  const next = await tx.stage.create({
    data: {
      tournamentId,
      index: stage.index + 1,
      name: stageName,
      pairingSystem,
      status: "PENDING",
      rounds: stagePlan.rounds,
      config: { pairingSystem, bracketFormat: "SINGLE_ELIMINATION" },
      isPlayoff: false,
    },
  });
  return { tournament, stageId: stage.id, nextStageId: next.id };
}
