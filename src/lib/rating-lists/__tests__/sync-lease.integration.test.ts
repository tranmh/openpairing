import "dotenv/config";
import { describe, test, expect, beforeEach, afterAll } from "vitest";
import { withSyncLease } from "../sync-lease";
import { db } from "@/lib/db";

// Hits the local Postgres. Verifies the cross-process CAS lease that keeps a
// one-shot import script (its own Node process) from running concurrently
// with the app's sync crons: acquire/release, contention-wait, and takeover
// of an expired (crashed-holder) lease.
//
// The lease row is a single fixed id ("rating-list-sync"), so this suite must
// not run concurrently with a real sync against the same dev DB — it cleans
// the row before each test and restores nothing (the row is ephemeral by
// design).

const haveDb = Boolean(process.env.DATABASE_URL);
const LEASE_ID = "rating-list-sync";

const logs: string[] = [];
const log = (line: string) => logs.push(line);

describe.runIf(haveDb)("withSyncLease", () => {
  beforeEach(async () => {
    logs.length = 0;
    await db.syncLease.deleteMany({ where: { id: LEASE_ID } });
  });

  afterAll(async () => {
    await db.syncLease.deleteMany({ where: { id: LEASE_ID } });
  });

  test("acquires a free lease, runs fn, and releases it", async () => {
    const result = await withSyncLease("T1", log, async () => {
      const row = await db.syncLease.findUnique({ where: { id: LEASE_ID } });
      expect(row).not.toBeNull();
      expect(row!.holder).toContain("T1");
      expect(row!.expiresAt.getTime()).toBeGreaterThan(Date.now());
      return "payload";
    });
    expect(result).toBe("payload");
    expect(await db.syncLease.findUnique({ where: { id: LEASE_ID } })).toBeNull();
  });

  test("releases the lease even when fn throws", async () => {
    await expect(
      withSyncLease("T2", log, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await db.syncLease.findUnique({ where: { id: LEASE_ID } })).toBeNull();
  });

  test("a second process-like caller waits until the holder releases", async () => {
    const events: string[] = [];
    let releaseFirst!: () => void;
    const firstBlocked = new Promise<void>((r) => (releaseFirst = r));
    let firstStarted!: () => void;
    const firstRunning = new Promise<void>((r) => (firstStarted = r));

    const first = withSyncLease("HOLDER", log, async () => {
      events.push("first-start");
      firstStarted();
      await firstBlocked;
      events.push("first-end");
    });

    await firstRunning;
    const second = withSyncLease(
      "WAITER",
      log,
      async () => {
        events.push("second-start");
      },
      { pollMs: 50 },
    );

    // Give the waiter time to poll a few times — it must NOT get in.
    await new Promise((r) => setTimeout(r, 300));
    expect(events).toEqual(["first-start"]);
    expect(logs.some((l) => l.includes("held by") && l.includes("HOLDER"))).toBe(
      true,
    );

    releaseFirst();
    await Promise.all([first, second]);
    expect(events).toEqual(["first-start", "first-end", "second-start"]);
  });

  test("takes over an expired lease from a crashed holder", async () => {
    await db.syncLease.create({
      data: {
        id: LEASE_ID,
        holder: "dead-process",
        acquiredAt: new Date(Date.now() - 10 * 60 * 1000),
        expiresAt: new Date(Date.now() - 5 * 60 * 1000),
      },
    });

    const result = await withSyncLease(
      "TAKEOVER",
      log,
      async () => {
        const row = await db.syncLease.findUnique({ where: { id: LEASE_ID } });
        expect(row!.holder).toContain("TAKEOVER");
        return "stole-it";
      },
      { pollMs: 50 },
    );
    expect(result).toBe("stole-it");
  });

  test("a live (unexpired) foreign lease is respected, not stolen", async () => {
    await db.syncLease.create({
      data: {
        id: LEASE_ID,
        holder: "other-process",
        acquiredAt: new Date(),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    let ran = false;
    const attempt = withSyncLease(
      "INTRUDER",
      log,
      async () => {
        ran = true;
      },
      { pollMs: 50 },
    );

    await new Promise((r) => setTimeout(r, 300));
    expect(ran).toBe(false);

    // Simulate the other process finishing.
    await db.syncLease.deleteMany({ where: { id: LEASE_ID } });
    await attempt;
    expect(ran).toBe(true);
  });

  test("heartbeat keeps a long-running holder's lease alive", async () => {
    await withSyncLease(
      "LONGRUN",
      log,
      async () => {
        const before = (await db.syncLease.findUnique({
          where: { id: LEASE_ID },
        }))!.expiresAt;
        // Outlive the TTL; the heartbeat must have renewed by then.
        await new Promise((r) => setTimeout(r, 700));
        const after = (await db.syncLease.findUnique({
          where: { id: LEASE_ID },
        }))!.expiresAt;
        expect(after.getTime()).toBeGreaterThan(before.getTime());
      },
      { ttlMs: 500, heartbeatMs: 100, pollMs: 50 },
    );
  });
});
