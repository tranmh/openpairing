/**
 * The groups of a WAM stage as per-group table scopes (final review, finding
 * 2): the reports (`src/lib/reports/stage-scopes.ts`), the prize list and the
 * kiosk (`src/lib/kiosk/stage-pipeline.ts`) print a WAM stage one table per
 * group, as they print a grouped round-robin stage (open issues A12).
 *
 * A WAM's groups are its `Player.group` labels (no `StageGroup` rows), grouped
 * and ordered by `groupWamPlayers` — the derivation of the WAM group tables
 * (`calculateWamStandings`). Two or more labels are groups; one label is one
 * table (as the WAM stage engine reads it: `wam-stage.ts`), none no group at
 * all: then `null`, and the stage prints its one table as before. A player
 * without a group is in no group's table, as in the WAM group tables.
 *
 * A group's `id` is its label (labels are unique per tournament); its scope
 * is its players on the stage's rounds. The tables themselves come from the
 * WAM calculator (`src/lib/reports/group-standings.ts`); the scope serves the
 * reports that read rounds (crosstable, progress). `stageId` null: before
 * round 1, when no stage exists yet.
 */
import { db } from "@/lib/db";
import type { StandingsScope } from "@/lib/tiebreak/types";
import { groupWamPlayers } from "./group-order";

export interface WamGroupScope {
  id: string;
  index: number;
  label: string;
  scope: StandingsScope;
}

export async function loadWamGroupScopes(tournamentId: string, stageId: string | null): Promise<WamGroupScope[] | null> {
  const players = await db.player.findMany({
    where: { tournamentId },
    orderBy: { startingRank: "asc" },
    select: { id: true, group: true },
  });
  const groups = groupWamPlayers(players);
  if (groups.length < 2) return null;
  return groups.map(({ label, members }, index) => ({
    id: label,
    index,
    label,
    scope: { ...(stageId ? { stageId } : {}), entrantIds: members.map((p) => p.id) },
  }));
}
