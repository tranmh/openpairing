/**
 * Finding 13 (docs/plans/offline-single-binary.md): the offline rating-list
 * bulk load runs `pg.transaction(...)` on the PGlite instance beside Prisma.
 *
 * Why it is safe, from the sources (PGlite 0.6.3, pglite-prisma-adapter
 * 0.6.x): the adapter opens every Prisma interactive transaction with
 * `pglite.transaction()` and keeps it open until Prisma commits or rolls back
 * (`startTransactionInner`); `transaction()`, `query()` and `exec()` all take
 * PGlite's one transaction mutex (`_runExclusiveTransaction`). So the bulk
 * load and a Prisma transaction exclude each other: whichever comes second
 * waits for the first to end, and never runs inside it.
 *
 * This test proves it on a real Prisma client over a real PGlite, in both
 * orders, with a rollback on either side.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BulkRatingEntry } from "@/lib/rating-lists/bulk-insert";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-offline-bulk-tx-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);
vi.stubEnv("DATABASE_URL", "");

const { db } = await import("@/lib/db");
const { bulkInsertRatingEntries } = await import("@/lib/rating-lists/bulk-insert");
const { getOfflinePGlite } = await import("../prisma-adapter");

/**
 * Yields (microtasks only: the load's WASM work blocks timers) until the bulk
 * load holds PGlite's transaction, so what follows starts while it is open.
 */
async function untilBulkHoldsTheSession(): Promise<void> {
  const pg = await getOfflinePGlite();
  for (let i = 0; i < 10_000 && !pg.isInTransaction(); i++) await Promise.resolve();
  expect(pg.isInTransaction()).toBe(true);
}

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function entries(listId: string, n: number, prefix: string): BulkRatingEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    ratingListId: listId,
    name: `${prefix} ${i}`,
    title: null,
    rating: 1500,
    fideId: `${prefix}-${i}`,
    nationalId: null,
    birthDate: null,
    federation: "GER",
    sex: "M",
    club: null,
    kFactor: null,
    pkz: null,
    dwzIndex: null,
    membershipActive: null,
  }));
}

const entryCount = (listId: string) => db.ratingListEntry.count({ where: { ratingListId: listId } });
class Rollback extends Error {}

describe("offline bulk load beside a Prisma interactive transaction (finding 13)", () => {
  beforeAll(async () => {
    await db.ratingList.create({ data: { id: "rl-bulk", type: "FIDE_STANDARD" } });
  }, 120_000);

  it("a bulk load started while a Prisma transaction is open waits for it; the Prisma rollback leaves the load intact", async () => {
    let txOpen = false;
    let bulkDoneWhileTxOpen = false;
    let bulk: Promise<void> | undefined;
    const tx = db
      .$transaction(async (t) => {
        txOpen = true;
        await t.ratingList.create({ data: { id: "rl-rolled-back", type: "DWZ" } });
        bulk = bulkInsertRatingEntries(entries("rl-bulk", 50, "a")).then(() => {
          if (txOpen) bulkDoneWhileTxOpen = true;
        });
        await sleep(400);
        txOpen = false;
        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
      });
    await tx;
    await bulk;
    expect(bulkDoneWhileTxOpen).toBe(false);
    // Had the load run inside the Prisma transaction, the rollback would have taken its rows along.
    expect(await entryCount("rl-bulk")).toBe(50);
    await expect(db.ratingList.count({ where: { id: "rl-rolled-back" } })).resolves.toBe(0);
  }, 60_000);

  it("a bulk load started while a Prisma transaction is open is not committed by it either", async () => {
    // The load fails (unknown list: foreign key) after the Prisma transaction commits;
    // none of its rows may come along with the Prisma commit.
    const order: string[] = [];
    let bulk: Promise<unknown> | undefined;
    await db.$transaction(async (t) => {
      await t.ratingList.create({ data: { id: "rl-committed", type: "DWZ" } });
      bulk = bulkInsertRatingEntries(entries("rl-missing", 20, "b")).then(
        () => order.push("bulk ok"),
        () => order.push("bulk failed"),
      );
      await sleep(200);
      order.push("prisma commit");
    });
    await bulk;
    expect(order).toEqual(["prisma commit", "bulk failed"]);
    await expect(db.ratingList.count({ where: { id: "rl-committed" } })).resolves.toBe(1);
    await expect(entryCount("rl-missing")).resolves.toBe(0);
  }, 60_000);

  it("a Prisma transaction started during a bulk load waits for it; the load's rollback does not touch the Prisma write", async () => {
    const order: string[] = [];
    // Large enough to hold the session for a while; fails at the INSERT (no such list) and rolls back.
    const bulk = bulkInsertRatingEntries(entries("rl-missing", 60_000, "c")).then(
      () => order.push("bulk ok"),
      () => order.push("bulk rolled back"),
    );
    await untilBulkHoldsTheSession();
    order.push("prisma tx requested");
    const prisma = db.$transaction(async (t) => {
      order.push("prisma tx started");
      await t.ratingList.create({ data: { id: "rl-after-bulk", type: "DWZ" } });
    });
    await Promise.all([bulk, prisma]);
    expect(order).toEqual(["prisma tx requested", "bulk rolled back", "prisma tx started"]);
    await expect(db.ratingList.count({ where: { id: "rl-after-bulk" } })).resolves.toBe(1);
    await expect(entryCount("rl-missing")).resolves.toBe(0);
  }, 120_000);

  it("a Prisma transaction started during a bulk load waits for it; its own rollback does not undo the load", async () => {
    const order: string[] = [];
    // (The load's promise settles after its CHECKPOINT, which may come after
    // the Prisma transaction: what the transaction sees is the proof.)
    const bulk = bulkInsertRatingEntries(entries("rl-bulk", 60_000, "d"));
    await untilBulkHoldsTheSession();
    order.push("prisma tx requested");
    let seenByPrisma = -1;
    const prisma = db
      .$transaction(async (t) => {
        order.push("prisma tx started");
        // The load committed before this transaction began: all of it visible.
        seenByPrisma = await t.ratingListEntry.count({ where: { ratingListId: "rl-bulk" } });
        await t.ratingList.create({ data: { id: "rl-rolled-back-2", type: "DWZ" } });
        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
        order.push("prisma rolled back");
      });
    await Promise.all([bulk, prisma]);
    expect(order).toEqual(["prisma tx requested", "prisma tx started", "prisma rolled back"]);
    expect(seenByPrisma).toBe(50 + 60_000);
    expect(await entryCount("rl-bulk")).toBe(50 + 60_000);
    await expect(db.ratingList.count({ where: { id: "rl-rolled-back-2" } })).resolves.toBe(0);
  }, 120_000);
});
