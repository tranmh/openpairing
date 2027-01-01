/**
 * "Something in the hall changed" to the arbiters' open pages: a player's
 * report, the clock, the plan. In one process like online play
 * (src/lib/online/hub.ts); the listener reads the database again.
 */
import { EventEmitter } from "node:events";

const KEY = Symbol.for("openpairing.hall.hub");

function hub(): EventEmitter {
  const store = globalThis as unknown as Record<symbol, EventEmitter | undefined>;
  return (store[KEY] ??= new EventEmitter().setMaxListeners(10_000));
}

export const publishHall = (tournamentId: string): void => void hub().emit(tournamentId);

export function subscribeHall(tournamentId: string, listener: () => void): () => void {
  hub().on(tournamentId, listener);
  return () => void hub().off(tournamentId, listener);
}
