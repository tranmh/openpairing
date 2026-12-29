/**
 * Lowering `rounds` past PENDING placeholders (review F6 of decision
 * 2026-12-13): a PENDING round does not count as an existing round for
 * ROUNDS_BELOW_EXISTING (round-facts.ts), but rows can hang on it — an
 * approved bye request or an exclusion (ExcludedRound), and on a restored
 * placeholder games, team matches or broadcast links. Lowering the count
 * below such a round would leave them above the round count: refused,
 * naming the highest such round and what it holds. Empty placeholders above
 * the new count are deleted in the settings transaction.
 *
 * The settings PUT reads them before its transaction and again after
 * locking every round of the tournament (`lockTournamentRounds`, first in
 * the global lock order of src/lib/rounds/lock.ts): a bye request written
 * meanwhile has committed (its ExcludedRound insert takes a key share on
 * the round) or waits until the placeholder is gone.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";

/** A PENDING round above the requested count and the rows that hang on it. */
export interface PendingRoundAbove {
  id: string;
  roundNumber: number;
  /** Bye requests and exclusions (ExcludedRound rows). */
  exclusions: number;
  /** Games, team matches and broadcast links (a restored placeholder). */
  otherRows: number;
}

type PendingRoundReader = {
  round: {
    findMany(args: {
      where: Prisma.RoundWhereInput;
      orderBy: { roundNumber: "asc" };
      select: {
        id: true;
        roundNumber: true;
        _count: {
          select: {
            excludedRounds: true;
            pairings: true;
            teamPairings: true;
            broadcastSources: true;
            broadcastGames: true;
          };
        };
      };
    }): Promise<
      {
        id: string;
        roundNumber: number;
        _count: {
          excludedRounds: number;
          pairings: number;
          teamPairings: number;
          broadcastSources: number;
          broadcastGames: number;
        };
      }[]
    >;
  };
};

/** The PENDING rounds numbered above `rounds`, ascending, with their row counts. */
export async function readPendingRoundsAbove(
  client: PendingRoundReader,
  tournamentId: string,
  rounds: number,
): Promise<PendingRoundAbove[]> {
  const rows = await client.round.findMany({
    where: { tournamentId, status: "PENDING", roundNumber: { gt: rounds } },
    orderBy: { roundNumber: "asc" },
    select: {
      id: true,
      roundNumber: true,
      _count: {
        select: { excludedRounds: true, pairings: true, teamPairings: true, broadcastSources: true, broadcastGames: true },
      },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    roundNumber: r.roundNumber,
    exclusions: r._count.excludedRounds,
    otherRows: r._count.pairings + r._count.teamPairings + r._count.broadcastSources + r._count.broadcastGames,
  }));
}

/**
 * Lowering to `rounds`: refused when a PENDING round above it holds rows
 * (ROUNDS_BELOW_PENDING_ROUND, the highest such round), else the ids of the
 * empty placeholders above it, to delete.
 */
export function checkPendingRoundsAbove(
  rounds: number,
  pending: readonly PendingRoundAbove[],
): { block: BlockInstance } | { deleteIds: string[] } {
  const held = pending.filter((p) => p.exclusions + p.otherRows > 0);
  const top = held.at(-1);
  if (top) {
    return {
      block: {
        code: "ROUNDS_BELOW_PENDING_ROUND",
        error: { ns: "tournamentApi", key: "cannotShrinkRoundsBelowPendingRound" },
        params: { rounds, round: top.roundNumber, exclusions: top.exclusions, otherRows: top.otherRows },
      },
    };
  }
  return { deleteIds: pending.map((p) => p.id) };
}
