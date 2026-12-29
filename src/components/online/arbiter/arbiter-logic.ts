// Pure decisions of the arbiter's Online tab (docs/plans/online-play.md, UI):
// the overview's rounds and games, merging the stream's views by `version`,
// the round on show, the counts of the summary line, the controls a game's
// status allows, and the clock inputs (minutes:seconds).

import { replay } from "@/lib/online/rules";
import type { OnlineGameView, OnlineStatus } from "@/lib/online/types";
import { isNewer } from "../online-logic";

/** A game as the arbiter's overview lists it. */
export type ArbiterGame = OnlineGameView & {
  /** The result was written to the pairing (or the write was refused and the game marked done). */
  settled: boolean;
};

export interface OnlineRoundInfo {
  roundNumber: number;
  /** The round's status (PENDING, PAIRED, IN_PROGRESS, COMPLETED …). */
  status: string;
  /** How many boards "Start round" would start now. */
  startable: number;
}

export interface ArbiterOverview {
  rounds: OnlineRoundInfo[];
  games: ArbiterGame[];
}

// ── Merging ────────────────────────────────────────────────────────────────

/**
 * The games after a view arrived from the stream or a control's answer. An
 * older or equal version is a late echo and changes nothing. A stream view
 * carries no `settled`: it keeps the one held (a new game: not settled).
 */
export function mergeGame(games: readonly ArbiterGame[], incoming: OnlineGameView & { settled?: boolean }): ArbiterGame[] {
  const index = games.findIndex((g) => g.id === incoming.id);
  if (index === -1) return [...games, { ...incoming, settled: incoming.settled ?? false }];
  const current = games[index];
  if (!isNewer(current, incoming)) return games as ArbiterGame[];
  const next = [...games];
  next[index] = { ...incoming, settled: incoming.settled ?? current.settled };
  return next;
}

/**
 * The games after the overview was read again: its list wins (a restarted or
 * deleted game drops out), except a game the stream already delivered in a
 * newer version than the read saw — the held view stays then.
 */
export function mergeOverview(held: readonly ArbiterGame[], fetched: readonly ArbiterGame[]): ArbiterGame[] {
  const byId = new Map(held.map((g) => [g.id, g]));
  return fetched.map((g) => {
    const current = byId.get(g.id);
    return current && current.version > g.version ? current : g;
  });
}

/**
 * Should the overview be read again after `incoming`? Yes when versions were
 * skipped (events missed), when the game is new to the list, or when it just
 * ended (its `settled` flag only comes with the overview).
 */
export function needsRefetch(games: readonly ArbiterGame[], incoming: OnlineGameView): boolean {
  const current = games.find((g) => g.id === incoming.id);
  if (!current) return true;
  if (incoming.version <= current.version) return false;
  if (incoming.version > current.version + 1) return true;
  return !isOverStatus(current.status) && isOverStatus(incoming.status);
}

// ── Rounds ─────────────────────────────────────────────────────────────────

export const isOverStatus = (status: OnlineStatus): boolean => status === "FINISHED" || status === "ABORTED";

/** The games of `roundNumber`, by board. */
export function gamesOfRound(games: readonly ArbiterGame[], roundNumber: number): ArbiterGame[] {
  return games.filter((g) => g.roundNumber === roundNumber).sort((a, b) => a.boardNumber - b.boardNumber);
}

/** The round shown first: the latest with games, else the latest startable one, else the latest round. */
export function defaultRound(rounds: readonly OnlineRoundInfo[], games: readonly ArbiterGame[]): number | null {
  if (games.length > 0) return Math.max(...games.map((g) => g.roundNumber));
  const startable = rounds.filter((r) => r.startable > 0);
  if (startable.length > 0) return Math.max(...startable.map((r) => r.roundNumber));
  if (rounds.length > 0) return Math.max(...rounds.map((r) => r.roundNumber));
  return null;
}

/** Every round number the selector offers: the rounds and any round that has games, ascending. */
export function roundNumbers(rounds: readonly OnlineRoundInfo[], games: readonly ArbiterGame[]): number[] {
  const set = new Set<number>([...rounds.map((r) => r.roundNumber), ...games.map((g) => g.roundNumber)]);
  return [...set].sort((a, b) => a - b);
}

