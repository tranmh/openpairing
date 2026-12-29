import {
  generateRoundRobinSchedule,
  type RoundRobinRound,
} from "@/lib/pairing/round-robin";

export interface WamGroupMemberForPairing {
  playerId: string;
  positionInGroup: number; // 1-based
}

export interface WamGroupForPairing {
  id: string;
  name: string;
  members: WamGroupMemberForPairing[];
}

export interface WamPairing {
  whitePlayerId: string;
  blackPlayerId: string | null; // null = bye
  boardNumber: number;
  groupId: string;
}

export interface WamRound {
  roundNumber: number;
  pairings: WamPairing[];
}

export interface WamPairingResult {
  rounds: WamRound[];
  maxRounds: number;
}

/**
 * Get the number of rounds for a group of given size.
 * Even: size - 1. Odd: size (with byes).
 */
export function getRoundCount(groupSize: number): number {
  return groupSize % 2 === 0 ? groupSize - 1 : groupSize;
}

/**
 * Generate all round-robin pairings for all WAM groups.
 * Returns merged rounds — round N contains pairings from all groups
 * that have at least N rounds.
 */
export function generateWamPairings(
  groups: WamGroupForPairing[]
): WamPairingResult {
  if (groups.length === 0) {
    return { rounds: [], maxRounds: 0 };
  }

  const maxRounds = Math.max(
    ...groups.map((g) => getRoundCount(g.members.length))
  );

  // Generate per-group schedules
  const groupSchedules = groups.map((group) => {
    const memberCount = group.members.length;

    // Special case: 2 players can't use the RR engine (requires >= 3)
    if (memberCount === 2) {
      const schedule: RoundRobinRound[] = [
        { roundNumber: 1, pairings: [{ home: 1, away: 2 }] },
      ];
      const positionMap = new Map<number, string>();
      for (const member of group.members) {
        positionMap.set(member.positionInGroup, member.playerId);
      }
      return { group, schedule, positionMap };
    }

    const schedule = generateRoundRobinSchedule(memberCount, 1);

    // Build position → playerId map
    const positionMap = new Map<number, string>();
    for (const member of group.members) {
      positionMap.set(member.positionInGroup, member.playerId);
    }

    return { group, schedule, positionMap };
  });

  // Merge into shared rounds
  const rounds: WamRound[] = [];

  for (let roundNum = 1; roundNum <= maxRounds; roundNum++) {
    const pairings: WamPairing[] = [];
    let boardNumber = 1;

    for (const { group, schedule, positionMap } of groupSchedules) {
      const rrRound = schedule.find((r) => r.roundNumber === roundNum);
      if (!rrRound) continue;

      for (const rrPairing of rrRound.pairings) {
        const whitePlayerId = positionMap.get(rrPairing.home);
        const blackPlayerId =
          rrPairing.away === 0 ? null : positionMap.get(rrPairing.away) ?? null;

        if (rrPairing.home === 0) {
          // Bye: the "away" player gets the bye (listed as white)
          const byePlayerId = positionMap.get(rrPairing.away);
          if (byePlayerId) {
            pairings.push({
              whitePlayerId: byePlayerId,
              blackPlayerId: null,
              boardNumber,
              groupId: group.id,
            });
            boardNumber++;
          }
        } else {
          pairings.push({
            whitePlayerId: whitePlayerId!,
            blackPlayerId,
            boardNumber,
            groupId: group.id,
          });
          boardNumber++;
        }
      }
    }

    rounds.push({ roundNumber: roundNum, pairings });
  }

  return { rounds, maxRounds };
}
