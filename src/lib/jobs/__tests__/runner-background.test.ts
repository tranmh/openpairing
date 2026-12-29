import { describe, test, expect, vi, beforeEach } from "vitest";

// startJobInBackground and getBufferedOutput had ZERO tests before this file
// (runner.test.ts only covers the synchronous runJob path).
vi.mock("@/lib/db", () => ({
  db: {
    jobRun: {
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { startJobInBackground, getBufferedOutput, getEmitter } from "../runner";

const mockCreate = vi.mocked(db.jobRun.create);
const mockUpdate = vi.mocked(db.jobRun.update);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  mockCreate.mockResolvedValue({ id: "bg-1" } as never);
  mockUpdate.mockResolvedValue({ id: "bg-1" } as never);
});

describe("startJobInBackground", () => {
  test("resolves with the JobRun id as soon as the row is created, before work() finishes", async () => {
    let resolveWork!: () => void;
    const workGate = new Promise<void>((resolve) => {
      resolveWork = resolve;
    });
    const work = vi.fn(async () => {
      await workGate;
      return {};
    });

    const resultPromise = startJobInBackground({ kind: "DWZ_SYNC", trigger: "MANUAL", work });
    const result = await resultPromise;

    expect(result).toEqual({ id: "bg-1" });
    // work() has been invoked but not yet completed — no SUCCESS write.
    expect(work).toHaveBeenCalledTimes(1);
    expect(mockUpdate).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "SUCCESS" }) }),
    );

    resolveWork();
    await vi.runAllTimersAsync();
  });

  test("still finalizes the row to SUCCESS once background work completes", async () => {
    const work = vi.fn(async () => ({ metadata: { n: 1 } }));
    await startJobInBackground({ kind: "DWZ_SYNC", trigger: "CRON", work });
    await vi.runAllTimersAsync();

    const finalUpdate = mockUpdate.mock.calls.find(
      (c) => (c[0] as { data: { status?: string } }).data.status === "SUCCESS",
    );
    expect(finalUpdate).toBeTruthy();
  });

  test("a rejected background work() does not reject startJobInBackground's own promise", async () => {
    const work = vi.fn(async () => {
      throw new Error("boom");
    });
    // Must not throw / reject — the orchestrator swallows the background
    // failure (it already persisted FAILED + error to the row).
    await expect(
      startJobInBackground({ kind: "DB_BACKUP", trigger: "MANUAL", work }),
    ).resolves.toEqual({ id: "bg-1" });
    await vi.runAllTimersAsync();

    const finalUpdate = mockUpdate.mock.calls.find(
      (c) => (c[0] as { data: { status?: string } }).data.status === "FAILED",
    );
    expect(finalUpdate).toBeTruthy();
  });

  test("an unhandled rejection does not escape the process (caught internally)", async () => {
    const unhandled = vi.fn();
    process.once("unhandledRejection", unhandled);

    const work = vi.fn(async () => {
      throw new Error("kaboom");
    });
    await startJobInBackground({ kind: "DB_BACKUP", trigger: "MANUAL", work });
    await vi.runAllTimersAsync();
    // Flush a microtask turn so a genuine unhandledRejection (if any) would fire.
    await Promise.resolve();

    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe("getBufferedOutput", () => {
  test("returns an empty string for an unknown/not-yet-started jobRunId", () => {
    expect(getBufferedOutput("does-not-exist")).toBe("");
  });

  test("returns the accumulated (timestamped) lines while the background job is still running", async () => {
    let resolveWork!: () => void;
    const workGate = new Promise<void>((resolve) => {
      resolveWork = resolve;
    });
    const work = vi.fn(async (log: (line: string) => void) => {
      log("step one");
      await workGate;
      return {};
    });

    const { id } = await startJobInBackground({ kind: "DWZ_SYNC", trigger: "MANUAL", work });
    expect(getBufferedOutput(id)).toContain("step one");

    resolveWork();
    await vi.runAllTimersAsync();
  });

  test("buffer is cleared after the run reaches a terminal state (mirrors emitter cleanup)", async () => {
    const work = vi.fn(async (log: (line: string) => void) => {
      log("done soon");
      return {};
    });
    const { id } = await startJobInBackground({ kind: "DWZ_SYNC", trigger: "MANUAL", work });
    await vi.runAllTimersAsync();

    expect(getBufferedOutput(id)).toBe("");
    expect(getEmitter(id)).toBeUndefined();
  });
});
