/**
 * The offline client wrapper (src/lib/offline/client.ts) on a stand-in
 * client: maxWait floor, the query-inside-transaction guard, and what it
 * leaves alone. The same guard on a real Prisma client over PGlite:
 * client-pglite.test.ts.
 */
import {
  OFFLINE_TX_MAX_WAIT_MS,
  QueryInsideTransactionError,
  callSite,
  offlineTransactionOptions,
  wrapOfflineClient,
} from "../client";
import { ROUND_WRITE_TX, TOURNAMENT_WRITE_TX } from "@/lib/tx-policy";

type Options = Record<string, unknown> | undefined;

function fakeClient() {
  const calls: { arg: unknown; options: Options }[] = [];
  const delegate = { findMany: vi.fn(async () => ["global"]), findFirst: vi.fn(async () => null) };
  const txDelegate = { findMany: vi.fn(async () => ["tx"]), findFirst: vi.fn(async () => null) };
  const client = {
    player: delegate,
    secret: 42,
    $queryRaw: vi.fn(async () => [{ one: 1 }]),
    $connect: vi.fn(async () => undefined),
    whoAmI() {
      return this;
    },
    async $transaction(arg: unknown, options?: Options) {
      calls.push({ arg, options });
      if (typeof arg === "function") return arg({ player: txDelegate });
      return Promise.all(arg as Promise<unknown>[]);
    },
  };
  return { client, calls, delegate, txDelegate };
}

describe("offlineTransactionOptions", () => {
  it("raises maxWait above the longest timeout of the transaction policy, keeps the rest", () => {
    expect(OFFLINE_TX_MAX_WAIT_MS).toBeGreaterThan(TOURNAMENT_WRITE_TX.timeout);
    expect(OFFLINE_TX_MAX_WAIT_MS).toBeGreaterThan(ROUND_WRITE_TX.timeout);
    expect(offlineTransactionOptions(undefined)).toEqual({ maxWait: OFFLINE_TX_MAX_WAIT_MS });
    expect(offlineTransactionOptions({ ...ROUND_WRITE_TX })).toEqual({
      maxWait: OFFLINE_TX_MAX_WAIT_MS,
      timeout: ROUND_WRITE_TX.timeout,
    });
    expect(offlineTransactionOptions({ maxWait: OFFLINE_TX_MAX_WAIT_MS + 1, isolationLevel: "Serializable" })).toEqual({
      maxWait: OFFLINE_TX_MAX_WAIT_MS + 1,
      isolationLevel: "Serializable",
    });
  });

  it("leaves the online policy objects untouched", () => {
    offlineTransactionOptions(ROUND_WRITE_TX);
    expect(ROUND_WRITE_TX).toEqual({ maxWait: 10_000, timeout: 30_000 });
    expect(TOURNAMENT_WRITE_TX).toEqual({ maxWait: 10_000, timeout: 120_000 });
  });
});

describe("wrapOfflineClient", () => {
  it("passes an interactive transaction the raised maxWait and runs the callback with tx", async () => {
    const { client, calls } = fakeClient();
    const db = wrapOfflineClient(client);
    const result = await db.$transaction(async (tx: { player: { findMany(): Promise<string[]> } }) => tx.player.findMany(), {
      ...TOURNAMENT_WRITE_TX,
    });
    expect(result).toEqual(["tx"]);
    expect(calls[0].options).toEqual({ maxWait: OFFLINE_TX_MAX_WAIT_MS, timeout: TOURNAMENT_WRITE_TX.timeout });
  });

  it("leaves the batch form of $transaction as it is", async () => {
    const { client, calls } = fakeClient();
    const db = wrapOfflineClient(client);
    await db.$transaction([Promise.resolve(1)], { isolationLevel: "Serializable" });
    expect(calls[0].options).toEqual({ isolationLevel: "Serializable" });
  });

  it("throws at once when a model of the global client is used inside the callback", async () => {
    const { client, delegate } = fakeClient();
    const db = wrapOfflineClient(client);
    const run = db.$transaction(async () => db.player.findMany());
    await expect(run).rejects.toBeInstanceOf(QueryInsideTransactionError);
    await expect(run).rejects.toThrow(/db\.player was used inside an open interactive transaction/);
    expect(delegate.findMany).not.toHaveBeenCalled();
  });

  it("names the call site of the query and where the transaction was opened", async () => {
    const { client } = fakeClient();
    const db = wrapOfflineClient(client);
    const err = await db
      .$transaction(async () => db.player.findMany())
      .then(() => null, (e: unknown) => e as QueryInsideTransactionError);
    expect(err?.member).toBe("player");
    expect(err?.calledAt).toMatch(/client\.test\.ts/);
    expect(err?.openedAt).toMatch(/client\.test\.ts/);
    expect(err?.message).toContain("query issued at:");
  });

  it.each(["$queryRaw", "$transaction"])("throws for %s of the global client inside the callback", async (member) => {
    const { client } = fakeClient();
    const db = wrapOfflineClient(client) as unknown as Record<string, unknown> & typeof client;
    await expect(db.$transaction(async () => (db[member] as () => unknown)())).rejects.toThrow(
      QueryInsideTransactionError,
    );
  });

  it("also inside helpers awaited by the callback (the async context follows)", async () => {
    const { client } = fakeClient();
    const db = wrapOfflineClient(client);
    const helper = async () => {
      await new Promise((r) => setTimeout(r, 1));
      return db.player.findMany();
    };
    await expect(db.$transaction(async () => helper())).rejects.toThrow(QueryInsideTransactionError);
  });

  it("does not throw for non-query members inside the callback", async () => {
    const { client } = fakeClient();
    const db = wrapOfflineClient(client);
    await expect(db.$transaction(async () => [db.secret, typeof db.$connect])).resolves.toEqual([42, "function"]);
  });

  it("does not throw outside a transaction, nor for concurrent work outside the callback", async () => {
    const { client } = fakeClient();
    const db = wrapOfflineClient(client);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const tx = db.$transaction(async () => {
      await gate;
      return "done";
    });
    await expect(db.player.findMany()).resolves.toEqual(["global"]);
    release();
    await expect(tx).resolves.toBe("done");
    await expect(db.player.findMany()).resolves.toEqual(["global"]);
  });

  it("does not throw for work the callback left behind once the transaction settled", async () => {
    const { client } = fakeClient();
    const db = wrapOfflineClient(client);
    let later!: Promise<unknown>;
    await db.$transaction(async () => {
      later = new Promise((r) => setTimeout(r, 5)).then(() => db.player.findMany());
    });
    await expect(later).resolves.toEqual(["global"]);
  });

  it("binds methods to the client itself", () => {
    const { client } = fakeClient();
    const db = wrapOfflineClient(client);
    const whoAmI = db.whoAmI;
    expect(whoAmI()).toBe(client);
  });

  it("rejects like the original when the callback throws, and closes the scope", async () => {
    const { client } = fakeClient();
    const db = wrapOfflineClient(client);
    await expect(
      db.$transaction(async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    await expect(db.player.findMany()).resolves.toEqual(["global"]);
  });
});

describe("callSite", () => {
  it("skips the wrapper's own frames and node internals", () => {
    const stack = [
      "Error",
      "    at get (/app/src/lib/offline/client.ts:10:5)",
      "    at node:internal/process/task_queues:95:5",
      "    at loadNames (/app/src/lib/pairing/manual-edit-reads.ts:78:9)",
    ].join("\n");
    expect(callSite(stack)).toBe("loadNames (/app/src/lib/pairing/manual-edit-reads.ts:78:9)");
    expect(callSite(undefined)).toBe("(unknown)");
  });
});
