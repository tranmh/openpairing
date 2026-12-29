/**
 * The round facts the settings locks decide on (`SettingsRoundFacts`): the
 * rounds that are not PENDING placeholders. A PENDING round (a bye request
 * before the round is paired, a restored placeholder) has no pairings, so it
 * locks nothing — as the player move and the type conversions count
 * (decision 2026-12-13, open-issues-after-refactoring.md A11).
 *
 * One reader for the settings PUT (pre-check and the re-check under the
 * Tournament row) and one `where` for the edit page, so form and server
 * decide on the same rounds.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { SettingsRoundFacts } from "./settings-locks";

/** The status filter of the rounds that count (the edit page's relation count uses it too). */
export const SETTINGS_LOCK_ROUND_STATUS = { not: "PENDING" as const };

/** The rounds that count for the settings locks. */
export function settingsLockRoundsWhere(tournamentId: string) {
  return { tournamentId, status: SETTINGS_LOCK_ROUND_STATUS } satisfies Prisma.RoundWhereInput;
}

type RoundAggregator = {
  round: {
    aggregate(args: {
      where: Prisma.RoundWhereInput;
      _count: { _all: true };
      _max: { roundNumber: true };
    }): Promise<{ _count: { _all: number }; _max: { roundNumber: number | null } }>;
  };
};

/** Count and latest round number of the rounds that count, in one statement. */
export async function readSettingsRoundFacts(
  client: RoundAggregator,
  tournamentId: string,
): Promise<SettingsRoundFacts> {
  const facts = await client.round.aggregate({
    where: settingsLockRoundsWhere(tournamentId),
    _count: { _all: true },
    _max: { roundNumber: true },
  });
  return { roundCount: facts._count._all, latestRoundNumber: facts._max.roundNumber ?? null };
}

/** The re-check under the Tournament row runs when either fact changed. */
export function sameSettingsRoundFacts(a: SettingsRoundFacts, b: SettingsRoundFacts): boolean {
  return a.roundCount === b.roundCount && a.latestRoundNumber === b.latestRoundNumber;
}

/** The online games that lock online play and its time control (ACTIVE / PAUSED). */
export const RUNNING_ONLINE_GAME_STATUSES = ["ACTIVE", "PAUSED"] as const;

type OnlineGameCounter = {
  onlineGame: { count(args: { where: Prisma.OnlineGameWhereInput }): Promise<number> };
};

/** How many games of the tournament run or are paused (`isOnlineSettingsLocked`). */
export function countRunningOnlineGames(client: OnlineGameCounter, tournamentId: string): Promise<number> {
  return client.onlineGame.count({
    where: { tournamentId, status: { in: [...RUNNING_ONLINE_GAME_STATUSES] } },
  });
}
