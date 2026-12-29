/**
 * Finding 13, the test socket (`test-aids.ts`): the PostgreSQL-wire socket of
 * the offline e2e run takes only PGlite's query lock per statement. An app
 * transaction (Prisma's interactive transactions are `pglite.transaction()`)
 * holds the transaction lock across its statements — so without
 * `serialisedWithTransactions` a helper's statement runs inside the open
 * transaction and is rolled back with it (the control below shows it).
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { Client } from "pg";
import type { PGlite } from "@electric-sql/pglite";
import { openPGlite } from "../pglite";
import { serialisedWithTransactions } from "../test-aids";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let dir: string;
let pg: PGlite;

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), "op-socket-"));
  pg = await openPGlite(dir);
  await pg.exec("CREATE TABLE t (who text NOT NULL)");
}, 60_000);

afterAll(async () => {
  await pg.close();
  rmSync(dir, { recursive: true, force: true });
});

/** An app transaction that writes, lets a socket client write meanwhile, then rolls back. */
async function socketWriteDuringRolledBackTransaction(db: PGlite, who: string): Promise<string[]> {
  const port = 56000 + Math.floor(Math.random() * 4000);
  const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 4 });
  await server.start();
  const client = new Client({ host: "127.0.0.1", port, user: "postgres", database: "postgres" });
  const order: string[] = [];
  try {
    await client.connect();
    let socketWrite: Promise<unknown> | undefined;
    await pg
      .transaction(async (tx) => {
        await tx.query("INSERT INTO t VALUES ('app')");
        socketWrite = client.query("INSERT INTO t VALUES ($1)", [who]).then(() => order.push("socket write done"));
        await sleep(300);
        order.push("app rollback");
        await tx.rollback();
      })
      .catch(() => undefined);
    await socketWrite;
    return order;
  } finally {
    await client.end().catch(() => undefined);
    await server.stop();
  }
}

const rows = async (who: string) => (await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM t WHERE who = $1", [who])).rows[0].n;

describe("offline test socket beside an app transaction (finding 13)", () => {
  it("serialised: the socket statement waits for the app transaction and survives its rollback", async () => {
    const order = await socketWriteDuringRolledBackTransaction(serialisedWithTransactions(pg), "serialised");
    expect(order).toEqual(["app rollback", "socket write done"]);
    expect(await rows("serialised")).toBe(1);
    expect(await rows("app")).toBe(0);
  }, 60_000);

  it("(control) unserialised: the socket statement runs inside the app transaction and is rolled back with it", async () => {
    const order = await socketWriteDuringRolledBackTransaction(pg, "raw");
    expect(order).toEqual(["socket write done", "app rollback"]);
    expect(await rows("raw")).toBe(0);
  }, 60_000);
});
