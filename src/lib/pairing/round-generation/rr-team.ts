import { NextResponse } from "next/server";
import {
  generateRoundRobinSchedule,
  getRoundRobinRoundCount,
  hasScheduleOptions,
  scheduleOptionsOf,
} from "@/lib/pairing/round-robin";
import { bergerPositions } from "@/lib/league/draw-numbers";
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
import { shuffleInPlace } from "@/lib/shuffle";
import { getTeamAverageRating } from "@/lib/team/sort";
import { refusalAnswer } from "./block-answer";
import { notYetMetTeamRound } from "./not-yet-met-round";
import { buildManualMatchBoards } from "@/lib/team/manual-pairings";
import type { RoundGenerationContext } from "./context";
import { persistGeneratedRound } from "./persist-round";
import { isLineupDivision, pendingLineupBoards } from "@/lib/league/lineup-mode";
import { byeLineup, eligibleTeamEntrants, loadTeamEntrants, teamByeMatch, teamMatchBoards } from "./team-entrants";
import {
  makePlan,
  plannedMatch,
  plannedRound,
  refused,
  type GenerationPlan,
  type PlannedTeamMatch,
  type PlanResult,
} from "./plan";

/**
 * Team round-robin (RR_TEAM) generation: `rrMode` manual or standard, plus the
 * grouped (Phase 5) stage variant. Mirror of the individual round-robin
 * generator on `TeamPairing` + `BoardPairing`.
 */
export async function generateRoundRobinTeamRounds(
  ctx: RoundGenerationContext,
): Promise<NextResponse> {
  const planned = await planRoundRobinTeamRounds(ctx);
  if (!planned.ok) return planned.response;
  return persistRoundRobinTeamRounds(ctx, planned.plan);
}

/**
 * The team round-robin plan: the manual mode's one round (empty, or
 * pre-filled after a conversion), or the whole schedule with every match's
 * boards. Reads only; the "random" seed order is drawn here.
 */
export async function planRoundRobinTeamRounds(ctx: RoundGenerationContext): Promise<PlanResult> {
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

  // Manual mode: create one empty round at a time. A team round robin
  // converted from Swiss team mid-event (docs/plans/arbiter-flexibility.md,
  // Phase 3) gets the round pre-filled with matches of teams that have not
  // met yet (home = the team that had home less often), editable.
  if (rrMode === "manual") {
    const prefill = await notYetMetTeamRound(ctx);
    const matches: PlannedTeamMatch[] = [];
    if (prefill) {
      // League mode: no boards until the lineups are in, a bye seats nobody.
      const league = isLineupDivision(tournament);
      const lineup = (teamId: string) => (league ? [] : (prefill.teams.get(teamId)?.lineup ?? []));
      for (const match of prefill.round.pairs) {
        const built = league ? pendingLineupBoards() : buildManualMatchBoards(lineup(match.white), lineup(match.black), tournament);
        matches.push(plannedMatch(match.white, match.black, built, { isManual: false }));
      }
      for (const teamId of prefill.round.byes) {
        matches.push(teamByeMatch(teamId, lineup(teamId), tournament, byeResult, { isManual: false }));
      }
    }
    return makePlan("rr-team", prefill ? "manual-prefill" : "manual", nextRoundNumber, [
      plannedRound(nextRoundNumber, {}, [], matches),
    ]);
  }

  // Standard mode: generate ALL rounds at once. A second request never gets
  // here: the prelude answers SCHEDULE_ALREADY_GENERATED (isScheduleAlreadyGenerated).

  // Load teams with members
  const teams = await loadTeamEntrants(id);

  // Teams that are not withdrawn (Team.active) and can seat at least one
  // active player. A team short of boards plays: each board it cannot staff
  // is lost by forfeit (buildMatchBoards; the readiness names it).
  // A division in league mode: every team not withdrawn (it fields players by lineup).
  const eligibleTeams = eligibleTeamEntrants(teams, isLineupDivision(tournament));

  if (eligibleTeams.length < 3) {
    return refused(refusalAnswer(ctx, "minThreeTeamsForRoundRobin"));
  }

  // Sort teams by rrSortOrder
  const rrSortOrder =
    (tournament as { rrSortOrder?: string }).rrSortOrder ?? "rank";

  const sortedTeams = [...eligibleTeams];
  if (rrSortOrder === "rating") {
    sortedTeams.sort(
      (a, b) =>
        getTeamAverageRating(
          b.members.map((m) => ({
            boardNumber: m.boardNumber,
            player: m.player,
          })),
          tournament.boardCount,
          tournament.sortingDisplay
        ) -
        getTeamAverageRating(
          a.members.map((m) => ({
            boardNumber: m.boardNumber,
            player: m.player,
          })),
          tournament.boardCount,
          tournament.sortingDisplay
        )
    );
  } else if (rrSortOrder === "random") {
    shuffleInPlace(sortedTeams);
  }
  // "rank" — already sorted by startingRank

  /** A team match (boards by the builders) or, without an away team, a team bye. */
  const teamMatch = (homeTeam: (typeof teams)[number], awayTeam: (typeof teams)[number] | null): PlannedTeamMatch => {
    if (awayTeam === null) {
      return teamByeMatch(homeTeam.id, byeLineup(homeTeam, tournament), tournament, byeResult);
    }
    return plannedMatch(homeTeam.id, awayTeam.id, teamMatchBoards(homeTeam, awayTeam, tournament));
  };

  // ─── Grouped team round-robin stage (Phase 5) ─────────────────────
  // Mirror of the individual grouped branch: one Berger schedule per
  // StageGroup, unioned per round.
  // Team KO is single-elimination only (src/lib/knockout/CLAUDE.md), which is
  // enforced structurally by `knockoutTeamStageConfigSchema` and again by the
  // KNOCKOUT_TEAM generator — nothing extra is needed here.
  if (stageGroups.length > 0) {
    // Draw numbers and the schedule options (team leagues, Phase 3) fix a
    // single table's Berger positions and rounds; a grouped stage snakes the
    // teams into its groups and would silently ignore them (review finding
    // 15): refused, explained — clear them or play one round robin.
    if (sortedTeams.some((t) => t.drawNumber != null) || hasScheduleOptions(scheduleOptionsOf(tournament))) {
      return refused(refusalAnswer(ctx, "scheduleOptionsGroupedStage"));
    }
    const teamById = new Map(sortedTeams.map((t) => [t.id, t]));
    const entrantIds = sortedTeams.map((t) => t.id);
    const cycles = stageCyclesFromConfig(activeStage.config, tournament.replays);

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

    const rounds = schedule.map((groupedRound) =>
      plannedRound(
        nextRoundNumber + groupedRound.stageRoundNumber - 1,
        {},
        [],
        groupedRound.pairings.map((pairing) =>
          teamMatch(
            teamById.get(pairing.whiteId)!,
            pairing.blackId === null ? null : teamById.get(pairing.blackId)!,
          ),
        ),
      ),
    );
    return makePlan("rr-team", "groups", nextRoundNumber, rounds, { totalRounds, entrantIds });
  }

  // Berger position (1-based) → team: the sort order above, a team's draw
  // number (team leagues, Phase 3; Team.drawNumber) fixing its position — one
  // mechanism (src/lib/league/draw-numbers.ts). Without draw numbers the
  // positions are the sort order, as before.
  const positions = bergerPositions(sortedTeams);
  if (!positions.ok) {
    return refused(refusalAnswer(ctx, "drawNumbersInvalid", { drawNumber: positions.params.drawNumber, max: positions.params.max }));
  }
  const positionToTeam = positions.byPosition;

  const cycles = tournament.replays ?? 1;
  // An odd field whose free number is not the highest one (a draw number took
  // it) plays the even table with that number as the bye; otherwise the
  // table of the field itself (position 0 = the bye), as before.
  const tableSize =
    positions.byePosition !== null && positions.byePosition !== positions.size ? positions.size : eligibleTeams.length;
  // The division's schedule options (Phase 3, findings P3); all off = FIDE C.05.
  // The division's schedule options (Phase 3); a mirrored return leg needs
  // two cycles — the settings refuse it otherwise, a stored mismatch falls
  // back to the FIDE return leg rather than failing the generation.
  const options = scheduleOptionsOf(tournament);
  const schedule = generateRoundRobinSchedule(tableSize, cycles, cycles === 2 ? options : { ...options, returnLeg: "fide" });
  const totalRounds = getRoundRobinRoundCount(eligibleTeams.length, cycles);

  const rounds = schedule.map((rrRound) =>
    plannedRound(
      rrRound.roundNumber,
      {},
      [],
      rrRound.pairings.map((pairing) => {
        const home = positionToTeam.get(pairing.home);
        const away = positionToTeam.get(pairing.away);
        if (!home || !away) {
          // Bye: one team gets a bye (position 0, or the free number)
          return teamMatch((home ?? away)!, null);
        }
        // Regular team match
        return teamMatch(home, away);
      }),
    ),
  );
  return makePlan("rr-team", "standard", nextRoundNumber, rounds, { totalRounds });
}

