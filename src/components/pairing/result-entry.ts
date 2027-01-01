import type { ApiResult } from "@/lib/client/api-fetch";
import { parseEncounterResults } from "@/lib/encounter/games";

/**
 * One result cell of a round: a game of an individual round (PairingsView)
 * or a board of a team round (TeamPairingsView), addressed by its id.
 */
export interface ResultCell<R> {
  /** The cell's result, or undefined when the round has no such cell. */
  get(data: R, cellId: string): string | undefined;
  /** A copy of `data` with the cell set to `result`. */
  set(data: R, cellId: string, result: string): R;
}

export { encounterCellId } from "@/lib/encounter/match-view";

/** What a cell id addresses: a pairing, or a single game of an encounter. */
export function parseCellId(cellId: string): { pairingId: string; game?: number } {
  const at = cellId.lastIndexOf("#");
  return at < 0 ? { pairingId: cellId } : { pairingId: cellId.slice(0, at), game: Number(cellId.slice(at + 1)) };
}

/** The games of an encounter with one of them set (open games before it filled in). */
function withGame(stored: unknown, game: number, result: string): unknown[] {
  const games = Array.isArray(stored) ? [...(stored as unknown[])] : [];
  while (games.length < game) games.push("NOT_PLAYED");
  const before = games[game - 1];
  // A game of a section keeps its format and weight.
  games[game - 1] = typeof before === "object" && before !== null ? { ...before, r: result } : result;
  return games;
}

/**
 * The game cells of an individual round: `pairings[].result`, or a single game
 * of an encounter (`encounterCellId`, `pairings[].encounterResults`).
 */
export function pairingResultCell<
  R extends { pairings: { id: string; result: string; encounterResults?: unknown }[] },
>(): ResultCell<R> {
  return {
    get: (data, id) => {
      const { pairingId, game } = parseCellId(id);
      const pairing = data.pairings.find((p) => p.id === pairingId);
      if (!pairing || game === undefined) return pairing?.result;
      return parseEncounterResults(pairing.encounterResults)?.[game - 1] ?? "NOT_PLAYED";
    },
    set: (data, id, result) => {
      const { pairingId, game } = parseCellId(id);
      return {
        ...data,
        pairings: data.pairings.map((p) => {
          if (p.id !== pairingId) return p;
          return game === undefined ? { ...p, result } : { ...p, encounterResults: withGame(p.encounterResults, game, result) };
        }),
      };
    },
  };
}

/** The board cells of a team round (`teamPairings[].boardPairings[].result`). */
export function boardResultCell<
  R extends { teamPairings: { boardPairings: { id: string; result: string }[] }[] },
>(): ResultCell<R> {
  return {
    get: (data, id) => {
      for (const tp of data.teamPairings) {
        const bp = tp.boardPairings.find((b) => b.id === id);
        if (bp) return bp.result;
      }
      return undefined;
    },
    set: (data, id, result) => ({
      ...data,
      teamPairings: data.teamPairings.map((tp) => ({
        ...tp,
        boardPairings: tp.boardPairings.map((bp) => (bp.id === id ? { ...bp, result } : bp)),
      })),
    }),
  };
}

/** What one result entry reads and writes in its view. */
export interface ResultEntryPorts<R> {
  /** The view's round cache. */
  cache: Map<number, R>;
  /** The view's round state setter (`setRoundData`), always called with an updater. */
  setView: (update: (prev: R | null) => R | null) => void;
  /** Whether the round is the one on show (round-loader.ts `isCurrent`). */
  isCurrent: (roundNumber: number) => boolean;
  /**
   * A mutation answer for the round was cached: may it replace the view
   * (round-loader.ts `claim`)?
   */
  claim: (roundNumber: number) => boolean;
  /** Reload the round through the loader (round-loader.ts `refresh`). */
  refresh: (roundNumber: number) => Promise<R | undefined>;
  /**
   * A quiet GET of the round that touches neither the cache nor the view
   * (round-api.ts `getRound`); undefined when it fails.
   */
  read: (roundNumber: number) => Promise<R | undefined>;
  /** The round's server state was taken (status chip in the round list). */
  onServerState: (data: R) => void;
}

