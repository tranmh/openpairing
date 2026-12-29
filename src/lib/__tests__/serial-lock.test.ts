import { describe, test, expect, vi, beforeEach } from "vitest";

beforeEach(async () => {
  vi.resetModules();
});

/** A promise plus its externally-callable resolver. */
function gate(): { promise: Promise<void>; open: () => void } {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

describe("withSerialLock — per-key FIFO queue", () => {
  test("runs fn and returns its result when the key is idle", async () => {
    const { withSerialLock } = await import("../serial-lock");
    const fn = vi.fn().mockResolvedValue("payload");
    const log = vi.fn();

    const result = await withSerialLock("ranking-refresh", "Test", log, fn);

    expect(result).toBe("payload");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalled(); // no queue message when uncontended
  });

  test("same key: second caller waits for the first, then runs (FIFO)", async () => {
    const { withSerialLock } = await import("../serial-lock");

    const firstStarted = gate();
    const blocking = gate();
    const events: string[] = [];
    const log = vi.fn();

    const firstPromise = withSerialLock("k", "First", log, async () => {
      events.push("first-start");
      firstStarted.open();
      await blocking.promise;
      events.push("first-end");
      return "first";
    });
    await firstStarted.promise;

    const secondPromise = withSerialLock("k", "Second", log, async () => {
      events.push("second-start");
      return "second";
    });

    // Give the queued caller every chance to (wrongly) start early.
    await new Promise((r) => setTimeout(r, 10));
    expect(events).toEqual(["first-start"]);
    // The queued caller logged who it waits behind.
    expect(log).toHaveBeenCalledWith(expect.stringContaining("First"));

    blocking.open();
    await expect(firstPromise).resolves.toBe("first");
    await expect(secondPromise).resolves.toBe("second");
    expect(events).toEqual(["first-start", "first-end", "second-start"]);
  });

  test("different keys run concurrently — no cross-key queueing", async () => {
    const { withSerialLock } = await import("../serial-lock");

    const blocking = gate();
    const events: string[] = [];
    const log = vi.fn();

    const slow = withSerialLock("clubs", "Slow", log, async () => {
      events.push("slow-start");
      await blocking.promise;
      return "slow";
    });
    const fast = await withSerialLock("rankings", "Fast", log, async () => {
      events.push("fast-start");
      return "fast";
    });

    // fast finished while slow still holds the OTHER key's lock.
    expect(fast).toBe("fast");
    expect(events).toContain("fast-start");
    blocking.open();
    await expect(slow).resolves.toBe("slow");
  });

  test("a rejection propagates to its own caller only and does not poison the queue", async () => {
    const { withSerialLock } = await import("../serial-lock");
    const log = vi.fn();

    const failing = withSerialLock("k", "Failing", log, async () => {
      throw new Error("rebuild exploded");
    });
    const following = withSerialLock("k", "Following", log, async () => "ok");

    await expect(failing).rejects.toThrow("rebuild exploded");
    await expect(following).resolves.toBe("ok");
  });

  test("three concurrent callers run strictly one at a time, in call order", async () => {
    const { withSerialLock } = await import("../serial-lock");
    const log = vi.fn();
    let inFlight = 0;
    let maxInFlight = 0;
    const order: number[] = [];

    const run = (n: number) =>
      withSerialLock("k", `caller-${n}`, log, async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        order.push(n);
        await new Promise((r) => setTimeout(r, 5));
        inFlight -= 1;
        return n;
      });

    const results = await Promise.all([run(1), run(2), run(3)]);

    expect(results).toEqual([1, 2, 3]);
    expect(order).toEqual([1, 2, 3]);
    expect(maxInFlight).toBe(1);
  });
});

describe("withCoalescedSerialLock — shares one pending rebuild per key", () => {
  test("idle key: runs immediately and returns the result", async () => {
    const { withCoalescedSerialLock } = await import("../serial-lock");
    const log = vi.fn();
    const fn = vi.fn().mockResolvedValue("built");

    await expect(
      withCoalescedSerialLock("k", "Solo", log, fn),
    ).resolves.toBe("built");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("callers during a running rebuild share ONE queued follow-up", async () => {
    const { withCoalescedSerialLock } = await import("../serial-lock");
    const log = vi.fn();
    const firstStarted = gate();
    const blocking = gate();
    let calls = 0;

    const first = withCoalescedSerialLock("k", "First", log, async () => {
      calls += 1;
      firstStarted.open();
      await blocking.promise;
      return `run-${calls}`;
    });
    await firstStarted.promise;

    // Three callers arrive while the first rebuild runs — they must share
    // a single follow-up rebuild, not stack three more.
    const mk = (n: number) =>
      withCoalescedSerialLock("k", `Late-${n}`, log, async () => {
        calls += 1;
        return `run-${calls}`;
      });
    const late = [mk(1), mk(2), mk(3)];

    blocking.open();
    await expect(first).resolves.toBe("run-1");
    const results = await Promise.all(late);
    expect(results).toEqual(["run-2", "run-2", "run-2"]);
    expect(calls).toBe(2);
  });

  test("a caller after everything drained gets a fresh run", async () => {
    const { withCoalescedSerialLock } = await import("../serial-lock");
    const log = vi.fn();
    let calls = 0;
    const fn = async () => {
      calls += 1;
      return calls;
    };

    await withCoalescedSerialLock("k", "A", log, fn);
    await expect(
      withCoalescedSerialLock("k", "B", log, fn),
    ).resolves.toBe(2);
    expect(calls).toBe(2);
  });

  test("shared rebuild rejection reaches every sharer; the key recovers", async () => {
    const { withCoalescedSerialLock } = await import("../serial-lock");
    const log = vi.fn();
    const firstStarted = gate();
    const blocking = gate();

    const first = withCoalescedSerialLock("k", "First", log, async () => {
      firstStarted.open();
      await blocking.promise;
      return "ok";
    });
    await firstStarted.promise;

    const failingShared = async () => {
      throw new Error("shared rebuild exploded");
    };
    const sharerA = withCoalescedSerialLock("k", "A", log, failingShared);
    const sharerB = withCoalescedSerialLock("k", "B", log, failingShared);

    blocking.open();
    await expect(first).resolves.toBe("ok");
    await expect(sharerA).rejects.toThrow("shared rebuild exploded");
    await expect(sharerB).rejects.toThrow("shared rebuild exploded");

    // The failure must not wedge the key.
    await expect(
      withCoalescedSerialLock("k", "After", log, async () => "recovered"),
    ).resolves.toBe("recovered");
  });
});

describe("refresh entry points are serialized", () => {
  // Source-level pins (same style as player-form-banner.test.ts): the two
  // full-table rebuilds must run behind withSerialLock, or concurrent admin
  // triggers race DELETE+INSERT into unique-constraint 500s
  // (RankingEntry_personKey_key / Club slug — seen live 2026-07-26).
  test("refreshRankings body runs under withCoalescedSerialLock", async () => {
    const { readFileSync } = await import("fs");
    const src = readFileSync("src/lib/rankings/refresh-rankings.ts", "utf-8");
    expect(src).toMatch(/withCoalescedSerialLock\(\s*"ranking-refresh"/);
  });

  test("refreshClubs body runs under withCoalescedSerialLock", async () => {
    const { readFileSync } = await import("fs");
    const src = readFileSync("src/lib/clubs/refresh-clubs.ts", "utf-8");
    expect(src).toMatch(/withCoalescedSerialLock\(\s*"club-refresh"/);
  });
});
