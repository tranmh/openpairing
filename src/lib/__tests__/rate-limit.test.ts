import { describe, it, expect, vi, beforeEach } from "vitest";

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

beforeEach(() => {
  vi.clearAllMocks();
  mockQueryRaw.mockResolvedValue([{ count: 1 }]);
});

describe("consumeRateLimit", () => {
  it("allows the first request and creates a new window", async () => {
    mockFindUnique.mockResolvedValue(null);
    const { consumeRateLimit } = await import("../rate-limit");

    const r = await consumeRateLimit("login:1.2.3.4:a@b.com", 10, 15 * 60_000);
    expect(r.allowed).toBe(true);
    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
    expect(rawValues()[1]).toBe("login:1.2.3.4:a@b.com");
    expect(rawValues()[7]).toBe(10);
  });

  it("allows when count < max within the same window", async () => {
    mockFindUnique.mockResolvedValue({
      key: "login:1.2.3.4:a@b.com",
      count: 4,
      windowStart: new Date(),
    });
    const { consumeRateLimit } = await import("../rate-limit");

    const r = await consumeRateLimit("login:1.2.3.4:a@b.com", 10, 15 * 60_000);
    expect(r.allowed).toBe(true);
    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
  });

  it("blocks when count >= max within the same window", async () => {
    mockFindUnique.mockResolvedValue({
      key: "login:1.2.3.4:a@b.com",
      count: 10,
      windowStart: new Date(),
    });
    const { consumeRateLimit } = await import("../rate-limit");

    const r = await consumeRateLimit("login:1.2.3.4:a@b.com", 10, 15 * 60_000);
    expect(r.allowed).toBe(false);
    expect(r.retryAfterMs).toBeGreaterThan(0);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockQueryRaw).not.toHaveBeenCalled();
  });

  it("a row the statement finds at max (another request counted first) is refused with the window's rest", async () => {
    const start = new Date(Date.now() - 60_000);
    mockFindUnique.mockResolvedValueOnce({ key: "k", count: 9, windowStart: start }).mockResolvedValueOnce({ key: "k", count: 10, windowStart: start });
    mockQueryRaw.mockResolvedValueOnce([]);
    const { consumeRateLimit } = await import("../rate-limit");

    const r = await consumeRateLimit("k", 10, 15 * 60_000);
    expect(r.allowed).toBe(false);
    expect(r.retryAfterMs).toBeGreaterThan(13 * 60_000);
    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
  });

  it("a row deleted between the read and the count is a fresh window (no P2025)", async () => {
    mockFindUnique.mockResolvedValue({ key: "k", count: 4, windowStart: new Date() });
    mockQueryRaw.mockResolvedValueOnce([{ count: 1 }]); // the INSERT branch ran
    const { consumeRateLimit } = await import("../rate-limit");

    expect(await consumeRateLimit("k", 10, 15 * 60_000)).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("resets the window when the prior windowStart is older than windowMs", async () => {
    mockFindUnique.mockResolvedValue({
      key: "login:1.2.3.4:a@b.com",
      count: 99, // doesn't matter — window has elapsed
      windowStart: new Date(Date.now() - 30 * 60_000), // 30 min ago
    });
    const { consumeRateLimit } = await import("../rate-limit");

    const r = await consumeRateLimit("login:1.2.3.4:a@b.com", 10, 15 * 60_000);
    expect(r.allowed).toBe(true);
    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
    // The statement restarts the window: cutoff = now - windowMs.
    expect(Date.parse(rawValues()[2] as string) - Date.parse(rawValues()[3] as string)).toBe(15 * 60_000);
  });
});