export interface ResultEntryInput<R, E> {
  roundNumber: number;
  cellId: string;
  result: string;
  /** The round as rendered when the result was picked. */
  view: R;
  /** The PATCH (`patchResult` / `patchBoardResults`). */
  request: () => Promise<ApiResult<R, E>>;
}

/** A result PATCH of a round that has not settled yet. */
interface PendingEntry {
  seq: number;
  cellId: string;
  result: string;
  /**
   * What the cell goes back to if this entry fails: the server's value, or
   * the value of the earlier entry of the same cell still in flight.
   */
  before: string | undefined;
}

/** Result entry bookkeeping of one round. */
interface RoundOrder {
  /** Sequence number of the last PATCH issued. */
  issued: number;
  /** Sequence number of the last answer applied (0: none yet). */
  applied: number;
  inFlight: number;
  /** Two or more PATCHes were in flight at once since the last idle point. */
  overlapped: boolean;
  /** Entries in flight, in issue order. */
  pending: PendingEntry[];
}

/**
 * Result entry of the dashboard pairing views (PairingsView through
 * useRoundData, TeamPairingsView): optimistic cell update, the PATCH, then
 * the answer — a full round snapshot taken when that request committed —
 * into the cache, the view and the status chip, or a rollback on failure.
 *
 * Overlapping PATCHes of one round may answer in any order, and the order
 * their snapshots were taken in (commit, then re-read) is not visible to the
 * client at all. So:
 *
 * - An answer is applied only if no later-issued PATCH of that round has
 *   already been applied; an older one is skipped. An applied snapshot keeps
 *   the optimistic values of the entries still in flight on show; so does
 *   every round the loader shows from the server (a reload, a reselect),
 *   which the views pass through `shown`.
 * - When PATCHes of a round overlapped and all have settled, the round is
 *   reloaded once through the loader (`refresh`), so the view, the cache and
 *   the chip end on the server state of the last commit. A round no longer
 *   on show (or left while the reload ran) is not reloaded into the view;
 *   its cache entry is dropped (round-loader.ts) and one quiet GET (`read`)
 *   puts its server status on the chip, unless a newer entry of that round
 *   was issued meanwhile (its own answer sets the chip). Entries that never
 *   overlapped cost no GET.
 * - A failure rolls back only its own cell, to the server's value or to the
 *   value of an earlier entry of the same cell still in flight; a later entry
 *   of the same cell keeps its value on show.
 *
 * The round on show rule of round-loader.ts holds: the view takes an answer
 * only through `claim`, a rollback only while `isCurrent`.
 *
 * Resolves to the PATCH result (the caller toasts a failure); a fetch error
 * rejects after the rollback.
 */
