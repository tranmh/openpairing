import { describe, test, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  db: {
    jobRun: {
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { db } from "@/lib/db";
import { runJob, getEmitter } from "../runner";

const mockCreate = vi.mocked(db.jobRun.create);
const mockUpdate = vi.mocked(db.jobRun.update);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  mockCreate.mockResolvedValue({ id: "run-1" } as never);
  mockUpdate.mockResolvedValue({ id: "run-1" } as never);
});

describe("runJob", () => {
  test("creates a JobRun row with status RUNNING and the supplied trigger/triggeredBy", async () => {
    const work = vi.fn(async () => ({}));
    await runJob({ kind: "DWZ_SYNC", trigger: "MANUAL", triggeredById: "user-7", work });

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: "DWZ_SYNC",
          trigger: "MANUAL",
          status: "RUNNING",
          triggeredById: "user-7",
        }),
      }),
    );
  });

  test("on success: status SUCCESS, finishedAt set, metadata stored", async () => {
    const work = vi.fn(async () => ({ metadata: { playerCount: 42 } }));
    await runJob({ kind: "DWZ_SYNC", trigger: "CRON", work });
    await vi.runAllTimersAsync();

    const finalUpdate = mockUpdate.mock.calls.find(
      (c) => (c[0] as { data: { status?: string } }).data.status === "SUCCESS",
    );
    expect(finalUpdate).toBeTruthy();
    expect(finalUpdate![0]).toMatchObject({
      where: { id: "run-1" },
      data: expect.objectContaining({
        status: "SUCCESS",
        finishedAt: expect.any(Date),
        metadata: { playerCount: 42 },
      }),
    });
  });

  test("on throw: status FAILED, error captured, output includes the message", async () => {
    const work = vi.fn(async (log: (line: string) => void) => {
      log("about to crash");
      throw new Error("boom");
    });

    await expect(
      runJob({ kind: "DB_BACKUP", trigger: "MANUAL", triggeredById: "u1", work }),
    ).rejects.toThrow("boom");
    await vi.runAllTimersAsync();

    const finalUpdate = mockUpdate.mock.calls.find(
      (c) => (c[0] as { data: { status?: string } }).data.status === "FAILED",
    );
    expect(finalUpdate).toBeTruthy();
    expect(finalUpdate![0]).toMatchObject({
      where: { id: "run-1" },
      data: expect.objectContaining({
        status: "FAILED",
        error: "boom",
      }),
    });
    const finalOutput = (finalUpdate![0] as { data: { output?: string } }).data.output;
    expect(finalOutput).toContain("about to crash");
  });

  test("log() lines are forwarded to the EventEmitter for SSE in the same format as the persisted output", async () => {
    const lines: string[] = [];
    const work = async (log: (line: string) => void) => {
      const emitter = getEmitter("run-1")!;
      emitter.on("line", (line: string) => lines.push(line));
      log("first");
      log("second");
      return {};
    };
    await runJob({ kind: "DWZ_SYNC", trigger: "MANUAL", triggeredById: "u1", work });
    await vi.runAllTimersAsync();

    // Two lines, in order, each with a leading ISO timestamp prefix matching
    // the format that lands in JobRun.output. Without this contract the live
    // tail and the persisted blob render in different formats and the row
    // visually snaps when SSE 'end' fires.
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\[\d{4}-\d{2}-\d{2}T[^\]]+\] first$/);
    expect(lines[1]).toMatch(/^\[\d{4}-\d{2}-\d{2}T[^\]]+\] second$/);
  });

  test("flush is debounced: many log calls in quick succession produce few DB writes", async () => {
    const work = async (log: (line: string) => void) => {
      for (let i = 0; i < 50; i++) log(`line ${i}`);
      return {};
    };
    await runJob({ kind: "DWZ_SYNC", trigger: "MANUAL", triggeredById: "u1", work });
    await vi.runAllTimersAsync();

    // Far fewer DB writes than log() calls; the final terminal update plus
    // at most a couple of debounced flushes is expected.
    expect(mockUpdate.mock.calls.length).toBeLessThan(50);
  });

  test("emitter is removed after a terminal status (next listener attaches to a fresh one)", async () => {
    const work = async () => ({});
    await runJob({ kind: "DWZ_SYNC", trigger: "MANUAL", triggeredById: "u1", work });
    await vi.runAllTimersAsync();

    expect(getEmitter("run-1")).toBeUndefined();
  });

  test("output is appended in order, not overwritten", async () => {
    const work = async (log: (line: string) => void) => {
      log("alpha");
      log("beta");
      log("gamma");
      return {};
    };
    await runJob({ kind: "DWZ_SYNC", trigger: "MANUAL", triggeredById: "u1", work });
    await vi.runAllTimersAsync();

    const finalUpdate = mockUpdate.mock.calls.find(
      (c) => (c[0] as { data: { status?: string } }).data.status === "SUCCESS",
    );
    const out = (finalUpdate![0] as { data: { output?: string } }).data.output ?? "";
    const aIdx = out.indexOf("alpha");
    const bIdx = out.indexOf("beta");
    const gIdx = out.indexOf("gamma");
    expect(aIdx).toBeGreaterThan(-1);
    expect(bIdx).toBeGreaterThan(aIdx);
    expect(gIdx).toBeGreaterThan(bIdx);
  });
});
