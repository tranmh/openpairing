/**
 * The offline client on a real Prisma client over PGlite (one session), in a
 * throwaway data directory with every migration applied:
 * - a query on the global client inside a transaction throws at once (it
 *   would otherwise wait for itself until the transaction's timeout);
 * - a writer queued behind a long transaction outwaits it (raised maxWait),
 *   where the unwrapped client gives up after its maxWait;
 * - the pairing editor's name read (finding 3) passes inside the transaction
 *   when handed `tx`, and is caught when it would use the global `db`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-offline-client-"));
vi.stubEnv("OPENPAIRING_PROFILE", "offline");
vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);

const { db } = await import("@/lib/db");
const { PrismaClient } = await import("@/generated/prisma/client");
const { QueryInsideTransactionError, offlineAdapterFactory } = await import("../client");
const { startedOnlineGamesBlock, lockedGamesTouchedBlock } = await import("@/lib/pairing/manual-edit-reads");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterAll(async () => {
  await db.$disconnect();
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("offline client on PGlite", () => {
  it("connects through the profile's adapter with the migrations applied", async () => {
    await expect(db.user.count()).resolves.toBe(0);
  }, 120_000);

  it("throws instead of hanging when the global db is queried inside a transaction", async () => {
    const t0 = Date.now();
    await expect(
      db.$transaction(
        async (tx) => {
          await tx.user.count();
          return db.user.count();
        },
        { timeout: 20_000 },
      ),
    ).rejects.toBeInstanceOf(QueryInsideTransactionError);
    expect(Date.now() - t0).toBeLessThan(5_000);
    // The session is free again.
    await expect(db.user.count()).resolves.toBe(0);
  }, 60_000);

  it("lets a writer queued behind a long transaction wait for it (maxWait raised)", async () => {
    const long = db.$transaction(async (tx) => {
      await tx.user.count();
      await sleep(2_500);
      return "long";
    }, { timeout: 20_000 });
    await sleep(200);
    const queued = db.$transaction(async (tx) => tx.user.count(), { maxWait: 300, timeout: 5_000 });
    await expect(Promise.all([long, queued])).resolves.toEqual(["long", 0]);
  }, 60_000);

  it("(control) the unwrapped client gives up on the same queue after its maxWait", async () => {
    const raw = new PrismaClient({ adapter: offlineAdapterFactory() });
    try {
      const long = db.$transaction(async (tx) => {
        await tx.user.count();
        await sleep(2_500);
      }, { timeout: 20_000 });
      await sleep(200);
      const queued = raw.$transaction(async (tx) => tx.user.count(), { maxWait: 300, timeout: 5_000 });
      await expect(queued).rejects.toThrow();
      await long;
    } finally {
      await raw.$disconnect();
    }
  }, 60_000);

  describe("pairing editor name read (src/lib/pairing/manual-edit-reads.ts)", () => {
    const started = [{ whitePlayerId: "w1", blackPlayerId: "b1", onlineGame: { status: "ACTIVE" as const } }];

    it("through tx inside the transaction: answers the block", async () => {
      const block = await db.$transaction(async (tx) => startedOnlineGamesBlock("t1", 3, started, tx));
      expect(block?.code).toBe("PAIRING_HAS_RESULT");
    }, 60_000);

    it("with the default client inside the transaction: caught by the guard", async () => {
      await expect(db.$transaction(async () => startedOnlineGamesBlock("t1", 3, started))).rejects.toBeInstanceOf(
        QueryInsideTransactionError,
      );
    }, 60_000);

    it("lockedGamesTouchedBlock passes tx on to the name read", async () => {
      const rows = [{ id: "p1", whitePlayerId: "w1", blackPlayerId: "b1", result: "WHITE_WIN" }];
      const block = await db.$transaction(async (tx) =>
        lockedGamesTouchedBlock("t1", 3, rows, { updates: [], deletions: ["p1"], additions: [] }, tx),
      );
      expect(block?.code).toBe("PAIRING_HAS_RESULT");
    }, 60_000);
  });
});
