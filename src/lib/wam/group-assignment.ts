import { solveGroupSizes } from "./group-size-solver";
import { shuffled } from "@/lib/shuffle";

export interface WamPlayer {
  id: string;
  name: string;
  rating: number;
  club: string;
  jokerPoints: number;
}

export interface GroupAssignment {
  groupName: string;
  targetSize: number;
  playerIds: string[];
}

export interface ClubConflict {
  groupName: string;
  club: string;
  playerNames: string[];
}

export function calculateEffectiveRating(
  rating: number,
  jokerPoints: number
): number {
  return rating + jokerPoints;
}

/**
 * The name of the `index`-th (0-based) of `groupCount` drawn groups: "A" to
 * "Z" for up to 26 groups; beyond that every group is numbered "1" to
 * `groupCount` (RISK-012: the 27th letter-group was "[", then "\\", … "a",
 * persisted to `Player.group`, and `compareWamGroupNames` sorted those before
 * or between the letters, so the tables, the cut and the cross-group seeding
 * listed the groups out of draw order). Numbers keep the draw order under the
 * WAM group order (numbers as numbers).
 */
export function wamGroupLabel(index: number, groupCount: number): string {
  return groupCount <= 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

/**
 * Assign players to WAM groups using the specified method.
 * Players are sorted by effective rating (descending) before assignment.
 */
export function assignPlayersToGroups(
  players: WamPlayer[],
  defaultGroupSize: number,
  method: "SEQUENTIAL" | "SERPENTINE" | "RANDOM"
): GroupAssignment[] {
  if (players.length < 3) {
    throw new Error("WAM requires at least 3 players");
  }

  const groupSizes = solveGroupSizes(players.length, defaultGroupSize);

  // Sort players by effective rating descending
  const sorted = [...players].sort(
    (a, b) =>
      calculateEffectiveRating(b.rating, b.jokerPoints) -
      calculateEffectiveRating(a.rating, a.jokerPoints)
  );

  const playersToAssign =
    method === "RANDOM" ? shuffled(sorted) : sorted;

  const groups: GroupAssignment[] = groupSizes.map((size, i) => ({
    groupName: wamGroupLabel(i, groupSizes.length),
    targetSize: size,
    playerIds: [],
  }));

  if (method === "SERPENTINE") {
    assignSerpentine(playersToAssign, groups);
  } else {
    assignSequential(playersToAssign, groups);
  }

  return groups;
}

function assignSequential(
  players: WamPlayer[],
  groups: GroupAssignment[]
): void {
  let playerIdx = 0;
  for (const group of groups) {
    for (let i = 0; i < group.targetSize && playerIdx < players.length; i++) {
      group.playerIds.push(players[playerIdx].id);
      playerIdx++;
    }
  }
}

function assignSerpentine(
  players: WamPlayer[],
  groups: GroupAssignment[]
): void {
  const numGroups = groups.length;
  let playerIdx = 0;

  // Build rows: each row traverses groups left→right or right→left.
  // Skip groups that have reached their target size.
  let forward = true;

  while (playerIdx < players.length) {
    const indices = forward
      ? Array.from({ length: numGroups }, (_, i) => i)
      : Array.from({ length: numGroups }, (_, i) => numGroups - 1 - i);

    for (const gi of indices) {
      if (playerIdx >= players.length) break;
      if (groups[gi].playerIds.length >= groups[gi].targetSize) continue;
      groups[gi].playerIds.push(players[playerIdx].id);
      playerIdx++;
    }

    forward = !forward;
  }
}

/**
 * Detect club conflicts: multiple players from the same club in the same group.
 */
export function detectClubConflicts(
  groups: GroupAssignment[],
  players: WamPlayer[]
): ClubConflict[] {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const conflicts: ClubConflict[] = [];

  for (const group of groups) {
    const clubMembers = new Map<string, string[]>();

    for (const playerId of group.playerIds) {
      const player = playerMap.get(playerId);
      if (!player || !player.club) continue;

      const existing = clubMembers.get(player.club);
      if (existing) {
        existing.push(player.name);
      } else {
        clubMembers.set(player.club, [player.name]);
      }
    }

    for (const [club, names] of clubMembers) {
      if (names.length >= 2) {
        conflicts.push({
          groupName: group.groupName,
          club,
          playerNames: names,
        });
      }
    }
  }

  return conflicts;
}