/** Write a team round-robin plan: the manual round, or the schedule with its round count. */
export async function persistRoundRobinTeamRounds(
  ctx: RoundGenerationContext,
  plan: GenerationPlan,
): Promise<NextResponse> {
  const { activeStage, stageGroups, tournamentRoundsSync } = ctx;

  if (plan.variant === "manual" || plan.variant === "manual-prefill") {
    // The round, with the pre-filled matches (editable) after a conversion.
    // GAME mode Chess960 finds no pairings yet — manual pairings are stamped
    // when they are created via the pairings endpoint.
    const persisted = await persistGeneratedRound(ctx, [plan.rounds[0]], {
      placeholder: { kind: "discardLeftover" },
      tournamentStep: { kind: "start" },
      // A team withdrawn while the round was pre-filled (after the
      // Tournament row lock); an empty manual round has no row to find.
      recheckWithdrawn: "teams",
      // As the individual manual round. Team rounds have no Pairing rows, so
      // the notification mails nobody (notifyRoundPublished builds its mails
      // from `round.pairings` only).
      publish: "all",
      audit: { meta: { mode: "rr-team-manual" }, startingOrder: true },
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

  // Create all rounds + team pairings + board pairings in a single transaction
  const persisted = await persistGeneratedRound(ctx, plan.rounds, {
    placeholder: { kind: "discardLeftover" },
    beforeRounds: grouped
      ? async (tx) => {
          await replaceStageSlots(tx, activeStage.id, plan.data.entrantIds as string[], true);
          await assignSlotsToGroups(tx, activeStage.id, stageGroups);
        }
      : undefined,
    tournamentStep: { kind: "schedule", set: tournamentRoundsSync(totalRounds) },
    // Stage mirror: activate + adopt the schedule's real round count.
    stageRounds: totalRounds,
    // A team withdrawn while the schedule was planned would sit in every one
    // of its rounds: refuse the whole schedule (after the Tournament row lock).
    recheckWithdrawn: "teams",
    publish: "schedule",
    audit: {
      meta: grouped ? { mode: "round-robin-team-groups", groupCount: stageGroups.length } : undefined,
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
