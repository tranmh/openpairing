// Online play (docs/plans/online-play.md): in-process fan-out of game events
// to the open SSE streams. Single replica, like the job runner and the
// broadcast poller; the database stays the truth (every game event carries
// the version, a client that sees a gap re-fetches).
//
// The emitters live on `globalThis`: Next may load this module more than once
// in development, and every copy must share one set of listeners.

import { EventEmitter } from "node:events";
import type { OnlineChatView, OnlineGameView, OnlinePresence, Seat } from "./types";

/** What a game stream (players) receives. */
export type GameEvent =
  | { type: "game"; game: OnlineGameView }
  | { type: "chat"; message: OnlineChatView }
  | { type: "presence"; presence: OnlinePresence };

/** What a tournament stream (arbiters) receives. */
export type TournamentEvent =
  | { type: "game"; game: OnlineGameView }
  | { type: "chat"; gameId: string; message: OnlineChatView };

interface HubState {
  games: EventEmitter;
  tournaments: EventEmitter;
  /** Open player streams per seat, per game. */
  presence: Map<string, { WHITE: number; BLACK: number }>;
}

const HUB_KEY = Symbol.for("openpairing.online.hub");

/** No practical cap: one listener per open stream. */
const MAX_LISTENERS = 10_000;

function hub(): HubState {
  const store = globalThis as unknown as Record<symbol, HubState | undefined>;
  let state = store[HUB_KEY];
  if (!state) {
    const games = new EventEmitter();
    const tournaments = new EventEmitter();
    games.setMaxListeners(MAX_LISTENERS);
    tournaments.setMaxListeners(MAX_LISTENERS);
    state = { games, tournaments, presence: new Map() };
    store[HUB_KEY] = state;
  }
  return state;
}

export function publishGame(view: OnlineGameView, tournamentId: string): void {
  const { games, tournaments } = hub();
  games.emit(view.id, { type: "game", game: view } satisfies GameEvent);
  tournaments.emit(tournamentId, { type: "game", game: view } satisfies TournamentEvent);
}

export function publishChat(gameId: string, message: OnlineChatView, tournamentId: string): void {
  const { games, tournaments } = hub();
  games.emit(gameId, { type: "chat", message } satisfies GameEvent);
  tournaments.emit(tournamentId, { type: "chat", gameId, message } satisfies TournamentEvent);
}

export function presenceOf(gameId: string): OnlinePresence {
  const counts = hub().presence.get(gameId);
  return { WHITE: (counts?.WHITE ?? 0) > 0, BLACK: (counts?.BLACK ?? 0) > 0 };
}

function publishPresence(gameId: string): void {
  hub().games.emit(gameId, { type: "presence", presence: presenceOf(gameId) } satisfies GameEvent);
}

function changePresence(gameId: string, seat: Seat, delta: 1 | -1): void {
  const { presence } = hub();
  const before = presenceOf(gameId);
  const counts = presence.get(gameId) ?? { WHITE: 0, BLACK: 0 };
  counts[seat] = Math.max(0, counts[seat] + delta);
  if (counts.WHITE === 0 && counts.BLACK === 0) presence.delete(gameId);
  else presence.set(gameId, counts);
  const after = presenceOf(gameId);
  if (before.WHITE !== after.WHITE || before.BLACK !== after.BLACK) publishPresence(gameId);
}

/**
 * Listen to one game. With `seat`, the stream counts as that player being
 * present until it unsubscribes. Returns the unsubscribe function (safe to
 * call more than once).
 */
export function subscribeGame(
  gameId: string,
  listener: (event: GameEvent) => void,
  options: { seat?: Seat | null } = {},
): () => void {
  const { games } = hub();
  games.on(gameId, listener);
  const seat = options.seat ?? null;
  if (seat) changePresence(gameId, seat, 1);
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    games.off(gameId, listener);
    if (seat) changePresence(gameId, seat, -1);
  };
}

/** Listen to every game of a tournament (the arbiter's stream). */
export function subscribeTournament(tournamentId: string, listener: (event: TournamentEvent) => void): () => void {
  const { tournaments } = hub();
  tournaments.on(tournamentId, listener);
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    tournaments.off(tournamentId, listener);
  };
}
