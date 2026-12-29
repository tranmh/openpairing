import type { PlayerData, MemberAssignment } from "../drivers/tournament-driver";

export interface TeamSetup {
  name: string;
  shortName?: string;
  memberAssignments: MemberAssignment[];
}

/**
 * Generate team setups from a flat list of players.
 * Players are divided evenly across teams.
 */
export function generateTeams(
  teamCount: number,
  playersPerTeam: number,
  players: PlayerData[]
): TeamSetup[] {
  const teams: TeamSetup[] = [];

  for (let t = 0; t < teamCount; t++) {
    const start = t * playersPerTeam;
    const teamPlayers = players.slice(start, start + playersPerTeam);

    teams.push({
      name: `Team ${String.fromCharCode(65 + t)}`, // Team A, B, C...
      shortName: `T${String.fromCharCode(65 + t)}`,
      memberAssignments: teamPlayers.map((p, i) => ({
        playerId: p.id,
        boardNumber: i + 1,
      })),
    });
  }

  return teams;
}
