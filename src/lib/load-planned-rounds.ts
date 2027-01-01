import { cache } from "react";
import { db } from "@/lib/db";
import { groupCountFromConfig, snakeGroupAssignment } from "@/lib/stages/groups";
import { stageCyclesFromConfig } from "@/lib/stages/grouped-rr";
import { isRoundRobinSystem, isSystem, isTeamTournament } from "@/lib/tournament-types";
import { wamGroupSize } from "@/lib/wam/group-size-solver";
import { groupWamPlayers } from "@/lib/wam/group-order";
import { plannedRounds, type PlannedRounds } from "./planned-rounds";

/** `plannedRounds` of a tournament from its field as it is now; null once a round exists or for a pipeline. */
export const loadPlannedRounds = cache(async (tournamentId: string): Promise<PlannedRounds | null> => {
  const t = await db.tournament.findUnique({
    where: { id: tournamentId },
    select: {
      type: true,
      isMatch: true,
      status: true,
      rrMode: true,
      replays: true,
      wamGameForm: true,
      koBracketFormat: true,
      boardCount: true,
      stages: { select: { config: true } },
      _count: { select: { roundsList: { where: { status: { not: "PENDING" } } } } },
    },
  });
  if (!t || t.isMatch || t.status !== "SETUP" || t._count.roundsList > 0 || t.stages.length > 1) return null;
  if (isTeamTournament(t.type)) return plannedOf(t, t.stages[0]?.config, await db.team.count({ where: { tournamentId, active: true } }));
  if (!isSystem(t.type, "WAM")) return plannedOf(t, t.stages[0]?.config, await db.player.count({ where: { tournamentId, active: true } }));
  const groups = groupWamPlayers(await db.player.findMany({ where: { tournamentId, active: true, group: { not: null } }, select: { group: true } }));
  return plannedRounds(t, groups.length > 0 ? groups.map((g) => g.members.length) : [wamGroupSize(t.boardCount)]);
});

function plannedOf(t: Parameters<typeof plannedRounds>[0], stageConfig: unknown, entrants: number): PlannedRounds | null {
  const count = isRoundRobinSystem(t.type) ? groupCountFromConfig(stageConfig) : 0;
  const config = { ...t, replays: stageCyclesFromConfig(stageConfig, t.replays) };
  if (count < 2 || entrants < count) return plannedRounds(config, [entrants]);
  const group = snakeGroupAssignment(entrants, count);
  return plannedRounds(config, Array.from({ length: count }, (_, g) => group.filter((x) => x === g).length));
}
