import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    errorNotification: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { computeFingerprint, shouldSend } from "../dedup";

const mockFind = vi.mocked(db.errorNotification.findUnique);
const mockCreate = vi.mocked(db.errorNotification.create);
const mockUpdate = vi.mocked(db.errorNotification.update);

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ADMIN_NOTIFICATION_DEDUP_MINUTES = "60";
});

describe("computeFingerprint", () => {
  test("is stable for same inputs", () => {
    const a = computeFingerprint("HTTP_5XX", "GET /foo");
    const b = computeFingerprint("HTTP_5XX", "GET /foo");
    expect(a).toBe(b);
  });

  test("changes when category differs", () => {
    const a = computeFingerprint("HTTP_5XX", "GET /foo");
    const b = computeFingerprint("HTTP_4XX", "GET /foo");
    expect(a).not.toBe(b);
  });

  test("changes when key differs", () => {
    const a = computeFingerprint("HTTP_5XX", "GET /foo");
    const b = computeFingerprint("HTTP_5XX", "GET /bar");
    expect(a).not.toBe(b);
  });
});

describe("shouldSend", () => {
  test("creates and returns send=true when fingerprint is new", async () => {
    mockFind.mockResolvedValue(null);
    mockCreate.mockResolvedValue({} as never);

    const decision = await shouldSend("fp-1", {
      category: "HTTP_5XX",
      subject: "boom",
    });

    expect(decision).toEqual({ send: true, count: 1 });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("suppresses + bumps counters when within dedup window", async () => {
    const recent = new Date(Date.now() - 5 * 60 * 1000); // 5 min ago
    mockFind.mockResolvedValue({
      lastNotifiedAt: recent,
      count: 3,
    } as never);
    mockUpdate.mockResolvedValue({ count: 4 } as never);

    const decision = await shouldSend("fp-1", {
      category: "HTTP_5XX",
      subject: "boom",
    });

    expect(decision).toEqual({ send: false, count: 4 });
    const call = mockUpdate.mock.calls[0][0];
    expect(call.data).toMatchObject({
      pendingCount: { increment: 1 },
      count: { increment: 1 },
    });
    // critical: lastNotifiedAt must NOT advance during suppression
    expect((call.data as Record<string, unknown>).lastNotifiedAt).toBeUndefined();
  });

  test("re-sends after the dedup window elapses", async () => {
    const old = new Date(Date.now() - 90 * 60 * 1000); // 90 min ago, window 60
    mockFind.mockResolvedValue({
      lastNotifiedAt: old,
      count: 2,
    } as never);
    mockUpdate.mockResolvedValue({ count: 3 } as never);

    const decision = await shouldSend("fp-1", {
      category: "HTTP_5XX",
      subject: "boom",
    });

    expect(decision).toEqual({ send: true, count: 3 });
    const call = mockUpdate.mock.calls[0][0];
    // Resets the notification clock — pendingCount stays at its current value, NOT incremented.
    expect((call.data as Record<string, unknown>).lastNotifiedAt).toBeInstanceOf(Date);
    expect((call.data as Record<string, unknown>).pendingCount).toBeUndefined();
  });

  test("respects ADMIN_NOTIFICATION_DEDUP_MINUTES env var", async () => {
    process.env.ADMIN_NOTIFICATION_DEDUP_MINUTES = "1";
    const twoMinAgo = new Date(Date.now() - 2 * 60 * 1000);
    mockFind.mockResolvedValue({
      lastNotifiedAt: twoMinAgo,
      count: 1,
    } as never);
    mockUpdate.mockResolvedValue({ count: 2 } as never);

    const decision = await shouldSend("fp-1", { category: "HTTP_5XX", subject: "x" });

    // 2 min ago > 1 min window → re-send allowed
    expect(decision.send).toBe(true);
  });

  test("boundary: lastNotifiedAt exactly at the cutoff is treated as elapsed, not suppressed", async () => {
    // Pins the `existing.lastNotifiedAt > cutoff` strict inequality: a `>=`
    // mutant would suppress here instead of resending. All prior tests used
    // timestamps clearly inside (5 min) or clearly outside (90 min) the 60-min
    // window, so this exact-equality boundary was unexercised.
    vi.useFakeTimers();
    try {
      const fixedNow = new Date("2026-01-01T12:00:00.000Z");
      vi.setSystemTime(fixedNow);
      const exactCutoff = new Date(fixedNow.getTime() - 60 * 60 * 1000); // dedup window is 60 min
      mockFind.mockResolvedValue({ lastNotifiedAt: exactCutoff, count: 5 } as never);
      mockUpdate.mockResolvedValue({ count: 6 } as never);

      const decision = await shouldSend("fp-boundary", { category: "HTTP_5XX", subject: "x" });

      expect(decision).toEqual({ send: true, count: 6 });
      const call = mockUpdate.mock.calls[0][0];
      expect((call.data as Record<string, unknown>).lastNotifiedAt).toEqual(fixedNow);
    } finally {
      vi.useRealTimers();
    }
  });

  test("recovers from a race: create() loses to a concurrent insert", async () => {
    // Two callers race in: both saw findUnique → null. Caller A wins create();
    // caller B's create() throws P2002. Caller B must NOT bubble that error;
    // it must fall back to the suppression update path.
    mockFind.mockResolvedValueOnce(null);
    const p2002 = Object.assign(new Error("Unique constraint failed"), {
      code: "P2002",
    });
    mockCreate.mockRejectedValueOnce(p2002);
    mockUpdate.mockResolvedValueOnce({ count: 2 } as never);

    const decision = await shouldSend("fp-race", {
      category: "HTTP_5XX",
      subject: "boom",
    });

    expect(decision).toEqual({ send: false, count: 2 });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    // The recovery update must increment pendingCount — caller B's event should
    // be visible in the daily digest, not silently dropped.
    const call = mockUpdate.mock.calls[0][0];
    expect(call.data).toMatchObject({
      pendingCount: { increment: 1 },
      count: { increment: 1 },
    });
  });

  test("non-P2002 errors from create() still propagate", async () => {
    mockFind.mockResolvedValueOnce(null);
    mockCreate.mockRejectedValueOnce(new Error("connection refused"));

    await expect(
      shouldSend("fp-x", { category: "HTTP_5XX", subject: "x" }),
    ).rejects.toThrow("connection refused");
  });
});
