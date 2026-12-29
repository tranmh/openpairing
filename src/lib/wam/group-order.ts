/**
 * The one order of WAM group names: the group tables (`calculateWamStandings`),
 * the WAM stage ranking (its `groupIndex`, which the cross-group seeding
 * reads), the stage standings, the WAM generator and the `.SWT` zip all list
 * the groups in it, so a group is shown, seeded and exported in one place.
 *
 * Numbers inside a name count as numbers ("Gruppe 2" before "Gruppe 10"). The
 * collation is the root locale's, never the server's, and names it treats as
 * equal ("a" / "A") fall back to their code units: a total order, the same on
 * every machine.
 */
const COLLATOR = new Intl.Collator("und", { numeric: true });

export function compareWamGroupNames(a: string, b: string): number {
  return COLLATOR.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * The WAM groups of a field: one per `Player.group` label (empty / null: no
 * group, the player is in no table), in the WAM group order, each with its
 * players in the order given. The one derivation of the WAM group tables
 * (`calculateWamStandings`) and of the per-group report / kiosk scopes
 * (`loadWamGroupScopes`).
 */
export function groupWamPlayers<T extends { group: string | null }>(
  players: readonly T[],
): { label: string; members: T[] }[] {
  const byLabel = new Map<string, T[]>();
  for (const player of players) {
    if (!player.group) continue;
    const members = byLabel.get(player.group) ?? [];
    members.push(player);
    byLabel.set(player.group, members);
  }
  return [...byLabel.keys()]
    .sort(compareWamGroupNames)
    .map((label) => ({ label, members: byLabel.get(label)! }));
}
