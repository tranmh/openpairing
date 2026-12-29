import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  manualTeamOrderProblem,
  sortTeams,
  type ManualTeamOrderProblem,
  type TeamForSort,
} from "@/lib/team/sort";
import { requireConfigPermission, requireTournamentAccess } from "@/lib/auth-helpers";
import { getTranslations } from "next-intl/server";
import { teamSortSchema as sortBodySchema } from "@/lib/validations/team";
import { logAudit, userActor } from "@/lib/audit";
import { authed, blocked, exit, pass, route, validate } from "@/lib/api/route";
import { isResortBlockedAfterRoundOne } from "@/lib/resort-policy";
import { lockTournamentTeams } from "@/lib/rounds/lock";
import { ROUND_WRITE_TX } from "@/lib/tx-policy";

type Params = { id: string };

export const POST = route<Params>(
  "POST /api/tournaments/[id]/teams/sort",
  { ns: "common" },
  async (request, { id }) => {
    const tc = await getTranslations("common");
    const tE = await getTranslations("apiError");
    const tApi = await getTranslations("tournamentApi");
    const authResult = authed(await requireTournamentAccess(id));

    const tournament = await db.tournament.findUnique({ where: { id } });
    if (!tournament) {
      return NextResponse.json(
        { error: tE("tournamentNotFound") },
        { status: 404 }
      );
    }

    // A team round robin / team bracket is drawn from the starting ranks:
    // once a round was paired, re-sorting would change the numbers but not
    // the schedule (same policy as players/resort, src/lib/resort-policy.ts).
    // The explained RESORT_SCHEDULE_BOUND block (class ii,
    // docs/plans/arbiter-flexibility.md, Phase 4). Swiss team pairs from the
    // ranks round by round and stays open.
    if (isResortBlockedAfterRoundOne(tournament.type)) {
      const startedRound = await db.round.findFirst({
        where: { tournamentId: id, status: { not: "PENDING" } },
        select: { id: true },
      });
      if (startedRound) {
        blocked(
          {
            code: "RESORT_SCHEDULE_BOUND",
            error: { ns: "common", key: "regenerateStartingRankBlockedScheduleBound" },
            legacyCode: "REGENERATE_BLOCKED_SCHEDULE_BOUND",
          },
          id,
        );
      }
    }

    const { mode, order, sortingDisplay: criterionOverride } = validate(
      sortBodySchema,
      await request.json().catch(() => ({})),
      { ns: "common", key: "validationFailed" },
    );

    if (mode === "manual" && !order) {
      return NextResponse.json(
        { error: tApi("manualSortRequiresOrder") },
        { status: 400 }
      );
    }

    // `sortingDisplay` = "sort by this criterion instead" (pre-R1 sort
    // dialog). One criterion per tournament drives display, the pre-R1 check
    // and the engine's ratings, so a different choice is persisted together
    // with the new ranks. Only meaningful for a rating sort, only before R1.
    // See docs/plans/pre-r1-sort-transparency.md.
    if (
      criterionOverride !== undefined &&
      criterionOverride !== tournament.sortingDisplay
    ) {
      // Changing the criterion changes a tournament setting: same config
      // permission as the settings PUT (OPERATIONS collaborators → 403).
      pass(await requireConfigPermission(authResult.permission));
    }
    if (criterionOverride !== undefined) {
      if (mode !== "rating_avg") {
        return NextResponse.json(
          {
            error: tc("validationFailed"),
            details: {
              formErrors: [],
              fieldErrors: { sortingDisplay: ["Only allowed with mode rating_avg"] },
            },
          },
          { status: 400 }
        );
      }
      // The current criterion is not a change — no round check needed.
      const pairedRound =
        criterionOverride === tournament.sortingDisplay
          ? null
          : await db.round.findFirst({
              where: { tournamentId: id, status: { not: "PENDING" } },
              select: { id: true },
            });
      if (pairedRound) {
        return NextResponse.json(
          {
            code: "SORT_CRITERION_PRE_R1_ONLY",
            error: tApi("sortCriterionChangeBeforeRoundOneOnly"),
          },
          { status: 409 }
        );
      }
    }
    const criterion = criterionOverride ?? tournament.sortingDisplay;
    const persistCriterion =
      criterionOverride !== undefined &&
      criterionOverride !== tournament.sortingDisplay;

    const teams = await db.team.findMany({
      where: { tournamentId: id },
      orderBy: { startingRank: "asc" },
      include: {
        members: {
          include: {
            player: {
              select: {
                ratingNational: true,
                ratingInternational: true,
              },
            },
          },
        },
      },
    });

    const teamsForSort: TeamForSort[] = teams.map((t) => ({
      id: t.id,
      name: t.name,
      members: t.members.map((m) => ({ player: m.player })),
    }));

    // A manual order lists every team exactly once, as the player seeding
    // asks it: a team left out would otherwise land at an arbitrary seed
    // (it once became seed 1) and decide a round robin's schedule / a
    // bracket without the arbiter having placed it.
    const orderAnswer = (problem: ManualTeamOrderProblem) => {
      const nameOf = (teamId: string) => teams.find((t) => t.id === teamId)?.name ?? teamId;
      switch (problem.code) {
        case "manualTeamOrderDuplicate":
          return NextResponse.json(
            { code: "MANUAL_TEAM_ORDER_INVALID", error: tApi("manualTeamOrderDuplicate", { team: nameOf(problem.teamId) }) },
            { status: 400 },
          );
        case "manualTeamOrderUnknownTeam":
          return NextResponse.json(
            { code: "MANUAL_TEAM_ORDER_INVALID", error: tApi("manualTeamOrderUnknownTeam", { teamId: problem.teamId }) },
            { status: 400 },
          );
        case "manualTeamOrderMissingTeams":
          return NextResponse.json(
            {
              code: "MANUAL_TEAM_ORDER_INVALID",
              error: tApi("manualTeamOrderMissingTeams", { teams: problem.teamIds.map(nameOf).join(", ") }),
            },
            { status: 400 },
          );
      }
    };
    if (mode === "manual" && order) {
      const problem = manualTeamOrderProblem(order, teams.map((t) => t.id));
      if (problem) return orderAnswer(problem);
    }

    const sorted = sortTeams(teamsForSort, mode, criterion, order);

    // Update startingRank for each team (and, for a criterion override, the
    // tournament's sortingDisplay) in one transaction.
    await db.$transaction(async (tx) => {
      // Global lock order (src/lib/rounds/lock.ts): every team in one
      // statement first (a restore or tournament deletion locks them FOR
      // UPDATE in one statement before the Tournament row), the per-team
      // writes, the Tournament row (sortingDisplay) last. A team deleted
      // since the read above is skipped (not a P2025 500).
      const locked = new Set(await lockTournamentTeams(tx, id));
      // A team added while this waited is not in the manual order: refused
      // under the lock as well (rolled back, nothing written).
      if (mode === "manual" && order) {
        const problem = manualTeamOrderProblem(order.filter((teamId) => locked.has(teamId)), [...locked]);
        if (problem) exit(orderAnswer(problem));
      }
      // The criterion is pre-R1 only: repeated under the lock as a new
      // statement — a round 1 generated meanwhile answers the pre-check's
      // 409 with nothing written.
      // So is the schedule-bound block of a team round robin / team bracket
      // (RESORT_SCHEDULE_BOUND, as the pre-check).
      const scheduleBound = isResortBlockedAfterRoundOne(tournament.type);
      if (persistCriterion || scheduleBound) {
        const pairedNow = await tx.round.findFirst({
          where: { tournamentId: id, status: { not: "PENDING" } },
          select: { id: true },
        });
        if (pairedNow && scheduleBound) {
          blocked(
            {
              code: "RESORT_SCHEDULE_BOUND",
              error: { ns: "common", key: "regenerateStartingRankBlockedScheduleBound" },
              legacyCode: "REGENERATE_BLOCKED_SCHEDULE_BOUND",
            },
            id,
          );
        }
        if (pairedNow && persistCriterion) {
          exit(
            NextResponse.json(
              {
                code: "SORT_CRITERION_PRE_R1_ONLY",
                error: tApi("sortCriterionChangeBeforeRoundOneOnly"),
              },
              { status: 409 }
            ),
          );
        }
      }
      for (const [index, team] of sorted.entries()) {
        if (!locked.has(team.id)) continue;
        await tx.team.update({
          where: { id: team.id },
          data: { startingRank: index + 1 },
        });
      }
      if (persistCriterion) {
        await tx.tournament.update({
          where: { id },
          data: { sortingDisplay: criterionOverride },
        });
        await logAudit(
          {
            tournamentId: id,
            actor: userActor(authResult.session),
            type: "TOURNAMENT_SETTINGS_UPDATED",
            entity: { type: "tournament", id },
            before: { sortingDisplay: tournament.sortingDisplay },
            after: { sortingDisplay: criterionOverride },
            meta: { reason: "pre-r1-sort" },
          },
          tx
        );
      }
    }, ROUND_WRITE_TX);

    return NextResponse.json({ success: true });
  },
);
