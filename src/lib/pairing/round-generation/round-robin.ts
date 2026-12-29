import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getPlayerRating } from "@/lib/pairing/converter";
import {
  generateRoundRobinSchedule,
  getRoundRobinRoundCount,
  generateScheveningenSchedule,
  getScheveningenRoundCount,
  generateSimulSchedule,
  getSimulRoundCount,
} from "@/lib/pairing/round-robin";
import { shuffleInPlace } from "@/lib/shuffle";
import {
  assignSlotsToGroups,
  replaceStageSlots,
  snakeGroupAssignment,
} from "@/lib/stages/groups";
import {
  buildGroupedRoundRobinSchedule,
  stageCyclesFromConfig,
} from "@/lib/stages/grouped-rr";
import { isStageError } from "@/lib/stages/types";
import { refusalAnswer } from "./block-answer";
import { notYetMetIndividualRound } from "./not-yet-met-round";
import type { RoundGenerationContext } from "./context";
import { persistGeneratedRound } from "./persist-round";
import {
  makePlan,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlannedPairing,
  type PlannedRound,
  type PlanResult,
} from "./plan";

/**
 * Individual round-robin generation: `rrMode` manual / scheveningen /
 * simultaneous / standard, plus the grouped (Phase 5) stage variant.
 *
 * Except for `manual`, the whole schedule is materialized in one transaction —
 * a round-robin's real length is only knowable once the field is known.
 */
export async function generateRoundRobinRounds(
  ctx: RoundGenerationContext,
): Promise<NextResponse> {
  const planned = await planRoundRobinRounds(ctx);
  if (!planned.ok) return planned.response;
  return persistRoundRobinRounds(ctx, planned.plan);
}

/** A Berger round's pairings by seed position: position 0 is the bye. */
function scheduleRows(
  pairings: readonly { home: number; away: number }[],
  positionToPlayer: ReadonlyMap<number, string>,
  byeResult: PlannedPairing["result"],
  withByes: boolean,
): PlannedPairing[] {
  let boardNumber = 1;
  return pairings.map((pairing) => {
    if (withByes && (pairing.home === 0 || pairing.away === 0)) {
      // Bye pairing
      const realPosition = pairing.home === 0 ? pairing.away : pairing.home;
      return {
        boardNumber: boardNumber++,
        whitePlayerId: positionToPlayer.get(realPosition)!,
        blackPlayerId: null,
        result: byeResult,
      };
    }
    // Regular pairing: home = white, away = black
    return {
      boardNumber: boardNumber++,
      whitePlayerId: positionToPlayer.get(pairing.home)!,
      blackPlayerId: positionToPlayer.get(pairing.away)!,
      result: "NOT_PLAYED",
    };
  });
}

/**
 * The round-robin plan: the manual mode's one round (empty, or pre-filled
 * with pairs who have not met after a conversion), or the whole schedule of
 * the grouped / Scheveningen / simultaneous / standard mode. Reads only; the
 * "random" seed order is drawn here, so a preview shows the drawn order.
 */
