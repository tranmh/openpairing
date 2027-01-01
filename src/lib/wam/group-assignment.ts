import { solveGroupSizes, WAM_MIN_PLAYERS } from "./group-size-solver";
import { clubKey, separateClubs } from "./separate-clubs";
import { shuffled } from "@/lib/shuffle";

export interface WamPlayer {
  id: string;
  name: string;
  rating: number;
  club: string;
  /** `Player.wamRatingBoost`: counts for the draw only, never shown elsewhere. */
  boost: number;
}

export interface GroupAssignment {
  groupName: string;
  playerIds: string[];
}

/** A player the club rule moved out of the group their rating gave them. */
export interface GroupMove {
  playerId: string;
  /** Index of the group by rating alone. */
  from: number;
  to: number;
}

export interface ClubConflict {
  groupName: string;
  club: string;
  playerNames: string[];
}

/** The rating the draw sorts by. */
export function calculateEffectiveRating(player: Pick<WamPlayer, "rating" | "boost">): number {
  return player.rating + player.boost;
}

/** The name of the `index`-th (0-based) drawn group: "1" is the strongest. */
export function wamGroupLabel(index: number): string {
  return String(index + 1);
}

const byStrength = (a: WamPlayer, b: WamPlayer) => calculateEffectiveRating(b) - calculateEffectiveRating(a);

/**
 * Deal the players into groups, strongest first. SEQUENTIAL fills the groups
 * from the top and then keeps clubs apart (`separateClubs`); SERPENTINE and
 * RANDOM make groups of about the same strength, where "one group up or down"
 * has no meaning, and leave the clubs alone.
 */
export function assignPlayersToGroups(
  players: WamPlayer[],
  groupSize: number,
  method: "SEQUENTIAL" | "SERPENTINE" | "RANDOM"
): GroupAssignment[] {
  return drawGroups(players, groupSize, method).groups;
}

export function drawGroups(
  players: readonly WamPlayer[],
  groupSize: number,
  method: "SEQUENTIAL" | "SERPENTINE" | "RANDOM",
): { groups: GroupAssignment[]; moves: GroupMove[] } {
  if (players.length < WAM_MIN_PLAYERS) throw new Error("WAM requires at least 3 players");
  const sorted = [...players].sort(byStrength);
  const seats: Seats[] = solveGroupSizes(players.length, groupSize).map((size) => ({ size, playerIds: [] }));
  const named = (groups: readonly (readonly string[])[]) => groups.map((ids, i) => ({ groupName: wamGroupLabel(i), playerIds: [...ids] }));

  if (method === "SERPENTINE") {
    assignSerpentine(sorted, seats);
    return { groups: named(seats.map((s) => s.playerIds)), moves: [] };
  }
  assignSequential(method === "RANDOM" ? shuffled(sorted) : sorted, seats);
  const byRating = seats.map((s) => s.playerIds);
  if (method === "RANDOM") return { groups: named(byRating), moves: [] };

  const separated = separateClubs(byRating, players.map((p) => ({ id: p.id, rating: calculateEffectiveRating(p), club: p.club })));
  const from = new Map(byRating.flatMap((ids, g) => ids.map((id) => [id, g] as const)));
  const moves = separated.flatMap((ids, to) => ids.filter((id) => from.get(id) !== to).map((playerId) => ({ playerId, from: from.get(playerId)!, to })));
  return { groups: named(separated), moves };
}

/** The group index (0-based) the rating alone gives each player: what the preview marks moves against. */
export function groupIndexByRating(players: readonly WamPlayer[], groupSize: number): Map<string, number> {
  const seats: Seats[] = solveGroupSizes(players.length, groupSize).map((size) => ({ size, playerIds: [] }));
  assignSequential([...players].sort(byStrength), seats);
  return new Map(seats.flatMap((s, g) => s.playerIds.map((id) => [id, g] as const)));
}

interface Seats {
  size: number;
  playerIds: string[];
}

function assignSequential(
  players: WamPlayer[],
  groups: Seats[]
): void {
  let playerIdx = 0;
  for (const group of groups) {
    for (let i = 0; i < group.size && playerIdx < players.length; i++) {
      group.playerIds.push(players[playerIdx].id);
      playerIdx++;
    }
  }
}

function assignSerpentine(
  players: WamPlayer[],
  groups: Seats[]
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
      if (groups[gi].playerIds.length >= groups[gi].size) continue;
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
  players: Pick<WamPlayer, "id" | "name" | "club">[]
): ClubConflict[] {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const conflicts: ClubConflict[] = [];

  for (const group of groups) {
    const clubMembers = new Map<string, { club: string; names: string[] }>();

    for (const playerId of group.playerIds) {
      const player = playerMap.get(playerId);
      const key = clubKey(player?.club);
      if (!player || key === "") continue;

      const existing = clubMembers.get(key);
      if (existing) existing.names.push(player.name);
      else clubMembers.set(key, { club: player.club, names: [player.name] });
    }

    for (const { club, names } of clubMembers.values()) {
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

