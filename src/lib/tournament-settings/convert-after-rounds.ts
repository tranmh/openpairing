/**
 * `convertType` once rounds were paired (docs/plans/arbiter-flexibility.md,
 * Phase 3), the parts below the route: where the plan starts from, the
 * planner's context, the summary the arbiter accepts, and the `tx` steps of
 * the conversion transaction (the re-plan under the lock, the writes by
 * mode, the round state after them). Also the tiebreak reset both
 * conversions (before round 1 and after rounds) offer.
 *
 * The route (PUT /api/tournaments/[id], its action module
 * `_actions/convert-after-rounds.ts`) keeps the acknowledgements, the
 * auto-backup, the transaction opener with the round lock, the FIDE revoke,
 * the audit entries and the responses. These writers do no audit.
 */
import type { FideModeStatus, Prisma, TiebreakType, Tournament, TournamentType } from "@/generated/prisma/client";
import type { ConversionContext, ConversionPlan } from "@/lib/tournament-conversion";
import {
  applyAdoptStageConversion,
  applyAppendStageConversion,
  applyInPlaceConversion,
  CONVERSION_ROUND_SELECT,
  conversionFingerprint,
  toConversionRounds,
  type ConversionRoundRow,
} from "@/lib/tournament-conversion-apply";
import { implicitStageTypeMismatch } from "@/lib/stages/type-mismatch";
import { isTeamTournament, isTournamentType } from "@/lib/tournament-types";
import { recommendedTiebreaksFor } from "@/lib/tiebreak/types";
import type { BlockInstance } from "@/lib/blocks/response";
import { onlineGamesRunningBlock } from "@/lib/rounds/delete-round";
import { countRunningOnlineGames } from "./round-facts";

type Tx = Prisma.TransactionClient;
type AcceptedPlan = Extract<ConversionPlan, { ok: true }>;

/** The tournament as the route reads it for a conversion after rounds. */
export interface ConversionTournament {
  type: TournamentType;
  rounds: number;
  fideMode: FideModeStatus;
  roundsList: ConversionRoundRow[];
  players: { active: boolean; group: string | null }[];
  teams: { active: boolean }[];
  stages?: { pairingSystem: string; isPlayoff: boolean; config: unknown }[];
  _count: { stages: number };
}

/** The conversion options of the request body. */
export interface ConversionOptions {
  totalRounds?: number;
  cutSize?: number;
  applyRecommendedTiebreaks?: boolean;
}

/** Where the plan starts from. */
export interface ConversionSource {
  /** The system the single implicit stage paired with, when it is not the type's. */
  mismatch: ReturnType<typeof implicitStageTypeMismatch>;
  /** `mismatch` when it names a tournament type, else null. */
  pairedAs: TournamentType | null;
  /** The type the rounds were paired as: `pairedAs`, else the tournament's type. */
  from: TournamentType;
  /** Active teams (team types) or players. */
  activeEntrants: number;
}

/**
 * The type disagrees with the system its single implicit stage paired the
 * rounds with (final review, the "Saturday state"): the rounds belong to
 * the stage's system, so the plan starts from it — converting to the type
 * re-syncs the stage, converting to the stage's system adopts it.
 */
export function conversionSource(tournament: ConversionTournament): ConversionSource {
  const mismatch = implicitStageTypeMismatch(tournament.stages ?? [], tournament.type);
  const pairedAs = mismatch && isTournamentType(mismatch) ? mismatch : null;
  const from: TournamentType = pairedAs ?? tournament.type;
  const activeEntrants = isTeamTournament(from)
    ? tournament.teams.filter((t) => t.active).length
    : tournament.players.filter((p) => p.active).length;
  return { mismatch, pairedAs, from, activeEntrants };
}

/** The planner's context for a set of rounds (the ones read first, or those under the lock). */
export function conversionContextFor(
  tournament: ConversionTournament,
  source: ConversionSource,
  options: ConversionOptions,
  wamGroupSizes: number[],
  wamCutGroups?: number[],
): (rows: readonly ConversionRoundRow[]) => ConversionContext {
  return (rows) => ({
    activePlayerCount: source.activeEntrants,
    fideMode: tournament.fideMode,
    rounds: toConversionRounds(rows),
    stageCount: tournament._count.stages,
    currentRounds: tournament.rounds,
    totalRounds: options.totalRounds,
    cutSize: options.cutSize,
    wamGroupSizes,
    ...(wamCutGroups !== undefined ? { wamCutGroups } : {}),
    pairedAs: source.mismatch,
  });
}

