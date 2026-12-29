/**
 * Solve optimal group sizes for a WAM tournament.
 *
 * Given a player count and default group size (4 or 6), returns an array
 * of group sizes (each 3-6) that sum to playerCount. Prefers groups of
 * the default size, using the other allowed size (4 or 6) to handle remainders.
 * When no exact solution with 4s and 6s exists (odd totals), one group may
 * be sized 3 or 5. Results sorted descending.
 *
 * @param playerCount Total number of players (minimum 3)
 * @param defaultSize Default group size (4 or 6)
 * @returns Array of group sizes sorted descending
 */
export function solveGroupSizes(
  playerCount: number,
  defaultSize: number
): number[] {
  if (playerCount < 3) {
    throw new Error("WAM requires at least 3 players");
  }
  if (defaultSize !== 4 && defaultSize !== 6) {
    throw new Error("Default group size must be 4 or 6");
  }

  // Special case: playerCount fits in a single group (3-6)
  if (playerCount <= 6) {
    return [playerCount];
  }

  // Try to solve with only 4s and 6s first
  const exact = solveExact(playerCount, defaultSize);
  if (exact) {
    return exact.sort((a, b) => b - a);
  }

  // No exact solution — need one odd-sized group (3 or 5)
  // Strategy: solve (playerCount - 1) with 4s and 6s, then adjust one group
  // by adding 1 to get an odd-sized group, or solve (playerCount + 1) and shrink one
  return solveWithOddGroup(playerCount, defaultSize).sort((a, b) => b - a);
}

/**
 * Try to express playerCount as a sum of 4s and 6s, preferring defaultSize.
 * Returns null if impossible.
 */
function solveExact(
  playerCount: number,
  defaultSize: number
): number[] | null {
  const otherSize = defaultSize === 4 ? 6 : 4;

  // Try: start with max groups of defaultSize, replace with otherSize as needed
  // n * defaultSize + m * otherSize = playerCount
  // Start with max n, reduce and check if remainder divides by otherSize
  const maxDefault = Math.floor(playerCount / defaultSize);

  for (let n = maxDefault; n >= 0; n--) {
    const remainder = playerCount - n * defaultSize;
    if (remainder >= 0 && remainder % otherSize === 0) {
      const m = remainder / otherSize;
      const groups: number[] = [];
      for (let i = 0; i < m; i++) groups.push(otherSize);
      for (let i = 0; i < n; i++) groups.push(defaultSize);
      return groups;
    }
  }

  return null;
}

/**
 * Solve when no exact 4+6 solution exists (odd player count).
 * Strategy: fill groups of defaultSize, distribute remainder evenly.
 * Prefer balanced groups (maximize minimum group size).
 */
function solveWithOddGroup(
  playerCount: number,
  _defaultSize: number
): number[] {
  // Prefer fewer, larger groups. Start from minimum group count upward.
  const minGroups = Math.max(1, Math.ceil(playerCount / 6));
  const maxGroups = Math.floor(playerCount / 3);

  for (let g = minGroups; g <= maxGroups; g++) {
    const baseSize = Math.floor(playerCount / g);
    const extra = playerCount % g;

    // extra groups get baseSize + 1, the rest get baseSize
    const sizes: number[] = [];
    for (let i = 0; i < extra; i++) sizes.push(baseSize + 1);
    for (let i = 0; i < g - extra; i++) sizes.push(baseSize);

    // All groups must be between 3 and 6
    if (sizes.every((s) => s >= 3 && s <= 6)) {
      return sizes;
    }
  }

  // Fallback: single group
  return [playerCount];
}
