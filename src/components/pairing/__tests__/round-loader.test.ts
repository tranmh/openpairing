import { describe, test, expect, vi } from "vitest";
import { createRoundLoader, type RoundLoadPorts } from "../round-loader";
import { getRound } from "../round-api";

/**
 * Follow-up 14 (docs/plans/maintainability-refactoring.md, Issue 5): round
 * loads of PairingsView (useRoundData) and TeamPairingsView must be ordered —
 * only the latest requested load may show its round. Before, a late GET
 * overwrote roundData: "Pair manually" finishing before the mount load put
 * the previous round back under the new round's editor (Save then PATCHed
 * the previous round), and a round chip clicked during the initial load
 * could be overtaken, so delete / reset acted on the wrong round.
 *
 * The round GETs go through the real getRound with an injected fetch whose
 * responses the test releases in any order.
 */

type Round = { roundNumber: number };

function controllableFetch() {
  const pending = new Map<
    string,
    { resolve: (r: Response) => void; reject: (e: unknown) => void; init?: RequestInit }
  >();
  const fetchImpl = vi.fn(
    (url: string, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        pending.set(url, { resolve, reject, init });
      }),
  );
  const entry = (n: number) => {
    const e = pending.get(`/api/tournaments/t1/rounds/${n}`);
    if (!e) throw new Error(`round ${n} was not requested`);
    return e;
  };
  return {
    fetchImpl,
    respond(n: number, status = 200) {
      entry(n).resolve(
        new Response(JSON.stringify({ roundNumber: n }), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      );
    },
    fail(n: number, error: unknown) {
      entry(n).reject(error);
    },
    signalOf(n: number) {
      return entry(n).init?.signal;
    },
  };
}

function view(fetchImpl: ReturnType<typeof controllableFetch>["fetchImpl"]) {
  const loader = createRoundLoader<Round>();
  const cache = new Map<number, Round>();
  const shown: number[] = [];
  const loading: boolean[] = [];
  const restored: number[] = [];
  const reported: number[] = [];
  const ports = (roundNumber: number): RoundLoadPorts<Round> => ({
    cache,
    // As the views wire it. The fake fetch ignores the abort, so the ordering
    // tests hold without it.
    request: (signal) => getRound<Round>("t1", roundNumber, fetchImpl, signal),
    showCached: (data) => shown.push(data.roundNumber),
    showLoaded: (data) => shown.push(data.roundNumber),
    onServerState: (data) => reported.push(data.roundNumber),
    setLoading: (b) => loading.push(b),
    restore: (n) => restored.push(n),
  });
  return {
    loader,
    cache,
    shown,
    loading,
    restored,
    reported,
    ports,
    load: (roundNumber: number, forceRefresh = false) =>
      loader.load(roundNumber, forceRefresh, ports(roundNumber)),
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("createRoundLoader — unchanged behaviour", () => {
  test("loads, caches and shows a round, with the loading flag around the GET", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const done = v.load(2);
    expect(v.loading).toEqual([true]);
    f.respond(2);
    await done;
    expect(v.shown).toEqual([2]);
    expect(v.cache.get(2)).toEqual({ roundNumber: 2 });
    expect(v.loading).toEqual([true, false]);
    // A round loaded from the server is reported for the status chip.
    expect(v.reported).toEqual([2]);
  });

  test("a cached round is shown without a request unless a refresh is forced", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    v.cache.set(2, { roundNumber: 2 });
    await v.load(2);
    expect(v.shown).toEqual([2]);
    expect(f.fetchImpl).not.toHaveBeenCalled();
    expect(v.reported).toEqual([]);

    const done = v.load(2, true);
    expect(f.fetchImpl).toHaveBeenCalledTimes(1);
    f.respond(2);
    await done;
    expect(v.shown).toEqual([2, 2]);
  });

  test("a failed GET of the latest load shows nothing and clears the loading flag", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const done = v.load(2);
    f.respond(2, 500);
    await done;
    expect(v.shown).toEqual([]);
    expect(v.loading).toEqual([true, false]);
  });

  test("a network error of the latest load still rejects", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const done = v.load(2);
    f.fail(2, new TypeError("Failed to fetch"));
    await expect(done).rejects.toThrow("Failed to fetch");
    expect(v.loading).toEqual([true, false]);
  });
});

