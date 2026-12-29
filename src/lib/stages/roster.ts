import type { StageExecutor } from "./types";

/**
 * Default seed order of a stage's roster when it does NOT come from a cut, i.e.
 * for the first stage of a pipeline (`StageSlot.entryRank IS NULL`).
 *
 * Extracted from `ensureImplicitStage` (src/lib/stages/ensure-stage.ts) so the
 * stage CRUD routes (grouped-stage preview) and the rounds route (authoritative
 * rebuild when the first round is generated) seed a roster in EXACTLY the order
 * the Phase-1 backfill migration used — assigned `startingRank` first and
 * ascending, then the rating (players) / name (teams) fallback, then id as the
 * deterministic final tiebreak. Duplicating that comparator would let the two
 * drift apart silently.
 */

interface PlayerSeedRow {
  id: string;
  startingRank: number;
  ratingNational: number;
  ratingInternational: number;
}

interface TeamSeedRow {
  id: string;
  startingRank: number;
  name: string;
}

/** Assigned starting ranks (> 0) sort before unassigned ones. */
function assignedFirst(a: { startingRank: number }, b: { startingRank: number }): number {
  return (a.startingRank > 0 ? 0 : 1) - (b.startingRank > 0 ? 0 : 1);
}

function byId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function comparePlayersForSeeding(a: PlayerSeedRow, b: PlayerSeedRow): number {
  return (
    assignedFirst(a, b) ||
    a.startingRank - b.startingRank ||
    b.ratingNational - a.ratingNational ||
    b.ratingInternational - a.ratingInternational ||
    byId(a, b)
  );
}

export function compareTeamsForSeeding(a: TeamSeedRow, b: TeamSeedRow): number {
  return (
    assignedFirst(a, b) ||
    a.startingRank - b.startingRank ||
    a.name.localeCompare(b.name) ||
    byId(a, b)
  );
}

export interface OrderedFieldOptions {
  /**
   * Skip withdrawn players (`Player.active === false`). Off by default so
   * `ensureImplicitStage` keeps materializing the WHOLE field exactly as the
   * backfill migration did; the rounds route turns it on, because a withdrawn
   * player must not occupy a slot in a round-robin group.
   *
   * Teams have no active flag, so this is a no-op for team stages.
   */
  activeOnly?: boolean;
}

/**
 * Entrant ids (playerIds, or teamIds for the three team systems) of the
 * tournament's field, in default seed order.
 */
export async function orderedFieldEntrantIds(
  tx: StageExecutor,
  tournamentId: string,
  teamSystem: boolean,
  opts: OrderedFieldOptions = {},
): Promise<string[]> {
  if (teamSystem) {
    const teams = await tx.team.findMany({
      where: { tournamentId },
      select: { id: true, startingRank: true, name: true },
    });
    return [...teams].sort(compareTeamsForSeeding).map((t) => t.id);
  }

  const players = await tx.player.findMany({
    where: { tournamentId, ...(opts.activeOnly ? { active: true } : {}) },
    select: {
      id: true,
      startingRank: true,
      ratingNational: true,
      ratingInternational: true,
    },
  });
  return [...players].sort(comparePlayersForSeeding).map((p) => p.id);
}