export function createResultEntry<R extends { roundNumber: number }>(cell: ResultCell<R>) {
  const rounds = new Map<number, RoundOrder>();

  function orderOf(roundNumber: number): RoundOrder {
    let order = rounds.get(roundNumber);
    if (!order) {
      order = { issued: 0, applied: 0, inFlight: 0, overlapped: false, pending: [] };
      rounds.set(roundNumber, order);
    }
    return order;
  }

  function remove(order: RoundOrder, entry: PendingEntry) {
    order.pending.splice(order.pending.indexOf(entry), 1);
  }

  /** `data` with the optimistic values of the entries in flight on top. */
  function withPending(data: R, order: RoundOrder): R {
    return order.pending.reduce((d, p) => cell.set(d, p.cellId, p.result), data);
  }

  function rollback(roundNumber: number, order: RoundOrder, entry: PendingEntry, ports: ResultEntryPorts<R>) {
    remove(order, entry);
    const later = order.pending.find((p) => p.cellId === entry.cellId && p.seq > entry.seq);
    if (later) {
      // The later entry's value stays on show; should it fail too, the cell
      // goes back to what this one would have restored.
      later.before = entry.before;
      return;
    }
    const restore = entry.before;
    if (restore === undefined || !ports.isCurrent(roundNumber)) return;
    ports.setView((prev) =>
      prev && prev.roundNumber === roundNumber ? cell.set(prev, entry.cellId, restore) : prev,
    );
  }

  /**
   * A server snapshot of the round was taken while `order.pending` is in
   * flight: the first entry in flight of each cell now rolls back to its
   * server value; returns the snapshot with the pending values on top.
   */
  function rebase(order: RoundOrder, data: R): R {
    const seen = new Set<string>();
    for (const p of order.pending) {
      if (seen.has(p.cellId)) continue;
      seen.add(p.cellId);
      p.before = cell.get(data, p.cellId);
    }
    return withPending(data, order);
  }

  function apply(roundNumber: number, order: RoundOrder, data: R, ports: ResultEntryPorts<R>) {
    ports.cache.set(roundNumber, data);
    const shown = rebase(order, data);
    if (ports.claim(roundNumber)) {
      ports.setView(() => shown);
    }
    ports.onServerState(data);
  }

  /** The reload after overlapping entries of a round have all settled. */
  function reload(roundNumber: number, order: RoundOrder, ports: ResultEntryPorts<R>) {
    const issued = order.issued;
    ports.refresh(roundNumber).then(
      (data) => {
        if (data) {
          ports.onServerState(data);
          return;
        }
        // On show but not reloaded (non-2xx): the last applied answer stays.
        if (ports.isCurrent(roundNumber)) return;
        return ports.read(roundNumber).then((fresh) => {
          if (fresh && order.issued === issued) ports.onServerState(fresh);
        });
      },
      () => {
        // A failed reload leaves the last applied answer on show; the
        // round's cache entry is gone, so it is fetched when next shown.
      },
    ).catch(() => {
      // A failed quiet read leaves the chip as it was; the round is fetched
      // (and its chip set) when next shown.
    });
  }

  async function submit<E>(input: ResultEntryInput<R, E>, ports: ResultEntryPorts<R>): Promise<ApiResult<R, E>> {
    const { roundNumber, cellId, result, view, request } = input;
    const order = orderOf(roundNumber);
    const entry: PendingEntry = { seq: ++order.issued, cellId, result, before: cell.get(view, cellId) };
    order.pending.push(entry);
    order.inFlight++;
    if (order.inFlight > 1) order.overlapped = true;
    ports.setView((prev) =>
      prev && prev.roundNumber === roundNumber ? cell.set(prev, cellId, result) : prev,
    );

    try {
      let res: ApiResult<R, E>;
      try {
        res = await request();
      } catch (err) {
        rollback(roundNumber, order, entry, ports);
        throw err;
      }
      if (!res.ok) {
        rollback(roundNumber, order, entry, ports);
        return res;
      }
      remove(order, entry);
      if (entry.seq > order.applied) {
        order.applied = entry.seq;
        apply(roundNumber, order, res.data, ports);
      }
      return res;
    } finally {
      order.inFlight--;
      if (order.inFlight === 0 && order.overlapped) {
        order.overlapped = false;
        reload(roundNumber, order, ports);
      }
    }
  }

  /**
   * What to show for a server snapshot of a round the loader loaded (the
   * views' `showLoaded`): the snapshot with the optimistic values of that
   * round's entries still in flight on top, which now roll back to its
   * values. The snapshot itself when none is in flight.
   */
  function shown(data: R): R {
    const order = rounds.get(data.roundNumber);
    return order && order.pending.length > 0 ? rebase(order, data) : data;
  }

  return { submit, shown };
}

export type ResultEntry<R extends { roundNumber: number }> = ReturnType<typeof createResultEntry<R>>;
