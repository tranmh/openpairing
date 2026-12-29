/**
 * "These slips changed" — in process (finding 91,
 * docs/plans/offline-single-binary.md, Phase 5). A re-issue or a revoke
 * deletes slip rows; every identity derived from a slip (the slip session,
 * the walk-in cookie bound to it) is re-checked against its row on every
 * request already, so a write is refused at once. What a request does not
 * see is a stream that is already open: online play's SSE (`online/`).
 * Those listen here and re-check their seat when the tournament's slips
 * change, and close when it is gone.
 *
 * In process only, like the online-play hub (`online/hub.ts`): the app runs
 * as one replica (hosted) or one process (the binary). One registry per
 * process on `globalThis`, so every route bundle sees the same listeners.
 */

type Listener = (playerIds: readonly string[] | null) => void;

const KEY = Symbol.for("openpairing.access-slips.revocations");

function registry(): Map<string, Set<Listener>> {
  const g = globalThis as unknown as Record<symbol, Map<string, Set<Listener>> | undefined>;
  let map = g[KEY];
  if (!map) {
    map = new Map();
    g[KEY] = map;
  }
  return map;
}

/** Calls `listener` whenever slips of `tournamentId` are re-issued or revoked; returns the unsubscribe. */
export function onSlipsChanged(tournamentId: string, listener: Listener): () => void {
  const map = registry();
  let set = map.get(tournamentId);
  if (!set) {
    set = new Set();
    map.set(tournamentId, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0 && map.get(tournamentId) === set) map.delete(tournamentId);
  };
}

/** After a commit that deleted slips of `playerIds` (null: possibly all of the tournament). Never throws. */
export function notifySlipsChanged(tournamentId: string, playerIds: readonly string[] | null): void {
  for (const listener of [...(registry().get(tournamentId) ?? [])]) {
    try {
      listener(playerIds);
    } catch {
      // a listener's failure is its own
    }
  }
}

/** Number of listeners (tests). */
export function slipListenerCount(tournamentId: string): number {
  return registry().get(tournamentId)?.size ?? 0;
}
