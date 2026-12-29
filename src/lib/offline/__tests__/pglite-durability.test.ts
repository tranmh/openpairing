/**
 * Durability of the offline database (finding 10,
 * docs/plans/offline-single-binary.md). PGlite starts with fsync off (`-F`),
 * its Emscripten build makes `fdatasync()` a no-op and its Node file system
 * has no `fsync` at all. `openPGlite` turns fsync on, syncs the WAL with
 * `fsync()` and gives the file system a real one (`DurableNodeFS`) — this
 * test proves the settings took effect and that a commit reaches the real
 * `fsync` (the counter), not only that the setting reads "on".
 *
 * Crash safety under SIGKILL: `scripts/offline/pglite-crash-test.mjs`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { DurableNodeFS, openPGlite, pgliteStartParams, PGLITE_DURABILITY_PARAMS } from "../pglite";

describe("offline database durability", () => {
  it("drops PGlite's fsync-off switch and keeps its other defaults", () => {
    expect(PGlite.defaultStartParams).toContain("-F");
    const params = pgliteStartParams();
    expect(params).not.toContain("-F");
    expect(params[0]).toBe("--single");
    expect(params).toEqual(expect.arrayContaining([...PGLITE_DURABILITY_PARAMS]));
  });

  it("runs with fsync on, synchronous commit, full page writes and fsync as the WAL method", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "op-durable-"));
    const pg = await openPGlite(dir);
    try {
      const show = async (n: string) => (await pg.query<Record<string, string>>(`SHOW ${n}`)).rows[0][n];
      expect(await show("fsync")).toBe("on");
      expect(await show("synchronous_commit")).toBe("on");
      expect(await show("full_page_writes")).toBe("on");
      expect(await show("wal_sync_method")).toBe("fsync");
    } finally {
      await pg.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it("every commit reaches the real fsync; a CHECKPOINT syncs the data files", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "op-durable-"));
    const fs = new DurableNodeFS(dir);
    const pg = await PGlite.create({ fs, startParams: pgliteStartParams() });
    try {
      await pg.exec("CREATE TABLE c (i int)");
      const before = fs.fsyncCalls;
      for (let i = 0; i < 20; i++) await pg.query("INSERT INTO c VALUES ($1)", [i]);
      expect(fs.fsyncCalls - before).toBeGreaterThanOrEqual(20);
      const beforeCheckpoint = fs.fsyncCalls;
      await pg.exec("CHECKPOINT");
      expect(fs.fsyncCalls).toBeGreaterThan(beforeCheckpoint);
    } finally {
      await pg.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it("(control) PGlite's defaults run without a single fsync", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "op-durable-"));
    const fs = new DurableNodeFS(dir);
    const pg = await PGlite.create({ fs });
    try {
      expect((await pg.query<{ fsync: string }>("SHOW fsync")).rows[0].fsync).toBe("off");
      await pg.exec("CREATE TABLE c (i int)");
      for (let i = 0; i < 20; i++) await pg.query("INSERT INTO c VALUES ($1)", [i]);
      await pg.exec("CHECKPOINT");
      expect(fs.fsyncCalls).toBe(0);
    } finally {
      await pg.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