/** What the arbiter is asked to accept: kept, deleted, the new length. */
export function conversionSummary(plan: AcceptedPlan, newType: TournamentType) {
  return {
    mode: plan.mode,
    targetType: newType,
    keptRounds: plan.keptRounds,
    deletedRounds: plan.deletedRounds,
    totalRounds: plan.totalRounds,
    stage: plan.stage,
  };
}

/**
 * Under the round lock: the plan re-made from the rounds as they are now.
 * `true` when it differs from the plan the arbiter accepted (a result
 * entered or a round generated while the request waited) — the route
 * answers 409 before anything is written.
 */
export async function conversionPlanChanged(
  tx: Tx,
  args: {
    tournamentId: string;
    plan: AcceptedPlan;
    replan: (rows: readonly ConversionRoundRow[]) => ConversionPlan;
  },
): Promise<boolean> {
  const fresh = await tx.round.findMany({
    where: { tournamentId: args.tournamentId, status: { not: "PENDING" } },
    orderBy: { roundNumber: "asc" },
    select: CONVERSION_ROUND_SELECT,
  });
  return conversionFingerprint(args.replan(fresh)) !== conversionFingerprint(args.plan);
}

/**
 * Online play: a conversion after rounds may delete unplayed rounds, and a
 * game running or paused in one would go with it by cascade while its
 * players are at the board. Any running game of the tournament refuses the
 * conversion with ONLINE_GAMES_RUNNING (class ii; the way out is the Online
 * tab). Read before the writes and again under the round lock; `null` = none.
 */
export async function runningOnlineGamesBlock(
  client: Parameters<typeof countRunningOnlineGames>[0],
  tournamentId: string,
): Promise<BlockInstance | null> {
  const running = await countRunningOnlineGames(client, tournamentId);
  return running > 0 ? onlineGamesRunningBlock(running) : null;
}

/** The writes of an accepted plan, by its mode (src/lib/tournament-conversion-apply.ts). */
export async function applyConversionPlan(
  tx: Tx,
  args: { tournamentId: string; from: TournamentType; plan: AcceptedPlan; stageName: string },
): Promise<{ t: Tournament; stages: { stageId: string; nextStageId: string } | null }> {
  const { tournamentId: id, from, plan, stageName } = args;
  let t;
  let stages: { stageId: string; nextStageId: string } | null = null;
  if (plan.mode === "append-stage") {
    const appended = await applyAppendStageConversion(tx, { tournamentId: id, from, plan, stageName });
    t = appended.tournament;
    stages = { stageId: appended.stageId, nextStageId: appended.nextStageId };
  } else if (plan.mode === "adopt-stage") {
    t = await applyAdoptStageConversion(tx, { tournamentId: id, plan });
  } else {
    t = await applyInPlaceConversion(tx, { tournamentId: id, from, plan });
  }
  return { t, stages };
}

/**
 * Once more after the writes: a generation creating a brand-new round
 * meets this conversion only at the Tournament row; if it held the row
 * first, its round is visible now → `false` (the route answers 409, everything
 * rolled back). Adopting keeps every round whatever its status.
 */
export async function conversionRoundsUnchanged(
  tx: Tx,
  args: { tournamentId: string; plan: AcceptedPlan },
): Promise<boolean> {
  const { tournamentId: id, plan } = args;
  const after = await tx.round.findMany({
    where: { tournamentId: id, status: { not: "PENDING" } },
    select: { roundNumber: true, status: true },
  });
  return (
    after.length === plan.keptRounds.length &&
    after.every(
      (r) =>
        (plan.mode === "adopt-stage" || r.status === "COMPLETED") && plan.keptRounds.includes(r.roundNumber),
    )
  );
}

/**
 * The target type's recommended tiebreaks replace the configured ones.
 * Returns the tiebreaks written (the route audits the reset).
 */
export async function applyRecommendedTiebreakConfig(
  tx: Tx,
  args: { id: string; to: TournamentType },
): Promise<TiebreakType[]> {
  const { id, to } = args;
  await tx.tiebreakConfig.deleteMany({ where: { tournamentId: id } });
  await tx.tiebreakConfig.createMany({
    data: recommendedTiebreaksFor(to).map((tiebreakType, i) => ({
      tournamentId: id,
      tiebreakType,
      priority: i + 1,
    })),
  });
  return recommendedTiebreaksFor(to);
}