describe("createRoundLoader — only the latest requested load applies", () => {
  test("a stale GET resolving after a newer one does not overwrite it (chip clicked during the initial load)", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const initial = v.load(3);
    const clicked = v.load(2);
    f.respond(2);
    await clicked;
    f.respond(3);
    await initial;
    expect(v.shown).toEqual([2]);
    expect(v.cache.has(3)).toBe(false);
  });

  test("a cached round shown after a pending load supersedes it (Pair manually before the mount load resolves)", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const mount = v.load(1);
    // The manual round is put into the cache and selected; the selection
    // effect loads it from the cache.
    v.cache.set(2, { roundNumber: 2 });
    await v.load(2);
    expect(v.shown).toEqual([2]);
    f.respond(1);
    await mount;
    expect(v.shown).toEqual([2]);
    // The superseding cache hit ends the loading state the mount load began.
    expect(v.loading).toEqual([true, false]);
  });

  test("a stale load settling does not clear the loading flag of the newer one", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const initial = v.load(3);
    const clicked = v.load(2);
    f.respond(3);
    await initial;
    expect(v.loading).toEqual([true, true]);
    f.respond(2);
    await clicked;
    expect(v.loading).toEqual([true, true, false]);
  });

  test("a superseded load that fails neither rejects nor touches state", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const initial = v.load(3);
    const clicked = v.load(2);
    f.fail(3, new DOMException("The operation was aborted.", "AbortError"));
    await expect(initial).resolves.toBeUndefined();
    expect(v.shown).toEqual([]);
    expect(v.loading).toEqual([true, true]);
    f.respond(2);
    await clicked;
    expect(v.shown).toEqual([2]);
  });

  test("the superseded request is aborted; the current one is not", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const initial = v.load(3);
    const clicked = v.load(2);
    expect(f.signalOf(3)?.aborted).toBe(true);
    expect(f.signalOf(2)?.aborted).toBe(false);
    f.fail(3, new DOMException("The operation was aborted.", "AbortError"));
    f.respond(2);
    await Promise.all([initial, clicked]);
    expect(v.shown).toEqual([2]);
    expect(v.loading).toEqual([true, true, false]);
  });

  test("cancel() drops a pending load (selection cleared) and reports that one was pending", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const pending = v.load(1);
    expect(v.loader.cancel()).toBe(true);
    f.respond(1);
    await pending;
    await flush();
    expect(v.shown).toEqual([]);
    expect(v.loading).toEqual([true]);
    expect(v.loader.cancel()).toBe(false);
  });
});

/**
 * Follow-up 14b: one rule for every response that reaches the dashboard
 * pairing views — the round shown is always the selected round, and no
 * response (round GET or mutation) for a round that is no longer the one on
 * show may replace the view or poison the cache. The loader owns which round
 * is on show (`isCurrent`); a mutation response asks `claim()` before it may
 * replace the view, and a forced refresh of a round that is not on show only
 * drops its cache entry.
 */
