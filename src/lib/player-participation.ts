// src/lib/player-participation.ts

/**
 * Players a rating / norm report must list: everyone still active, plus every
 * withdrawn (deactivated) player who appears as white or black in any of the
 * reported games. A player who withdraws after round 3 of 7 played three rated
 * games — dropping them would lose those games for them AND for each opponent
 * they met. Never-paired inactive entries (withdrew before round 1, duplicate
 * registrations) stay out, mirroring the DWZ export's inclusion rule.
 *
 * Order-preserving. An absent `active` flag counts as active, so callers that
 * only ever hold the active roster need not carry the field.
 */
export function selectReportedPlayers<
  T extends { id: string; active?: boolean },
>(
  players: readonly T[],
  games: Iterable<{ whitePlayerId: string | null; blackPlayerId: string | null }>,
): T[] {
  const paired = new Set<string>();
  for (const game of games) {
    if (game.whitePlayerId) paired.add(game.whitePlayerId);
    if (game.blackPlayerId) paired.add(game.blackPlayerId);
  }
  return players.filter((p) => p.active !== false || paired.has(p.id));
}
