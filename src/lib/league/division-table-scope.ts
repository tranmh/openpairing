/**
 * Where a league division's table lives (docs/plans/team-leagues.md, Phase 6
 * review M2) — the ONE decision every public league surface makes before it
 * shows a place, a leader or a table of a division: the division page, the
 * team page ("Rank 5 of 16"), the league plan's leader, and their JSON
 * (`division.json`, `teams/[teamId]`, `league.json`).
 *
 * - `"division"`: one table of the whole division (a single-stage team Swiss
 *   or an ungrouped team round robin) — `loadDivisionTable` is that table.
 * - `"stages"`: a multi-stage pipeline: the table on show is a stage's
 *   (the standings page knows stages); no whole-division place or leader.
 * - `"groups"`: a single-stage round robin played in groups (StageGroup rows
 *   with teams): one table per group on the standings page; a place "of 16"
 *   over both groups or one leader across them would be wrong.
 * - `"bracket"`: a cup (team knockout): no table, the bracket.
 *
 * The rule is the one `loadDivisionView` applied before (stages: more than
 * one Stage row, `loadPublicStagePipeline`; groups: a round-robin system with
 * one stage whose groups hold a team slot, `resolveSingleStageGroups`); it
 * is read here for any number of divisions in one query.
 */
import { db } from "@/lib/db";
import { isKnockoutSystem, isRoundRobinSystem, type SystemInput } from "@/lib/tournament-types";

export type DivisionTableWhere = "division" | "stages" | "groups" | "bracket";

/** What the rule reads of a division's stages. */
export interface DivisionStageFacts {
  /** Stage rows of the division (0 or 1: a classic single-stage tournament). */
  stages: number;
  /** Groups of its (only) stage that hold at least one team. */
  groupsWithTeams: number;
}

/** Where the division's table lives (pure; see the module comment). */
export function divisionTableWhere(type: SystemInput, facts: DivisionStageFacts): DivisionTableWhere {
  if (isKnockoutSystem(type)) return "bracket";
  if (facts.stages > 1) return "stages";
  if (isRoundRobinSystem(type) && facts.stages === 1 && facts.groupsWithTeams > 0) return "groups";
  return "division";
}

/**
 * Where the tables of `divisions` live, in one query (none when every
 * division is a cup).
 */
export async function loadDivisionTableWhere(
  divisions: readonly { id: string; type: SystemInput }[],
  client: Pick<typeof db, "stage"> = db,
): Promise<Map<string, DivisionTableWhere>> {
  const out = new Map<string, DivisionTableWhere>();
  const read = divisions.filter((d) => !isKnockoutSystem(d.type));
  for (const d of divisions) if (isKnockoutSystem(d.type)) out.set(d.id, "bracket");
  if (read.length === 0) return out;
  const stages = await client.stage.findMany({
    where: { tournamentId: { in: read.map((d) => d.id) } },
    select: {
      tournamentId: true,
      groups: { select: { slots: { where: { teamId: { not: null } }, select: { id: true }, take: 1 } } },
    },
  });
  for (const d of read) {
    const own = stages.filter((s) => s.tournamentId === d.id);
    const groupsWithTeams = own.length === 1 ? own[0].groups.filter((g) => g.slots.length > 0).length : 0;
    out.set(d.id, divisionTableWhere(d.type, { stages: own.length, groupsWithTeams }));
  }
  return out;
}
