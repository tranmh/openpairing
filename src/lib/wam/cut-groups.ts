/**
 * The groups a WAM's knockout cut is taken from, and how many players each
 * can send on — ONE definition for the conversion that writes the cut
 * (`planTypeConversion`), the convert dialog's limits and default, and the
 * WAM stage engine whose ranking the close cuts (review finding 1 of the WAM
 * knockout on stages): a cut the conversion accepts is a cut the close can
 * make.
 *
 * - A group is a `Player.group` label (empty / null: no group), as the WAM
 *   group tables (`calculateWamStandings`) build them.
 * - Only active players advance: the close skips a withdrawn one and moves
 *   the next of the group up (`computeQualifiers`), so a group can send at
 *   most its active players (`eligible`).
 * - A label without an active player is no group of the cut: nobody of it
 *   can advance (a player withdrawn before playing, or a group whose players
 *   all withdrew). Its players stay in the stage ranking, outside the groups
 *   (`StageRankingEntry.outsideGroups`).
 *
 * The groups come in the WAM group order (`compareWamGroupNames`), the order
 * of the ranking's `groupIndex`.
 *
 * Different from `wamGroupSizes` (./group-sizes.ts), which counts the players
 * who played as well: that one asks whether the groups played the same
 * number of games (CONVERT_WAM_GROUPS_UNEVEN), this one who can still qualify.
 *
 * Pure (the loader takes the client): imported by the convert dialog too.
 */
import type { Prisma } from "@/generated/prisma/client";
import { compareWamGroupNames } from "./group-order";

export interface WamGroupMember {
  group: string | null;
  active: boolean;
}

export interface WamCutGroup {
  label: string;
  /** Active players: how many this group can send on at most. */
  eligible: number;
}

/** The groups of the cut, in the WAM group order. */
export function wamCutGroups(members: readonly WamGroupMember[]): WamCutGroup[] {
  const eligible = new Map<string, number>();
  for (const member of members) {
    if (!member.group) continue;
    eligible.set(member.group, (eligible.get(member.group) ?? 0) + (member.active ? 1 : 0));
  }
  return [...eligible.entries()]
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => compareWamGroupNames(a, b))
    .map(([label, count]) => ({ label, eligible: count }));
}

/**
 * The cut a WAM allows, from its groups' `eligible` counts (in group order):
 * two or more groups — a multiple of the group count, at most the smallest
 * group's eligible players per group; one group — one table, 2 to its
 * eligible players; no group — nothing can be cut (`max` 0).
 */
export function wamKnockoutCutLimits(eligible: readonly number[]): { groups: number | null; max: number } {
  if (eligible.length >= 2) return { groups: eligible.length, max: eligible.length * Math.min(...eligible) };
  return { groups: null, max: eligible[0] ?? 0 };
}

export type WamKnockoutCutCheck =
  | { ok: true; perGroup: number | null }
  | { ok: false; params: { max: number; groups?: number } };

/** Whether `cutSize` players can be cut from these groups, and how many per group. */
export function checkWamKnockoutCut(eligible: readonly number[], cutSize: number): WamKnockoutCutCheck {
  const { groups, max } = wamKnockoutCutLimits(eligible);
  if (groups !== null) {
    const perGroup = cutSize / groups;
    if (!Number.isInteger(perGroup) || cutSize < 2 || perGroup < 1 || cutSize > max) {
      return { ok: false, params: { max, groups } };
    }
    return { ok: true, perGroup };
  }
  if (!Number.isInteger(cutSize) || cutSize < 2 || cutSize > max) return { ok: false, params: { max } };
  return { ok: true, perGroup: null };
}

type Client = Pick<Prisma.TransactionClient, "player">;

/** The `eligible` counts of a tournament's cut groups, in group order. */
export async function loadWamCutGroups(client: Client, tournamentId: string): Promise<number[]> {
  const members = await client.player.findMany({
    where: { tournamentId, group: { not: null } },
    select: { group: true, active: true },
  });
  return wamCutGroups(members).map((group) => group.eligible);
}