export async function planRoundRobinRounds(ctx: RoundGenerationContext): Promise<PlanResult> {
  const {
    id,
    tournament,
    activeStage,
    rrMode,
    stageGroups,
    nextRoundNumber,
    byeResult,
  } = ctx;
  const { tStages } = ctx.t;

  // Manual mode: create one empty round at a time. A round robin converted
  // from another system mid-event (docs/plans/arbiter-flexibility.md, Phase
  // 3) gets the round pre-filled with pairs who have not met yet, editable.
  if (rrMode === "manual") {
    const prefill = await notYetMetIndividualRound(ctx);
    const rows: PlannedPairing[] = [];
    if (prefill) {
      let boardNumber = 1;
      for (const pair of prefill.pairs) {
        rows.push({
          boardNumber: boardNumber++,
          whitePlayerId: pair.white,
          blackPlayerId: pair.black,
          result: "NOT_PLAYED",
          isManual: false,
        });
      }
      for (const playerId of prefill.byes) {
        rows.push({
          boardNumber: boardNumber++,
          whitePlayerId: playerId,
          blackPlayerId: null,
          result: byeResult,
          isManual: false,
        });
      }
    }
    return makePlan("round-robin", prefill ? "manual-prefill" : "manual", nextRoundNumber, [
      plannedRound(nextRoundNumber, {}, rows),
    ]);
  }

  // Standard, Scheveningen, Simultaneous: generate ALL rounds at once. A
  // second request (nextRoundNumber !== 1) never gets here: the prelude's
  // readiness guards answer SCHEDULE_ALREADY_GENERATED (isScheduleAlreadyGenerated).

  // Load active players sorted by startingRank
  const players = await db.player.findMany({
    where: { tournamentId: id, active: true },
    orderBy: { startingRank: "asc" },
    select: {
      id: true,
      startingRank: true,
      ratingNational: true,
      ratingInternational: true,
      ratingNationalAtStart: true,
      ratingInternationalAtStart: true,
      group: true,
    },
  });

  /**
   * Seed order for a round-robin field, per the tournament's `rrSortOrder`
   * ("rank" = the `startingRank` order the query already returns, "rating",
   * or "random"). Shared by the grouped and the standard generator so the two
   * cannot drift apart — the grouped stage's `StageSlot.seed` order IS this
   * order, and the snake group assignment reads it.
   */
  const sortPlayersByRrOrder = <T extends {
    id: string;
    ratingNational: number;
    ratingInternational: number;
  }>(field: T[]): T[] => {
    const rrSortOrder =
      (tournament as { rrSortOrder?: string }).rrSortOrder ?? "rank";
    const sorted = [...field];
    if (rrSortOrder === "rating") {
      sorted.sort(
        (a, b) =>
          getPlayerRating(
            b.ratingNational,
            b.ratingInternational,
            tournament.sortingDisplay
          ) -
          getPlayerRating(
            a.ratingNational,
            a.ratingInternational,
            tournament.sortingDisplay
          )
      );
    } else if (rrSortOrder === "random") {
      shuffleInPlace(sorted);
    }
    // "rank" — already sorted by startingRank
    return sorted;
  };

  // ─── Grouped round-robin stage (Phase 5) ──────────────────────────
  // A stage with `StageGroup` rows plays one Berger schedule PER GROUP and
  // each tournament round is the union of the groups' rounds. A classic
  // round-robin tournament has zero group rows and falls straight through to
  // the existing standard/Scheveningen/simultaneous code below, unchanged.
  //
  // Grouped generation takes precedence over `rrMode` scheveningen /
  // simultaneous: those are whole-tournament formats (they partition the field
  // themselves, via `Player.group` / a host player) and cannot be nested
  // inside stage groups. `rrMode: "manual"` still wins — it is handled above
  // and means "the arbiter pairs by hand", for which the groups are only
  // metadata.
  //
  // The roster is (re)built in persist rather than trusted from SETUP time:
  // the pipeline may have been authored before the players were registered,
  // so the field is only final now. `replaceStageSlots` refuses to touch a
  // roster that came from a cut, which is what keeps this from ever
  // clobbering a later stage's qualifiers.
  if (stageGroups.length > 0) {
    const entrantIds = sortPlayersByRrOrder(players).map((p) => p.id);
    // The stage's own `doubleRound` flag wins over the tournament's `replays`.
    const cycles = stageCyclesFromConfig(activeStage.config, tournament.replays);

    // Same pure assignment `assignSlotsToGroups` persists, so the schedule
    // and the stored `StageSlot.groupId` values cannot disagree.
    const assignment = snakeGroupAssignment(entrantIds.length, stageGroups.length);
    const groupEntrants = stageGroups.map((group, position) => ({
      groupIndex: group.index,
      entrantIds: entrantIds.filter((_, i) => assignment[i] === position),
    }));

    let schedule;
    try {
      schedule = buildGroupedRoundRobinSchedule(groupEntrants, cycles);
    } catch (err) {
      if (isStageError(err) && err.code === "GROUP_TOO_SMALL") {
        return refused(NextResponse.json(
          { code: "STAGE_GROUP_TOO_SMALL", error: tStages("groupTooSmall"), details: err.details },
          { status: 400 },
        ));
      }
      throw err;
    }
    const totalRounds = schedule.length;

    // Continuous GLOBAL round numbering (plan §Architecture decisions 3):
    // the stage-local round number is offset by the rounds already played
    // in the pipeline — for a grouped stage-0 that offset is 0.
    const rounds: PlannedRound[] = schedule.map((groupedRound) => {
      let boardNumber = 1;
      return plannedRound(
        nextRoundNumber + groupedRound.stageRoundNumber - 1,
        {},
        groupedRound.pairings.map((pairing) => ({
          boardNumber: boardNumber++,
          whitePlayerId: pairing.whiteId,
          blackPlayerId: pairing.blackId,
          result: pairing.blackId === null ? byeResult : "NOT_PLAYED",
        })),
      );
    });
    return makePlan("round-robin", "groups", nextRoundNumber, rounds, { totalRounds, entrantIds });
  }

  if (rrMode === "scheveningen") {
    // Scheveningen: split players into groups
    const groupA = players.filter((p) => p.group === "A");
    const groupB = players.filter((p) => p.group === "B");

    if (groupA.length === 0 || groupB.length === 0) {
      return refused(refusalAnswer(ctx, "playersInGroupsRequired"));
    }

    const unassigned = players.filter(
      (p) => p.group !== "A" && p.group !== "B"
    );
    if (unassigned.length > 0) {
      return refused(refusalAnswer(ctx, "playersWithoutGroup", { count: unassigned.length }));
    }

    const cycles = tournament.replays ?? 1;
    const schedule = generateScheveningenSchedule(
      groupA.length,
      groupB.length,
      cycles
    );
    const totalRounds = getScheveningenRoundCount(
      groupA.length,
      groupB.length,
      cycles
    );

    // Position mapping: 1..a = Group A, a+1..a+b = Group B
    const positionToPlayer = new Map<number, string>();
    groupA.forEach((p, idx) => positionToPlayer.set(idx + 1, p.id));
    groupB.forEach((p, idx) =>
      positionToPlayer.set(groupA.length + idx + 1, p.id)
    );

    const rounds = schedule.map((rrRound) =>
      plannedRound(rrRound.roundNumber, {}, scheduleRows(rrRound.pairings, positionToPlayer, byeResult, false)),
    );
    return makePlan("round-robin", "scheveningen", nextRoundNumber, rounds, { totalRounds });
  }

  if (rrMode === "simultaneous") {
    // Simultaneous: host plays everyone
    const hostPlayerId = (tournament as { rrHostPlayerId?: string })
      .rrHostPlayerId;
    if (!hostPlayerId) {
      return refused(refusalAnswer(ctx, "hostPlayerRequired"));
    }

    const hostPlayer = players.find((p) => p.id === hostPlayerId);
    if (!hostPlayer) {
      return refused(refusalAnswer(ctx, "hostPlayerNotInTournament"));
    }

    if (players.length < 2) {
      return refused(refusalAnswer(ctx, "minTwoActivePlayersRequired"));
    }

    const opponents = players.filter((p) => p.id !== hostPlayerId);
    const cycles = tournament.replays ?? 1;
    const schedule = generateSimulSchedule(opponents.length, cycles);
    const totalRounds = getSimulRoundCount(cycles);

    // Position mapping: 1 = host, 2..N = opponents
    const positionToPlayer = new Map<number, string>();
    positionToPlayer.set(1, hostPlayerId);
    opponents.forEach((p, idx) =>
      positionToPlayer.set(idx + 2, p.id)
    );

    const rounds = schedule.map((rrRound) =>
      plannedRound(rrRound.roundNumber, {}, scheduleRows(rrRound.pairings, positionToPlayer, byeResult, false)),
    );
    return makePlan("round-robin", "simultaneous", nextRoundNumber, rounds, { totalRounds });
  }

  // Standard RR (existing logic) — rrMode === "standard"
  if (players.length < 3) {
    return refused(refusalAnswer(ctx, "minThreePlayersForRoundRobin"));
  }

  const sortedPlayers = sortPlayersByRrOrder(players);

  // Build position (1-based) → playerId map
  const positionToPlayer = new Map<number, string>();
  sortedPlayers.forEach((p, idx) => {
    positionToPlayer.set(idx + 1, p.id);
  });

  const cycles = tournament.replays ?? 1;
  const schedule = generateRoundRobinSchedule(players.length, cycles);
  const totalRounds = getRoundRobinRoundCount(players.length, cycles);

  const rounds = schedule.map((rrRound) =>
    plannedRound(rrRound.roundNumber, {}, scheduleRows(rrRound.pairings, positionToPlayer, byeResult, true)),
  );
  return makePlan("round-robin", "standard", nextRoundNumber, rounds, { totalRounds });
}

