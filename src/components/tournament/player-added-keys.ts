/** Minimal player shape the "already added" lookup needs. */
export interface AddedKeyPlayer {
  id: string;
  fideId?: string | null;
  nationalId?: string | null;
}

/**
 * Identifiers of players already in the tournament, in the `fide:` / `nat:`
 * form `PlayerSearchModal` greys out as "Already added".
 *
 * `excludePlayerId` is the player currently being EDITED. Without it the
 * arbiter linking an existing player to the rating database would find their
 * own — correct — rating-list row greyed out and unselectable, which is
 * exactly the row they need.
 */
export function buildAddedKeys(
  players: readonly AddedKeyPlayer[],
  excludePlayerId?: string | null,
): Set<string> {
  const keys = new Set<string>();
  for (const p of players) {
    if (excludePlayerId != null && p.id === excludePlayerId) continue;
    if (p.fideId) keys.add(`fide:${p.fideId}`);
    if (p.nationalId) keys.add(`nat:${p.nationalId}`);
  }
  return keys;
}
