import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Boundary pins for the shared DB-backed limiter. The main suite
// (rate-limit.test.ts) covers the four coarse branches; these tests pin the
// exact comparison directions that H4 mutants survive:
//   - `entry.count >= max` (NOT `>`): the request that finds count === max
//     is the first denied one, so exactly `max` attempts pass per window.
//   - `windowStart + windowMs <= now` (NOT `<`): a window is over the
//     instant its full duration has elapsed.
// Plus resetRateLimit, which had no test at all.

const mockFindUnique = vi.fn();
const mockUpsert = vi.fn();
const mockUpdate = vi.fn();
const mockDeleteMany = vi.fn();
// Finding 99: the count is one atomic `INSERT … ON CONFLICT … RETURNING`
// ($queryRaw); a returned row = the attempt was counted.
const mockQueryRaw = vi.fn();
/** The bound values of the atomic statement: [id, key, now, cutoff, cutoff, now, cutoff, max]. */
const rawValues = (call = 0) => mockQueryRaw.mock.calls[call]?.slice(1) ?? [];

vi.mock("@/lib/db", () => ({
  db: {
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
    rateLimitEntry: {
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      upsert: (...args: unknown[]) => mockUpsert(...args),
      update: (...args: unknown[]) => mockUpdate(...args),
      deleteMany: (...args: unknown[]) => mockDeleteMany(...args),
    },
  },
}));

const T0 = new Date("2026-07-07T12:00:00.000Z").getTime();
const WINDOW_MS = 15 * 60_000;
const KEY = "login:1.2.3.4:a@b.com";

beforeEach(() => {
  vi.clearAllMocks();
  mockQueryRaw.mockResolvedValue([{ count: 1 }]);
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("consumeRateLimit — exact threshold", () => {
  it("allows the attempt that finds count === max - 1 (the max-th attempt) and increments to max", async () => {
    mockFindUnique.mockResolvedValue({
      key: KEY,
      count: 9,
      windowStart: new Date(T0 - 60_000),
    });
    const { consumeRateLimit } = await import("../rate-limit");

    const r = await consumeRateLimit(KEY, 10, WINDOW_MS);
    expect(r).toEqual({ allowed: true, retryAfterMs: 0 });
    // One atomic statement counts it (finding 99), bound to this key and max.
    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
    expect(rawValues()[1]).toBe(KEY);
    expect(rawValues()[7]).toBe(10);
  });

  it("denies the attempt that finds count === max (>= not >): exactly max attempts pass per window", async () => {
    mockFindUnique.mockResolvedValue({
      key: KEY,
      count: 10,
      windowStart: new Date(T0 - 60_000),
    });
    const { consumeRateLimit } = await import("../rate-limit");

    const r = await consumeRateLimit(KEY, 10, WINDOW_MS);
    expect(r.allowed).toBe(false);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(mockQueryRaw).not.toHaveBeenCalled();
  });

  it("max = 1 allows exactly one attempt (second one denied while the window lives)", async () => {
    const { consumeRateLimit } = await import("../rate-limit");

    mockFindUnique.mockResolvedValueOnce(null);
    const first = await consumeRateLimit(KEY, 1, WINDOW_MS);
    expect(first.allowed).toBe(true);

    mockFindUnique.mockResolvedValueOnce({
      key: KEY,
      count: 1,
      windowStart: new Date(T0),
    });
    const second = await consumeRateLimit(KEY, 1, WINDOW_MS);
    expect(second.allowed).toBe(false);
  });

  it("reports the exact retryAfterMs remaining in the window", async () => {
    // Window started 5 minutes ago → 10 minutes remain.
    mockFindUnique.mockResolvedValue({
      key: KEY,
      count: 10,
      windowStart: new Date(T0 - 5 * 60_000),
    });
    const { consumeRateLimit } = await import("../rate-limit");

    const r = await consumeRateLimit(KEY, 10, WINDOW_MS);
    expect(r).toEqual({ allowed: false, retryAfterMs: 10 * 60_000 });
  });
});

describe("consumeRateLimit — exact window boundary (<= not <)", () => {
  it("still denies 1 ms before the window elapses", async () => {
    mockFindUnique.mockResolvedValue({
      key: KEY,
      count: 10,
      windowStart: new Date(T0 - WINDOW_MS + 1),
    });
    const { consumeRateLimit } = await import("../rate-limit");

    const r = await consumeRateLimit(KEY, 10, WINDOW_MS);
    expect(r).toEqual({ allowed: false, retryAfterMs: 1 });
  });

  it("resets the instant the full window has elapsed (windowStart + windowMs === now)", async () => {
    mockFindUnique.mockResolvedValue({
      key: KEY,
      count: 10,
      windowStart: new Date(T0 - WINDOW_MS),
    });
    const { consumeRateLimit } = await import("../rate-limit");

    const r = await consumeRateLimit(KEY, 10, WINDOW_MS);
    expect(r).toEqual({ allowed: true, retryAfterMs: 0 });
    // Fresh window: the statement restarts it at now (window over = windowStart <= now - windowMs).
    expect(rawValues()[2]).toBe(new Date(T0).toISOString());
    expect(rawValues()[3]).toBe(new Date(T0 - WINDOW_MS).toISOString());
  });
});

describe("resetRateLimit", () => {
  it("deletes exactly the entry for the given key (successful-login amnesty)", async () => {
    mockDeleteMany.mockResolvedValue({ count: 1 });
    const { resetRateLimit } = await import("../rate-limit");

    await resetRateLimit(KEY);
    expect(mockDeleteMany).toHaveBeenCalledTimes(1);
    expect(mockDeleteMany).toHaveBeenCalledWith({ where: { key: KEY } });
  });
});