/** Write a round-robin plan: the manual round, or the schedule with its round count. */
export async function persistRoundRobinRounds(
  ctx: RoundGenerationContext,
  plan: GenerationPlan,
): Promise<NextResponse> {
  const { activeStage, stageGroups, tournamentRoundsSync } = ctx;

  if (plan.variant === "manual" || plan.variant === "manual-prefill") {
    // The round, with the pre-filled pairs (editable) after a conversion.
    // GAME mode Chess960 finds no pairings yet — manual pairings are stamped
    // when they are created via the pairings endpoint.
    const persisted = await persistGeneratedRound(ctx, [plan.rounds[0]], {
      placeholder: { kind: "discardLeftover" },
      tournamentStep: { kind: "start" },
      // Difference to verify (entropy round 2): no withdrawn re-check — accepted: round 1 is covered by markStageActive's roundOneSeatsAny, a later round has only a millisecond window.
      recheckWithdrawn: "none",
      publish: "all",
      audit: { meta: { mode: "round-robin-manual" }, startingOrder: true },
    });
    const newRound = persisted.rounds[0];
    return NextResponse.json(
      {
        id: newRound.id,
        roundNumber: newRound.roundNumber,
        status: newRound.status,
      },
      { status: 201 }
    );
  }

  const totalRounds = plan.data.totalRounds as number;
  const grouped = plan.variant === "groups";

  // Create all rounds + pairings in a single transaction
  const persisted = await persistGeneratedRound(ctx, plan.rounds, {
    placeholder: { kind: "discardLeftover" },
    beforeRounds: grouped
      ? async (tx) => {
          await replaceStageSlots(tx, activeStage.id, plan.data.entrantIds as string[], false);
          await assignSlotsToGroups(tx, activeStage.id, stageGroups);
        }
      : undefined,
    // Auto-set tournament.rounds to the real schedule length (single-stage
    // only — see `tournamentRoundsSync`) and transition status.
    tournamentStep: { kind: "schedule", set: tournamentRoundsSync(totalRounds) },
    // Stage mirror: activate + adopt the schedule's real round count
    // (the generator just rewrote Tournament.rounds to it).
    stageRounds: totalRounds,
    // Difference to verify (entropy round 2): no withdrawn re-check — accepted: round 1 is covered by markStageActive's roundOneSeatsAny, a later round has only a millisecond window.
    recheckWithdrawn: "none",
    publish: "schedule",
    audit: {
      meta: grouped ? { mode: "round-robin-groups", groupCount: stageGroups.length } : undefined,
      startingOrder: true,
    },
  });
  return NextResponse.json(
    persisted.rounds.map((r) => ({
      id: r.id,
      roundNumber: r.roundNumber,
      status: r.status,
    })),
    { status: 201 }
  );
}
