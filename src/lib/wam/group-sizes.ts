/**
 * The WAM group sizes the conversion out of a WAM plans with
 * (CONVERT_WAM_GROUPS_UNEVEN: "players of smaller groups have played fewer
 * games").
 *
 * A group's size is the number of its players who are active or played in a
 * completed round: a player withdrawn after the group phase played their
 * games, so their group was as large as the others (altbach-day FINDING-31 —
 * counting the active players only made the block claim fewer games after a
 * late withdrawal). A player withdrawn before playing anything does not count.
 */
import type { Prisma } from "@/generated/prisma/client";

/** Players per group letter, of the players who are active or in `playedIds`. */
export function wamGroupSizes(
  players: readonly { id: string; active: boolean; group: string | null }[],
  playedIds: ReadonlySet<string>,
): number[] {
  const sizes = new Map<string, number>();
  for (const p of players) {
    if (!p.group || (!p.active && !playedIds.has(p.id))) continue;
    sizes.set(p.group, (sizes.get(p.group) ?? 0) + 1);
  }
  return [...sizes.values()];
}

type Client = Pick<Prisma.TransactionClient, "player" | "pairing">;

/** {@link wamGroupSizes} of a tournament, read from the database. */
export async function loadWamGroupSizes(client: Client, tournamentId: string): Promise<number[]> {
  const [players, pairings] = await Promise.all([
    client.player.findMany({
      where: { tournamentId, group: { not: null } },
      select: { id: true, active: true, group: true },
    }),
    client.pairing.findMany({
      where: { round: { tournamentId, status: "COMPLETED" } },
      select: { whitePlayerId: true, blackPlayerId: true },
    }),
  ]);
  const played = new Set<string>();
  for (const p of pairings) {
    played.add(p.whitePlayerId);
    if (p.blackPlayerId) played.add(p.blackPlayerId);
  }
  return wamGroupSizes(players, played);
}