describe("createRoundLoader — the round on show decides which responses apply", () => {
  test("isCurrent follows the latest load, a cache hit included; cancel() clears it", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    expect(v.loader.isCurrent(2)).toBe(false);
    const two = v.load(2);
    expect(v.loader.isCurrent(2)).toBe(true);
    v.cache.set(1, { roundNumber: 1 });
    await v.load(1);
    expect(v.loader.isCurrent(1)).toBe(true);
    expect(v.loader.isCurrent(2)).toBe(false);
    f.respond(2);
    await two;
    expect(v.loader.isCurrent(1)).toBe(true);
    v.loader.cancel();
    expect(v.loader.isCurrent(1)).toBe(false);
  });

  test("F2: a result PATCH answered after another chip was clicked does not replace the round on show", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    v.cache.set(1, { roundNumber: 1 });
    v.cache.set(2, { roundNumber: 2 });
    await v.load(2);
    // PATCH for round 2 in flight; chip 1 is clicked (cached, shown at once).
    await v.load(1);
    // The PATCH resolves: the caller caches the fresh round, then asks.
    v.cache.set(2, { roundNumber: 2, patched: true } as Round);
    expect(v.loader.claim(2, (b) => v.loading.push(b))).toBe(false);
    expect(v.loader.isCurrent(1)).toBe(true);
    expect(v.shown).toEqual([2, 1]);
  });

  test("F2: claim() on another round leaves the selected round's load alone", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const one = v.load(1);
    expect(v.loader.claim(2, (b) => v.loading.push(b))).toBe(false);
    expect(f.signalOf(1)?.aborted).toBe(false);
    f.respond(1);
    await one;
    expect(v.shown).toEqual([1]);
    expect(v.loading).toEqual([true, false]);
  });

  test("F4: a mutation of the round on show supersedes its in-flight load; the late GET neither shows nor caches", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    v.cache.set(2, { roundNumber: 2 });
    await v.load(2);
    // Forced refresh (Chess960 override) in flight, then a result PATCH for
    // round 2 resolves first.
    const refresh = v.load(2, true);
    const patched = { roundNumber: 2, patched: true } as Round;
    v.cache.set(2, patched);
    expect(v.loader.claim(2, (b) => v.loading.push(b))).toBe(true);
    expect(f.signalOf(2)?.aborted).toBe(true);
    // The loading state the refresh began has ended.
    expect(v.loading).toEqual([true, false]);
    f.respond(2);
    await refresh;
    expect(v.cache.get(2)).toBe(patched);
    expect(v.shown).toEqual([2]);
    expect(v.loading).toEqual([true, false]);
  });

  test("F5: a forced refresh of a round that is not on show keeps the selected round's load and only drops the stale cache entry", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    v.cache.set(2, { roundNumber: 2 });
    await v.load(2);
    // Chip 1 clicked (uncached, slow); the Chess960 override on the still
    // visible round 2 asks for a refresh of round 2.
    const one = v.load(1);
    await v.loader.refresh(2, v.ports(2));
    expect(f.signalOf(1)?.aborted).toBe(false);
    expect(f.fetchImpl).toHaveBeenCalledTimes(1);
    expect(v.cache.has(2)).toBe(false);
    f.respond(1);
    await one;
    expect(v.shown).toEqual([2, 1]);
    expect(v.loader.isCurrent(1)).toBe(true);
  });

  test("F5: a forced refresh of the round on show reloads it", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    v.cache.set(2, { roundNumber: 2 });
    await v.load(2);
    const refresh = v.loader.refresh(2, v.ports(2));
    expect(f.fetchImpl).toHaveBeenCalledTimes(1);
    f.respond(2);
    await expect(refresh).resolves.toEqual({ roundNumber: 2 });
    expect(v.shown).toEqual([2, 2]);
  });

  /*
   * R1 (second review of 14b): refresh(n) of the round on show kept n's
   * pre-change cache entry while it reloaded. When that reload was superseded
   * (another chip clicked) or answered non-2xx, the stale entry survived and
   * the next load(n) showed it without a GET — the old Chess960 position, or
   * the "pair the rest" save response without the engine-paired boards.
   */
  test("R1: a refresh of the round on show that is superseded leaves no stale entry; the next load fetches again", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const old = { roundNumber: 1, old: true } as Round;
    v.cache.set(1, old);
    await v.load(1);
    // Chess960 override on round 1: refresh in flight, then chip 2 clicked.
    void v.loader.refresh(1, v.ports(1));
    const two = v.load(2);
    f.respond(2);
    await two;
    // Back to round 1: it must be fetched, never shown from the old entry.
    const again = v.load(1);
    expect(f.fetchImpl).toHaveBeenCalledTimes(3);
    f.respond(1);
    await expect(again).resolves.toEqual({ roundNumber: 1 });
    expect(v.shown).toEqual([1, 2, 1]);
    expect(v.cache.get(1)).not.toBe(old);
  });

  test("R1: a refresh of the round on show answered non-2xx drops its cache entry", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    v.cache.set(1, { roundNumber: 1, old: true } as Round);
    await v.load(1);
    const refresh = v.loader.refresh(1, v.ports(1));
    f.respond(1, 500);
    await expect(refresh).resolves.toBeUndefined();
    expect(v.cache.has(1)).toBe(false);
  });

  /*
   * R2 (second review of 14b): the round on show is the loader's `current`,
   * but a failed GET of a newly selected round m left the view rendering
   * round n under chip m while `current` stayed m — so the handlers, which
   * act on the rendered round n, no longer rolled back a failed result
   * (isCurrent(n) false) or showed a successful reopen / colour swap
   * (claim(n) false). What is rendered must be what the loader considers on
   * show: a failed load of a newly selected round puts the selection back on
   * the round still rendered (`restore` port; the chip follows).
   */
  test("R2: a non-2xx GET of a newly selected round puts the round still rendered back on show", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    v.cache.set(1, { roundNumber: 1 });
    await v.load(1);
    const two = v.load(2);
    f.respond(2, 500);
    await expect(two).resolves.toBeUndefined();
    expect(v.loader.isCurrent(1)).toBe(true);
    expect(v.loader.isCurrent(2)).toBe(false);
    expect(v.restored).toEqual([1]);
    expect(v.loading).toEqual([true, false]);
    // The handlers of the rendered round apply again.
    expect(v.loader.claim(1, (b) => v.loading.push(b))).toBe(true);
  });

  test("R2: a network error of a newly selected round also puts the rendered round back, and still rejects", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    v.cache.set(1, { roundNumber: 1 });
    await v.load(1);
    const two = v.load(2);
    f.fail(2, new TypeError("Failed to fetch"));
    await expect(two).rejects.toThrow("Failed to fetch");
    expect(v.loader.isCurrent(1)).toBe(true);
    expect(v.restored).toEqual([1]);
  });

  test("R2: nothing is restored when no other round was rendered, or the round on show itself fails to reload", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    // Mount load fails: nothing was rendered before.
    const mount = v.load(1);
    f.respond(1, 500);
    await mount;
    expect(v.restored).toEqual([]);
    expect(v.loader.isCurrent(1)).toBe(true);
    // A forced refresh of the round on show answers non-2xx.
    v.cache.set(2, { roundNumber: 2 });
    await v.load(2);
    const refresh = v.loader.refresh(2, v.ports(2));
    f.respond(2, 500);
    await refresh;
    expect(v.restored).toEqual([]);
    expect(v.loader.isCurrent(2)).toBe(true);
  });

  test("R2: a superseded failed load restores nothing", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    v.cache.set(1, { roundNumber: 1 });
    await v.load(1);
    const two = v.load(2);
    const three = v.load(3);
    f.respond(2, 500);
    await two;
    expect(v.restored).toEqual([]);
    expect(v.loader.isCurrent(3)).toBe(true);
    f.respond(3);
    await three;
    expect(v.shown).toEqual([1, 3]);
  });

  test("a load of the round already loading joins it instead of restarting the GET (synchronous select, then the selection effect)", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const first = v.load(3);
    const again = v.load(3);
    expect(f.fetchImpl).toHaveBeenCalledTimes(1);
    expect(f.signalOf(3)?.aborted).toBe(false);
    f.respond(3);
    await Promise.all([first, again]);
    expect(v.shown).toEqual([3]);
    expect(v.loading).toEqual([true, false]);
  });

  test("load() resolves to the round it showed; a superseded load resolves to undefined", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    const stale = v.load(3);
    const fresh = v.load(2);
    f.respond(2);
    f.respond(3);
    await expect(fresh).resolves.toEqual({ roundNumber: 2 });
    await expect(stale).resolves.toBeUndefined();
  });

  test("a quiet load (pair the rest → reload into the editor) leaves the loading flag alone", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    v.cache.set(2, { roundNumber: 2 });
    await v.load(2);
    const reload = v.loader.refresh(2, v.ports(2), { quiet: true });
    f.respond(2);
    await expect(reload).resolves.toEqual({ roundNumber: 2 });
    expect(v.loading.filter((b) => b)).toEqual([]);
  });

  test("a quiet load that supersedes a loading one ends that loading state", async () => {
    const f = controllableFetch();
    const v = view(f.fetchImpl);
    void v.load(2);
    const quiet = v.loader.refresh(2, v.ports(2), { quiet: true });
    expect(v.loading).toEqual([true, false]);
    // The fake fetch keeps one entry per URL: this answers the quiet reload
    // (the superseded loud load was aborted and never settles here).
    f.respond(2);
    await quiet;
    expect(v.shown).toEqual([2]);
  });
});
