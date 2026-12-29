import { describe, test, expect, vi } from "vitest";
import { createRoundLoader, type RoundLoadPorts } from "../round-loader";
import {
  boardResultCell,
  createResultEntry,
  pairingResultCell,
  type ResultCell,
  type ResultEntryPorts,
} from "../result-entry";
import { getRound, patchBoardResults, patchResult } from "../round-api";
import type { ApiResult } from "@/lib/client/api-fetch";

/**
 * Overlapping result PATCHes of one round (PairingsView: SWISS, ROUND_ROBIN,
 * WAM; TeamPairingsView: SWISS_TEAM, RR_TEAM and KNOCKOUT_TEAM's embedded
 * board entry). Every PATCH answer is a full round snapshot taken when that
 * request committed, so answers applied in arrival order let an older
 * snapshot overwrite a newer one: the arbiter enters game 1, then game 2;
 * game 1's answer (snapshot: game 2 open, round IN_PROGRESS) arrives after
 * game 2's (both games, COMPLETED) and the view and the cache show game 2
 * open and the round in progress although the database says COMPLETED. A
 * failed PATCH restored the whole round as it was before that entry and so
 * also dropped the other request's optimistic value.
 *
 * The requests go through the real patchResult / patchBoardResults /
 * getRound with an injected fetch whose responses the test releases in any
 * order; the round loader is the real one.
 */

type Game = { id: string; result: string };
type Round = { roundNumber: number; status: string; pairings: Game[] };

const OPEN = "NOT_PLAYED";

