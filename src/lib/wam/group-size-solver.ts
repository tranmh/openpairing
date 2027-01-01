/**
 * The group sizes of a WAM (docs/plans/follow-up-stages-and-wam-groups.md),
 * strongest group first. Every group has `groupSize` players; when the field
 * does not divide, only the lowest groups deviate, by one player each. Of the
 * possible splits the one with the fewest deviating groups is taken, on a tie
 * the one with the smaller groups (22 players in groups of 4: 4,4,4,4,3,3,
 * not 4,4,4,5,5). A field too small for that (20 players in groups of 12) is
 * split as evenly as possible.
 */
export const WAM_GROUP_SIZE = { min: 3, max: 12, default: 4 } as const;

export const WAM_MIN_PLAYERS = 3;

/** The group size set (`Tournament.boardCount`; its column default 1 = not set). */
export function wamGroupSize(boardCount: number | null | undefined): number {
  return boardCount != null && boardCount >= WAM_GROUP_SIZE.min && boardCount <= WAM_GROUP_SIZE.max ? boardCount : WAM_GROUP_SIZE.default;
}

export function solveGroupSizes(playerCount: number, groupSize: number): number[] {
  if (playerCount < WAM_MIN_PLAYERS) throw new Error("WAM requires at least 3 players");
  if (!Number.isInteger(groupSize) || groupSize < WAM_GROUP_SIZE.min || groupSize > WAM_GROUP_SIZE.max) {
    throw new Error(`Group size must be between ${WAM_GROUP_SIZE.min} and ${WAM_GROUP_SIZE.max}`);
  }
  // From many (small) groups to few: the first of equal quality has the smaller groups.
  let best: { groups: number; deviating: number } | null = null;
  for (let groups = Math.ceil(playerCount / (groupSize - 1)); groups >= 1; groups--) {
    const deviating = Math.abs(playerCount - groups * groupSize);
    if (deviating <= groups && (best === null || deviating < best.deviating)) best = { groups, deviating };
  }
  if (best) {
    const step = playerCount > best.groups * groupSize ? 1 : -1;
    return Array.from({ length: best.groups }, (_, i) => (i < best.groups - best.deviating ? groupSize : groupSize + step));
  }
  const even = (groups: number) => Array.from({ length: groups }, (_, i) => Math.floor(playerCount / groups) + (i < playerCount % groups ? 1 : 0));
  const off = (sizes: number[]) => Math.max(...sizes.map((s) => Math.abs(s - groupSize)));
  return [Math.ceil(playerCount / groupSize), Math.floor(playerCount / groupSize)]
    .filter((groups) => groups >= 1)
    .map(even)
    .reduce((a, b) => (off(b) < off(a) ? b : a));
}
