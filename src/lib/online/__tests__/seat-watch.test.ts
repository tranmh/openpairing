/**
 * Finding 91: an open game stream re-checks its seat when the tournament's
 * access slips change and on a timer, and ends once when the seat is gone.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { notifySlipsChanged, onSlipsChanged, slipListenerCount } from "@/lib/access-slips/revocations";
import { watchVisitorSeat } from "../seat-watch";
import type { VisitorIdentity } from "../visitor";

const identity: VisitorIdentity = { email: null, walkIn: { playerId: "p1", slipId: "s1" }, slip: null, userIds: [] };
const game = { whitePlayerId: "p1", blackPlayerId: "p2" };
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => vi.useRealTimers());

describe("watchVisitorSeat", () => {
  it("a slip change of the tournament re-checks; the seat kept → nothing, gone → onLost once, listener removed", async () => {
    let ids = new Set(["p1"]);
    const resolve = vi.fn(async () => ids);
    const onLost = vi.fn();
    watchVisitorSeat({ tournamentId: "t1", identity, game, seat: "WHITE", onLost, resolve, intervalMs: 3_600_000 });
    expect(slipListenerCount("t1")).toBe(1);
    notifySlipsChanged("t2", null); // another tournament
    await flush();
    expect(resolve).not.toHaveBeenCalled();
    notifySlipsChanged("t1", ["p2"]);
    await flush();
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(onLost).not.toHaveBeenCalled();
    ids = new Set();
    notifySlipsChanged("t1", ["p1"]);
    await flush();
    await flush();
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(slipListenerCount("t1")).toBe(0);
    notifySlipsChanged("t1", null);
    await flush();
    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it("the timer re-checks too (an expired slip, a withdrawn player); stop ends both", async () => {
    vi.useFakeTimers();
    const resolve = vi.fn(async () => new Set<string>());
    const onLost = vi.fn();
    const stop = watchVisitorSeat({ tournamentId: "t3", identity, game, seat: "WHITE", onLost, resolve, intervalMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(onLost).toHaveBeenCalledTimes(1);
    stop();
    const resolve2 = vi.fn(async () => new Set<string>());
    const stop2 = watchVisitorSeat({ tournamentId: "t3", identity, game, seat: "WHITE", onLost, resolve: resolve2, intervalMs: 1000 });
    stop2();
    await vi.advanceTimersByTimeAsync(5000);
    expect(resolve2).not.toHaveBeenCalled();
    expect(slipListenerCount("t3")).toBe(0);
  });

  it("a seat that changed sides counts as gone; a failed read keeps the stream", async () => {
    const onLost = vi.fn();
    let fail = true;
    const resolve = vi.fn(async () => {
      if (fail) throw new Error("db down");
      return new Set(["p2"]);
    });
    watchVisitorSeat({ tournamentId: "t4", identity, game, seat: "WHITE", onLost, resolve, intervalMs: 3_600_000 });
    notifySlipsChanged("t4", null);
    await flush();
    expect(onLost).not.toHaveBeenCalled();
    fail = false;
    notifySlipsChanged("t4", null);
    await flush();
    await flush();
    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it("revocations: a throwing listener does not stop the others", () => {
    const seen: string[] = [];
    const off1 = onSlipsChanged("t5", () => {
      throw new Error("x");
    });
    const off2 = onSlipsChanged("t5", (ids) => seen.push(String(ids)));
    notifySlipsChanged("t5", ["a"]);
    expect(seen).toEqual(["a"]);
    off1();
    off2();
    expect(slipListenerCount("t5")).toBe(0);
  });
});
