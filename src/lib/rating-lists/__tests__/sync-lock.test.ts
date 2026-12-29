import { describe, test, expect, vi, beforeEach } from "vitest";

// The cross-process DB lease is exercised by its own integration suite
// (sync-lease.integration.test.ts); here it is pass-through so the in-process
// FIFO semantics stay testable without a database.
vi.mock("../sync-lease", () => ({
  withSyncLease: (
    _label: string,
    _log: (line: string) => void,
    fn: () => Promise<unknown>,
  ) => fn(),
}));

beforeEach(async () => {
  vi.resetModules();
});

describe("withRatingListSyncLock — serializes via FIFO queue, never silently skips", () => {
  test("runs fn and returns its result when nothing is in-flight", async () => {
    const { withRatingListSyncLock } = await import("../sync-lock");
    const fn = vi.fn().mockResolvedValue("payload");
    const log = vi.fn();

    const result = await withRatingListSyncLock("Test", log, fn);

    expect(result).toBe("payload");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("a second concurrent call waits for the first, then runs (no silent skip)", async () => {
    const { withRatingListSyncLock } = await import("../sync-lock");

    let resolveFirstStarted!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      resolveFirstStarted = resolve;
    });
    let resolveBlocking!: () => void;
    const blocking = new Promise<void>((resolve) => {
      resolveBlocking = resolve;
    });

    const events: string[] = [];
    const log = vi.fn();
    const firstFn = vi.fn(async () => {
      events.push("first-start");
      resolveFirstStarted();
      await blocking;
      events.push("first-end");
      return "first";
    });
    const secondFn = vi.fn(async () => {
      events.push("second-start");
      return "second";
    });

    const firstPromise = withRatingListSyncLock("DWZ", log, firstFn);
    await firstStarted; // ensure first has the lock

    const secondPromise = withRatingListSyncLock("FIDE", log, secondFn);

    // Second must NOT have run yet — it is queued behind DWZ.
    await Promise.resolve();
    await Promise.resolve();
    expect(secondFn).not.toHaveBeenCalled();

    // Operator audit trail: queued callers must announce that they are waiting.
    expect(log).toHaveBeenCalledWith(expect.stringContaining("FIDE"));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("DWZ"));

    // Release first; second must run after, with its own result.
    resolveBlocking();
    const [firstResult, secondResult] = await Promise.all([
      firstPromise,
      secondPromise,
    ]);

    expect(firstResult).toBe("first");
    expect(secondResult).toBe("second");
    expect(events).toEqual(["first-start", "first-end", "second-start"]);
  });

  test("preserves FIFO order across three concurrent callers", async () => {
    const { withRatingListSyncLock } = await import("../sync-lock");

    let releaseA!: () => void;
    const blockA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });

    const order: string[] = [];
    const log = vi.fn();

    const a = withRatingListSyncLock("A", log, async () => {
      order.push("A-start");
      await blockA;
      order.push("A-end");
      return "a";
    });
    // Yield so A is in flight before B and C enter.
    await Promise.resolve();

    const b = withRatingListSyncLock("B", log, async () => {
      order.push("B");
      return "b";
    });
    const c = withRatingListSyncLock("C", log, async () => {
      order.push("C");
      return "c";
    });

    // Nothing else has run yet; A is still blocked.
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(["A-start"]);

    releaseA();
    await expect(Promise.all([a, b, c])).resolves.toEqual(["a", "b", "c"]);
    expect(order).toEqual(["A-start", "A-end", "B", "C"]);
  });

  test("releases the lock after success so the next call can acquire", async () => {
    const { withRatingListSyncLock } = await import("../sync-lock");
    const log = vi.fn();

    const a = await withRatingListSyncLock("A", log, async () => "a");
    const b = await withRatingListSyncLock("B", log, async () => "b");

    expect(a).toBe("a");
    expect(b).toBe("b");
  });

  test("releases the lock after the inner fn throws (lock not poisoned)", async () => {
    const { withRatingListSyncLock } = await import("../sync-lock");
    const log = vi.fn();

    await expect(
      withRatingListSyncLock("A", log, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    // Following call must succeed — the throw must not strand the lock.
    const next = await withRatingListSyncLock("B", log, async () => "ok");
    expect(next).toBe("ok");
  });

  test("queued caller runs even if the predecessor throws", async () => {
    const { withRatingListSyncLock } = await import("../sync-lock");
    const log = vi.fn();

    let releaseA!: () => void;
    const blockA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });

    const failing = withRatingListSyncLock("A", log, async () => {
      await blockA;
      throw new Error("a-failed");
    });
    await Promise.resolve();

    const next = withRatingListSyncLock("B", log, async () => "b-ok");

    releaseA();
    await expect(failing).rejects.toThrow("a-failed");
    await expect(next).resolves.toBe("b-ok");
  });

  test("propagates the original error from the inner fn (no swallow, no wrap)", async () => {
    const { withRatingListSyncLock } = await import("../sync-lock");
    const original = new Error("original");
    await expect(
      withRatingListSyncLock("A", vi.fn(), async () => {
        throw original;
      }),
    ).rejects.toBe(original);
  });

  test("sequential second call (after first finishes) does NOT log 'queued'", async () => {
    // Audit-log noise check: only callers that actually have to wait should
    // emit the "queued" line. If we log it every time, operators will start
    // ignoring it.
    const { withRatingListSyncLock } = await import("../sync-lock");

    const firstLog = vi.fn();
    await withRatingListSyncLock("A", firstLog, async () => "a");

    const secondLog = vi.fn();
    await withRatingListSyncLock("B", secondLog, async () => "b");

    const queuedLines = secondLog.mock.calls
      .map((c) => String(c[0]))
      .filter((line) => /queued|waiting|in progress/i.test(line));
    expect(queuedLines).toEqual([]);
  });
});
