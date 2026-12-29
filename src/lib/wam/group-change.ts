/**
 * Changing a WAM player's group once the schedule paired them (altbach-day
 * FINDING-28).
 *
 * The WAM standings are kept per group and built from each player's CURRENT
 * group (`wam-calculator.ts`); a pairing does not record the group it was
 * played in. A player moved to another group after the schedule paired them
 * would turn every game of theirs into a cross-group game: their old group
 * loses the points scored against them, they start at 0 in the new group, and
 * neither table says why. So the move is refused as the explained
 * WAM_GROUP_SCHEDULE_BOUND (class ii, like RESORT_SCHEDULE_BOUND for the
 * starting ranks): the ways out are the pairings page (delete the schedule,
 * regroup, generate it again) and a copy of the tournament.
 *
 * A player the schedule has not paired (a late entrant) may still be given a
 * group; a tournament that is no longer a WAM (converted to Swiss) has no
 * group tables.
 */
import type { Prisma } from "@/generated/prisma/client";
import type { BlockInstance } from "@/lib/blocks/response";
import { roundList } from "@/lib/blocks/params";
import { isSystem } from "@/lib/tournament-types";

type Client = Pick<Prisma.TransactionClient, "tournament" | "pairing">;

/** The explained refusal of a group change (one player) or of clearing every group (`name` null). */
export function wamGroupScheduleBoundBlock(params: {
  name: string | null;
  group: string | null;
  rounds: readonly number[];
}): BlockInstance {
  return {
    code: "WAM_GROUP_SCHEDULE_BOUND",
    error: {
      ns: "tournamentApi",
      key: params.name === null ? "wamGroupsClearScheduleBound" : "wamGroupChangeScheduleBound",
    },
    params: {
      ...(params.name !== null ? { name: params.name, group: params.group ?? "" } : {}),
      rounds: roundList(params.rounds),
    },
  };
}

/** True when the tournament is a WAM (its groups are standings tables). */
async function isWam(client: Client, tournamentId: string): Promise<boolean> {
  const tournament = await client.tournament.findUnique({ where: { id: tournamentId }, select: { type: true } });
  return tournament !== null && isSystem(tournament.type, "WAM");
}

/**
 * The block for moving `player` from their current group to `group`, or null
 * when the move is harmless: not a WAM, the same group, or no round pairs the
 * player yet.
 */
export async function findWamGroupChangeBlock(
  client: Client,
  tournamentId: string,
  player: { id: string; name: string; group: string | null },
  group: string | null,
): Promise<BlockInstance | null> {
  if ((group || null) === (player.group || null)) return null;
  if (!(await isWam(client, tournamentId))) return null;
  const rows = await client.pairing.findMany({
    where: {
      round: { tournamentId },
      OR: [{ whitePlayerId: player.id }, { blackPlayerId: player.id }],
    },
    select: { round: { select: { roundNumber: true } } },
  });
  if (rows.length === 0) return null;
  return wamGroupScheduleBoundBlock({
    name: player.name,
    group: player.group,
    rounds: rows.map((row) => row.round.roundNumber),
  });
}

/** The block for clearing every group of a WAM whose schedule exists, or null. */
export async function findWamGroupsClearBlock(client: Client, tournamentId: string): Promise<BlockInstance | null> {
  if (!(await isWam(client, tournamentId))) return null;
  const rows = await client.pairing.findMany({
    where: { round: { tournamentId } },
    select: { round: { select: { roundNumber: true } } },
    distinct: ["roundId"],
  });
  if (rows.length === 0) return null;
  return wamGroupScheduleBoundBlock({ name: null, group: null, rounds: rows.map((row) => row.round.roundNumber) });
}
