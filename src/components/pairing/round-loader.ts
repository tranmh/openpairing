import type { ApiResult } from "@/lib/client/api-fetch";

/**
 * What one round load reads and writes: the view's round cache, its round
 * GET and its state setters. Passed per load so the view's current
 * tournament id and setters are used.
 */
export interface RoundLoadPorts<R> {
  cache: Map<number, R>;
  /**
   * The round GET (`getRound` from round-api.ts); `signal` is aborted when a
   * newer load or `cancel()` supersedes this one.
   */
  request: (signal: AbortSignal) => Promise<ApiResult<R>>;
  /** Shows a round taken from the cache. */
  showCached: (data: R) => void;
  /** Shows a freshly loaded round (already put into the cache). */
  showLoaded: (data: R) => void;
  /**
   * A round loaded from the server was shown: its status goes into the round
   * list (status chip), so the chip follows every server read on show.
   */
  onServerState: (data: R) => void;
  setLoading: (loading: boolean) => void;
  /**
   * The load of a newly selected round failed (non-2xx or a fetch error)
   * while another round is still rendered: put the selection back on that
   * round, so the chip and the handlers follow what is on screen.
   */
  restore: (roundNumber: number) => void;
}

export interface RoundLoadOptions {
  /**
   * Leave the loading state alone: the round on show stays visible while it
   * reloads ("pair the rest" reloading the round into the open editor). A
   * loading state a superseded load began is still ended.
   */
  quiet?: boolean;
}

/**
 * The round load of the dashboard pairing views (PairingsView through
 * useRoundData, TeamPairingsView): show the cached round unless a refresh is
 * forced, otherwise GET it, cache it and show it. A failed GET (non-2xx) is
 * ignored; an error from fetch itself rejects.
 *
 * One rule (follow-up 14 in docs/plans/maintainability-refactoring.md, and
 * its review — "14b" in the tests): the round shown is always the selected round, and no response — round GET
 * or mutation — for a round that is no longer the one on show may replace the
 * view or poison the cache. The loader owns which round is on show:
 *
 * - Every round loaded from the server and shown is reported through
 *   `onServerState` (the status chip); a cache hit is not.
 * - `load(n)` makes round n the one on show (the views call it synchronously
 *   when the selection changes). Each load, a cache hit included, supersedes
 *   the one still in flight, whose request is aborted and whose result —
 *   data, error or the end of its loading state — is dropped without touching
 *   the cache or the view's state. A cache hit that supersedes a pending load
 *   ends the loading state that load began. A load of the round already
 *   loading joins it instead of restarting the GET. It resolves to the round
 *   it showed, or undefined when it showed nothing.
 * - `cancel()` drops a pending load without starting another (the selection
 *   was cleared, the view unmounts) and returns whether one was pending, so
 *   the caller can end the loading state.
 * - A load that fails (non-2xx or a fetch error) while another round is still
 *   rendered puts that round back on show and calls `restore` with it, so
 *   what is rendered is always what the loader considers on show.
 * - `isCurrent(n)`: whether round n is the one on show (or loading to be).
 * - `claim(n)`: a mutation answered with fresh data for round n (the caller
 *   has cached it). Drops an in-flight load of round n — it may carry
 *   pre-mutation data — and tells whether round n is still on show, i.e.
 *   whether the caller may show the answer.
 * - `refresh(n)`: round n changed server-side (Chess960 override, "pair the
 *   rest"). Always drops its cache entry first, so whatever becomes of the
 *   reload (superseded by a chip click, non-2xx) round n is fetched when next
 *   shown; then reloads it when it is on show. The load of a round selected
 *   meanwhile is left alone.
 */
export function createRoundLoader<R>() {
  let current: number | null = null;
  // The round the view renders: the last one a load showed or a claim let the
  // caller show; null once the selection is cleared.
  let shown: number | null = null;
  let pending: { roundNumber: number; controller: AbortController; done: Promise<R | undefined> } | null =
    null;

  function cancel(): boolean {
    current = null;
    shown = null;
    return drop();
  }

  /** Aborts the pending load, keeping the round on show. */
  function drop(): boolean {
    if (pending === null) return false;
    pending.controller.abort();
    pending = null;
    return true;
  }

  async function run(
    roundNumber: number,
    controller: AbortController,
    ports: RoundLoadPorts<R>,
  ): Promise<R | undefined> {
    const isLatest = () => pending?.controller === controller;
    let showed = false;
    try {
      const res = await ports.request(controller.signal);
      if (!isLatest()) return undefined;
      if (!res.ok) return undefined;
      const data = res.data;
      ports.cache.set(roundNumber, data);
      ports.showLoaded(data);
      ports.onServerState(data);
      shown = roundNumber;
      showed = true;
      return data;
    } catch (err) {
      // A superseded load's error (usually its own abort) is not reported.
      if (!isLatest()) return undefined;
      throw err;
    } finally {
      if (isLatest()) {
        pending = null;
        // Failed: the round still rendered is the one on show again.
        if (!showed && shown !== null && shown !== roundNumber) {
          current = shown;
          ports.restore(shown);
        }
        ports.setLoading(false);
      }
    }
  }

  function load(
    roundNumber: number,
    forceRefresh: boolean,
    ports: RoundLoadPorts<R>,
    opts: RoundLoadOptions = {},
  ): Promise<R | undefined> {
    current = roundNumber;
    if (!forceRefresh && ports.cache.has(roundNumber)) {
      if (drop()) ports.setLoading(false);
      const data = ports.cache.get(roundNumber)!;
      ports.showCached(data);
      shown = roundNumber;
      return Promise.resolve(data);
    }
    if (!forceRefresh && pending?.roundNumber === roundNumber) return pending.done;

    const superseded = drop();
    const controller = new AbortController();
    if (!opts.quiet) ports.setLoading(true);
    else if (superseded) ports.setLoading(false);
    // `pending` is set before the request starts, so `run` sees itself as the
    // latest load.
    const entry: { roundNumber: number; controller: AbortController; done: Promise<R | undefined> } = {
      roundNumber,
      controller,
      done: Promise.resolve(undefined),
    };
    pending = entry;
    entry.done = run(roundNumber, controller, ports);
    return entry.done;
  }

  return {
    load,
    cancel,
    isCurrent(roundNumber: number): boolean {
      return current === roundNumber;
    },
    claim(roundNumber: number, setLoading: (loading: boolean) => void): boolean {
      if (pending?.roundNumber === roundNumber && drop()) setLoading(false);
      if (current !== roundNumber) return false;
      shown = roundNumber;
      return true;
    },
    refresh(roundNumber: number, ports: RoundLoadPorts<R>, opts: RoundLoadOptions = {}): Promise<R | undefined> {
      // The pre-change entry goes first, unconditionally: a reload that is
      // superseded or answers non-2xx must not leave it behind for the next
      // load(n) to show without a GET.
      ports.cache.delete(roundNumber);
      if (current !== roundNumber) return Promise.resolve(undefined);
      return load(roundNumber, true, ports, opts);
    },
  };
}

export type RoundLoader<R> = ReturnType<typeof createRoundLoader<R>>;