export interface RoundCounts {
  running: number;
  paused: number;
  finished: number;
  aborted: number;
  /** Boards without a game (startable boards not counted as aborted). */
  notStarted: number;
}

/**
 * The summary line of a round. "Not started" is what the server would start
 * minus the aborted games (they are startable again too); a finished game the
 * settle could not write is startable as well but cannot be told apart from
 * the view, so it stays under "finished".
 */
export function roundCounts(games: readonly ArbiterGame[], round: OnlineRoundInfo | undefined): RoundCounts {
  const counts: RoundCounts = { running: 0, paused: 0, finished: 0, aborted: 0, notStarted: 0 };
  for (const g of games) {
    if (g.status === "ACTIVE") counts.running += 1;
    else if (g.status === "PAUSED") counts.paused += 1;
    else if (g.status === "FINISHED") counts.finished += 1;
    else counts.aborted += 1;
  }
  counts.notStarted = Math.max(0, (round?.startable ?? 0) - counts.aborted);
  return counts;
}

// ── Controls ───────────────────────────────────────────────────────────────

export interface GameControls {
  pause: boolean;
  resume: boolean;
  setClocks: boolean;
  adjudicate: boolean;
  abort: boolean;
  restart: boolean;
}

const NO_CONTROLS: GameControls = {
  pause: false,
  resume: false,
  setClocks: false,
  adjudicate: false,
  abort: false,
  restart: false,
};

/**
 * The controls `game`'s status allows; none for a read-only viewer. Restart
 * is offered for an aborted game and a finished, settled one (the server
 * refuses it when a result stands on the pairing — the view cannot tell).
 */
export function controlsFor(game: ArbiterGame, readOnly: boolean): GameControls {
  if (readOnly) return NO_CONTROLS;
  const live = game.status === "ACTIVE" || game.status === "PAUSED";
  return {
    pause: game.status === "ACTIVE",
    resume: game.status === "PAUSED",
    setClocks: live,
    adjudicate: live,
    abort: live,
    restart: game.status === "ABORTED" || (game.status === "FINISHED" && game.settled),
  };
}

/** A finished game whose result has not reached the pairing yet. */
export const awaitsSettle = (game: ArbiterGame): boolean => game.status === "FINISHED" && !game.settled;

// ── Card position ──────────────────────────────────────────────────────────

/** The live position of a card's small board and the squares of the last move. */
export function livePosition(game: Pick<OnlineGameView, "startFen" | "moves">): { fen: string; lastMove: string[] } {
  if (game.moves.length === 0) return { fen: game.startFen, lastMove: [] };
  const replayed = replay(game.startFen, game.moves);
  const last = replayed?.plies[replayed.plies.length - 1];
  return last ? { fen: last.fen, lastMove: [last.from, last.to] } : { fen: game.startFen, lastMove: [] };
}

// ── Clock inputs ───────────────────────────────────────────────────────────

/** The most a clock may be set to (the PATCH schema's bound): 24 hours. */
export const MAX_SET_CLOCK_MS = 24 * 60 * 60 * 1000;

/** `ms` as the input shows it: m:ss (minutes may exceed 59). */
export function msToInput(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** "m:ss" or "m" → milliseconds; null when not a valid time within 24 hours. */
export function parseClockInput(text: string): number | null {
  const match = /^\s*(\d{1,4})(?::([0-5]\d))?\s*$/.exec(text);
  if (!match) return null;
  const ms = (Number(match[1]) * 60 + Number(match[2] ?? 0)) * 1000;
  return ms > MAX_SET_CLOCK_MS ? null : ms;
}

/** The i18n key (`online.arbiter`) of a status badge. */
export const STATUS_KEYS: Record<OnlineStatus, string> = {
  ACTIVE: "status.ACTIVE",
  PAUSED: "status.PAUSED",
  FINISHED: "status.FINISHED",
  ABORTED: "status.ABORTED",
};
