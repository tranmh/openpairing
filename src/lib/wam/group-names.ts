/**
 * The groups of a WAM tournament (follow-up F-A5 of Altbach FINDING-24): the
 * names its players carry, for the add-player form and the move dialog to
 * offer when a late entrant or a moved player joins. A WAM pairs inside
 * groups, so a participant without one makes round 1 answer
 * GROUPS_INCOMPLETE. Read-only.
 */
import { db as defaultDb } from "@/lib/db";
import { compareWamGroupNames } from "@/lib/wam/group-order";

type Client = Pick<typeof defaultDb, "player">;

/** The distinct, non-empty group names of the tournament's players, sorted. */
export async function loadWamGroupNames(tournamentId: string, client: Client = defaultDb): Promise<string[]> {
  const rows = await client.player.findMany({
    where: { tournamentId, group: { not: null } },
    distinct: ["group"],
    select: { group: true },
  });
  return wamGroupNames(rows);
}

export function wamGroupNames(rows: readonly { group: string | null }[]): string[] {
  const names = new Set<string>();
  for (const row of rows) {
    const name = row.group?.trim();
    if (name) names.add(name);
  }
  return [...names].sort(compareWamGroupNames);
}