function round(roundNumber: number, status: string, results: Record<string, string>): Round {
  return {
    roundNumber,
    status,
    pairings: Object.entries(results).map(([id, result]) => ({ id, result })),
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

/** A fetch whose PATCH (keyed by the cell id in the body) and GET answers the test releases. */
function controllableServer() {
  type Call = { key: string; resolve: (r: Response) => void; reject: (e: unknown) => void };
  const calls: Call[] = [];
  const fetchImpl = vi.fn(
    (url: string, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        let key = `GET ${url}`;
        if (init?.method === "PATCH") {
          const body = JSON.parse(String(init.body)) as {
            results?: { pairingId: string }[];
            boardResults?: { boardPairingId: string }[];
          };
          key = `PATCH ${body.results?.[0]?.pairingId ?? body.boardResults?.[0]?.boardPairingId}`;
        }
        calls.push({ key, resolve, reject });
      }),
  );
  const take = (key: string) => {
    const i = calls.findIndex((c) => c.key === key);
    if (i < 0) throw new Error(`${key} was not requested`);
    return calls.splice(i, 1)[0];
  };
  const getKey = (n: number) => `GET /api/tournaments/t1/rounds/${n}`;
  return {
    fetchImpl,
    answer(cellId: string, data: unknown, status = 200) {
      take(`PATCH ${cellId}`).resolve(json(data, status));
    },
    networkError(cellId: string) {
      take(`PATCH ${cellId}`).reject(new TypeError("Failed to fetch"));
    },
    /** Answers the round GET when one is pending; tells whether one was. */
    answerGetIfRequested(n: number, data: unknown) {
      if (!calls.some((c) => c.key === getKey(n))) return false;
      take(getKey(n)).resolve(json(data));
      return true;
    },
    getCount(n: number) {
      return fetchImpl.mock.calls.filter(([url, init]) => url === getKey(n).slice(4) && !init?.method).length;
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function harness<R extends { roundNumber: number; status: string }>(
  server: ReturnType<typeof controllableServer>,
  cell: ResultCell<R>,
  patch: (n: number, cellId: string, result: string) => Promise<ApiResult<R>>,
) {
  const loader = createRoundLoader<R>();
  const entry = createResultEntry<R>(cell);
  const cache = new Map<number, R>();
  const state = { view: null as R | null, chips: new Map<number, string>() };
  const loadPorts = (n: number): RoundLoadPorts<R> => ({
    cache,
    request: (signal) => getRound<R>("t1", n, server.fetchImpl, signal),
    showCached: (d) => (state.view = d),
    // As the views wire it: entries still in flight stay on show.
    showLoaded: (d) => (state.view = entry.shown(d)),
    setLoading: () => {},
    restore: () => {},
    // The views put the status of every round loaded from the server into the
    // round list (status chip).
    onServerState: (d) => void state.chips.set(d.roundNumber, d.status),
  });
  const ports: ResultEntryPorts<R> = {
    cache,
    setView: (update) => {
      state.view = update(state.view);
    },
    isCurrent: (n) => loader.isCurrent(n),
    claim: (n) => loader.claim(n, () => {}),
    refresh: (n) => loader.refresh(n, loadPorts(n), { quiet: true }),
    read: (n) => getRound<R>("t1", n, server.fetchImpl).then((r) => (r.ok ? r.data : undefined)),
    onServerState: (d) => void state.chips.set(d.roundNumber, d.status),
  };
  return {
    state,
    cache,
    loader,
    /** Puts a round into the cache and shows it (as the views do on select). */
    async show(data: R) {
      cache.set(data.roundNumber, data);
      state.chips.set(data.roundNumber, data.status);
      await loader.load(data.roundNumber, false, loadPorts(data.roundNumber));
    },
    /** Selects a round (as a chip click does): shown from the cache or loaded. */
    select(n: number) {
      return loader.load(n, false, loadPorts(n));
    },
    enter(n: number, cellId: string, result: string) {
      return entry.submit(
        { roundNumber: n, cellId, result, view: state.view!, request: () => patch(n, cellId, result) },
        ports,
      );
    },
  };
}

function individual(server: ReturnType<typeof controllableServer>) {
  return harness<Round>(server, pairingResultCell<Round>(), (n, id, result) =>
    patchResult("t1", n, id, result, {}, server.fetchImpl),
  );
}

describe("result entry — overlapping PATCHes of one round end on the server state", () => {
  test("two PATCHes answered in reverse order end with the later server state in view, cache and chip", async () => {
    const server = controllableServer();
    const v = individual(server);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    const b = v.enter(1, "g2", "DRAW");
    expect(v.state.view).toEqual(round(1, "PAIRED", { g1: "WHITE_WIN", g2: "DRAW" }));

    // A committed first (its snapshot: game 2 still open), B second; B's
    // answer arrives first.
    const latest = round(1, "COMPLETED", { g1: "WHITE_WIN", g2: "DRAW" });
    server.answer("g2", latest);
    await b;
    server.answer("g1", round(1, "IN_PROGRESS", { g1: "WHITE_WIN", g2: OPEN }));
    await a;
    await flush();
    server.answerGetIfRequested(1, latest);
    await flush();

    expect(v.state.view).toEqual(latest);
    expect(v.cache.get(1)).toEqual(latest);
    expect(v.state.chips.get(1)).toBe("COMPLETED");
  });

  test("two PATCHes answered in issue order but committed the other way round still end on the server state", async () => {
    const server = controllableServer();
    const v = individual(server);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    const b = v.enter(1, "g2", "DRAW");
    // B committed first and re-read the round before A committed; A's
    // re-read saw both. The answers still arrive in issue order.
    const latest = round(1, "COMPLETED", { g1: "WHITE_WIN", g2: "DRAW" });
    server.answer("g1", latest);
    await a;
    server.answer("g2", round(1, "IN_PROGRESS", { g1: OPEN, g2: "DRAW" }));
    await b;
    await flush();
    server.answerGetIfRequested(1, latest);
    await flush();

    expect(v.state.view).toEqual(latest);
    expect(v.cache.get(1)).toEqual(latest);
    expect(v.state.chips.get(1)).toBe("COMPLETED");
  });

  test("an answer applied while another PATCH is in flight keeps that PATCH's optimistic value on show", async () => {
    const server = controllableServer();
    const v = individual(server);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN, g3: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    const b = v.enter(1, "g2", "DRAW");
    // B committed before A: its snapshot does not have game 1 yet.
    server.answer("g2", round(1, "IN_PROGRESS", { g1: OPEN, g2: "DRAW", g3: OPEN }));
    await b;
    expect(v.state.view?.pairings.map((p) => p.result)).toEqual(["WHITE_WIN", "DRAW", OPEN]);

    const latest = round(1, "IN_PROGRESS", { g1: "WHITE_WIN", g2: "DRAW", g3: OPEN });
    server.answer("g1", latest);
    await a;
    await flush();
    server.answerGetIfRequested(1, latest);
    await flush();
    expect(v.state.view).toEqual(latest);
    expect(v.cache.get(1)).toEqual(latest);
  });

  test("team boards: two PATCHes answered in reverse order end with the later server state", async () => {
    type Team = {
      roundNumber: number;
      status: string;
      teamPairings: { id: string; boardPairings: Game[] }[];
    };
    const team = (status: string, b1: string, b2: string): Team => ({
      roundNumber: 1,
      status,
      teamPairings: [{ id: "tp1", boardPairings: [{ id: "b1", result: b1 }, { id: "b2", result: b2 }] }],
    });
    const server = controllableServer();
    const v = harness<Team>(server, boardResultCell<Team>(), (n, id, result) =>
      patchBoardResults<Team>("t1", n, id, result, server.fetchImpl),
    );
    await v.show(team("PAIRED", OPEN, OPEN));

    const a = v.enter(1, "b1", "WHITE_WIN");
    const b = v.enter(1, "b2", "BLACK_WIN");
    const latest = team("COMPLETED", "WHITE_WIN", "BLACK_WIN");
    server.answer("b2", latest);
    await b;
    server.answer("b1", team("IN_PROGRESS", "WHITE_WIN", OPEN));
    await a;
    await flush();
    server.answerGetIfRequested(1, latest);
    await flush();

    expect(v.state.view).toEqual(latest);
    expect(v.cache.get(1)).toEqual(latest);
    expect(v.state.chips.get(1)).toBe("COMPLETED");
  });

  test("overlapping entries of a round left meanwhile do not replace the round on show; a quiet read still ends its chip on the server state", async () => {
    const server = controllableServer();
    const v = individual(server);
    const two = round(2, "PAIRED", { h1: OPEN });
    v.cache.set(2, two);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    const b = v.enter(1, "g2", "DRAW");
    await v.show(two);
    // B committed first (snapshot: game 1 open, IN_PROGRESS), A second (both
    // games, COMPLETED). A answers first; B, issued later, is applied last
    // and leaves the chip on IN_PROGRESS.
    const latest = round(1, "COMPLETED", { g1: "WHITE_WIN", g2: "DRAW" });
    server.answer("g1", latest);
    await a;
    server.answer("g2", round(1, "IN_PROGRESS", { g1: OPEN, g2: "DRAW" }));
    await b;
    expect(v.state.chips.get(1)).toBe("IN_PROGRESS");
    await flush();
    expect(server.answerGetIfRequested(1, latest)).toBe(true);
    await flush();

    expect(v.state.chips.get(1)).toBe("COMPLETED");
    expect(v.state.view).toBe(two);
    expect(server.getCount(1)).toBe(1);
    // Round 1 is fetched when next shown, never shown from a stale entry.
    expect(v.cache.has(1)).toBe(false);
  });

  test("showing a round loaded from the server puts its status on the chip", async () => {
    const server = controllableServer();
    const v = individual(server);
    await v.show(round(1, "IN_PROGRESS", { g1: "WHITE_WIN", g2: OPEN }));
    await v.show(round(2, "PAIRED", { h1: OPEN }));
    v.cache.delete(1);

    const shown = v.select(1);
    const latest = round(1, "COMPLETED", { g1: "WHITE_WIN", g2: "DRAW" });
    expect(server.answerGetIfRequested(1, latest)).toBe(true);
    await shown;

    expect(v.state.view).toEqual(latest);
    expect(v.state.chips.get(1)).toBe("COMPLETED");
  });

  test("an entry still in flight stays on show when its round is reselected and loaded from the server", async () => {
    const server = controllableServer();
    const v = individual(server);
    const two = round(2, "PAIRED", { h1: OPEN });
    v.cache.set(2, two);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    await v.show(two);
    // Round 1's cache entry is gone (an earlier reload dropped it): the
    // reselect loads it, and the GET answers before A's PATCH.
    v.cache.delete(1);
    const shown = v.select(1);
    expect(server.answerGetIfRequested(1, round(1, "PAIRED", { g1: OPEN, g2: OPEN }))).toBe(true);
    await shown;
    expect(v.state.view?.pairings.map((p) => p.result)).toEqual(["WHITE_WIN", OPEN]);

    const latest = round(1, "IN_PROGRESS", { g1: "WHITE_WIN", g2: OPEN });
    server.answer("g1", latest);
    await a;
    expect(v.state.view).toEqual(latest);
  });

  test("an entry issued while the post-overlap reload is in flight stays on show when the reload answers first", async () => {
    const server = controllableServer();
    const v = individual(server);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN, g3: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    const b = v.enter(1, "g2", "DRAW");
    server.answer("g1", round(1, "IN_PROGRESS", { g1: "WHITE_WIN", g2: OPEN, g3: OPEN }));
    await a;
    const both = round(1, "IN_PROGRESS", { g1: "WHITE_WIN", g2: "DRAW", g3: OPEN });
    server.answer("g2", both);
    await b;
    await flush();

    // The reload GET is in flight; C is entered and the GET answers first.
    const c = v.enter(1, "g3", "BLACK_WIN");
    expect(server.answerGetIfRequested(1, both)).toBe(true);
    await flush();
    expect(v.state.view?.pairings.map((p) => p.result)).toEqual(["WHITE_WIN", "DRAW", "BLACK_WIN"]);
    expect(v.cache.get(1)).toEqual(both);

    const latest = round(1, "COMPLETED", { g1: "WHITE_WIN", g2: "DRAW", g3: "BLACK_WIN" });
    server.answer("g3", latest);
    await c;
    await flush();
    expect(v.state.view).toEqual(latest);
    expect(v.state.chips.get(1)).toBe("COMPLETED");
    // C did not overlap: no further GET.
    expect(server.getCount(1)).toBe(1);
  });
});

describe("result entry — a failed PATCH rolls back only its own cell", () => {
  test("a failed PATCH with another in flight keeps the other's optimistic value", async () => {
    const server = controllableServer();
    const v = individual(server);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    const b = v.enter(1, "g2", "DRAW");
    server.answer("g1", { error: "boom" }, 500);
    const res = await a;
    expect(res.ok).toBe(false);
    expect(v.state.view?.pairings.map((p) => p.result)).toEqual([OPEN, "DRAW"]);

    const latest = round(1, "IN_PROGRESS", { g1: OPEN, g2: "DRAW" });
    server.answer("g2", latest);
    await b;
    await flush();
    server.answerGetIfRequested(1, latest);
    await flush();
    expect(v.state.view).toEqual(latest);
  });

  test("a network error with another in flight rolls back its own cell, keeps the other's and rejects", async () => {
    const server = controllableServer();
    const v = individual(server);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    const b = v.enter(1, "g2", "DRAW");
    server.networkError("g2");
    await expect(b).rejects.toThrow("Failed to fetch");
    expect(v.state.view?.pairings.map((p) => p.result)).toEqual(["WHITE_WIN", OPEN]);
    server.answer("g1", round(1, "IN_PROGRESS", { g1: "WHITE_WIN", g2: OPEN }));
    await a;
  });

  test("a failed re-entry of the same game shows the earlier entry still in flight, not the value before both", async () => {
    const server = controllableServer();
    const v = individual(server);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN }));

    const first = v.enter(1, "g1", "WHITE_WIN");
    const second = v.enter(1, "g1", "BLACK_WIN");
    expect(v.state.view?.pairings[0].result).toBe("BLACK_WIN");
    // The fake fetch answers the oldest PATCH of a cell first, so fail the
    // first entry, then check the second (still in flight) stays on show.
    server.answer("g1", { error: "boom" }, 500);
    await first;
    expect(v.state.view?.pairings[0].result).toBe("BLACK_WIN");
    server.answer("g1", { error: "boom" }, 500);
    await second;
    expect(v.state.view?.pairings[0].result).toBe(OPEN);
  });

  test("a failure after the other answer was applied rolls back to the server value", async () => {
    const server = controllableServer();
    const v = individual(server);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    const b = v.enter(1, "g2", "DRAW");
    server.answer("g2", round(1, "IN_PROGRESS", { g1: OPEN, g2: "DRAW" }));
    await b;
    server.answer("g1", { error: "boom" }, 500);
    await a;
    expect(v.state.view).toEqual(round(1, "IN_PROGRESS", { g1: OPEN, g2: "DRAW" }));
  });
});

describe("result entry — unchanged behaviour", () => {
  test("non-overlapping entries apply each answer and send no GET", async () => {
    const server = controllableServer();
    const v = individual(server);
    await v.show(round(1, "PAIRED", { g1: OPEN, g2: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    server.answer("g1", round(1, "IN_PROGRESS", { g1: "WHITE_WIN", g2: OPEN }));
    await a;
    expect(v.state.chips.get(1)).toBe("IN_PROGRESS");
    const b = v.enter(1, "g2", "DRAW");
    const latest = round(1, "COMPLETED", { g1: "WHITE_WIN", g2: "DRAW" });
    server.answer("g2", latest);
    await b;
    await flush();

    expect(server.getCount(1)).toBe(0);
    expect(v.state.view).toEqual(latest);
    expect(v.cache.get(1)).toEqual(latest);
    expect(v.state.chips.get(1)).toBe("COMPLETED");
  });

  test("a single failed PATCH rolls back and resolves to the failure for the caller's toast", async () => {
    const server = controllableServer();
    const v = individual(server);
    const before = round(1, "PAIRED", { g1: OPEN, g2: OPEN });
    await v.show(before);
    const a = v.enter(1, "g1", "WHITE_WIN");
    server.answer("g1", { error: "Parity forced failure" }, 500);
    const res = await a;
    expect(res).toMatchObject({ ok: false, status: 500, body: { error: "Parity forced failure" } });
    expect(v.state.view).toEqual(before);
    await flush();
    expect(server.getCount(1)).toBe(0);
  });

  test("only the round on show takes an answer: round 2 clicked meanwhile stays, round 1 is cached", async () => {
    const server = controllableServer();
    const v = individual(server);
    const two = round(2, "PAIRED", { h1: OPEN });
    v.cache.set(2, two);
    await v.show(round(1, "PAIRED", { g1: OPEN }));

    const a = v.enter(1, "g1", "WHITE_WIN");
    await v.show(two);
    const answered = round(1, "COMPLETED", { g1: "WHITE_WIN" });
    server.answer("g1", answered);
    await a;
    expect(v.state.view).toBe(two);
    expect(v.cache.get(1)).toEqual(answered);
    expect(v.state.chips.get(1)).toBe("COMPLETED");
  });

  test("a failed PATCH of a round left meanwhile does not touch the round on show", async () => {
    const server = controllableServer();
    const v = individual(server);
    const two = round(2, "PAIRED", { h1: OPEN });
    v.cache.set(2, two);
    await v.show(round(1, "PAIRED", { g1: OPEN }));
    const a = v.enter(1, "g1", "WHITE_WIN");
    await v.show(two);
    server.answer("g1", { error: "boom" }, 500);
    await a;
    expect(v.state.view).toBe(two);
  });
});
