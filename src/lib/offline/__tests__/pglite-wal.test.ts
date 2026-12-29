/**
 * The write-ahead-log settings of the offline database (finding 6): PGlite
 * has no checkpointer, so `openPGlite` turns segment recycling off and keeps
 * the log small; the bulk load checkpoints after each batch.
 */
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openPGlite, PGLITE_WAL_PARAMS } from "../pglite";

const segments = (dir: string) => readdirSync(path.join(dir, "pg_wal")).filter((n) => /^[0-9A-F]{24}$/.test(n)).length;

describe("openPGlite write-ahead log", () => {
  it("starts with recycling off and a small log, on top of PGlite's own start parameters", async () => {
    expect(PGLITE_WAL_PARAMS).toEqual(["-c", "wal_recycle=off", "-c", "min_wal_size=32MB", "-c", "max_wal_size=64MB"]);
    const dir = mkdtempSync(path.join(os.tmpdir(), "op-wal-"));
    const pg = await openPGlite(dir);
    try {
      const show = async (n: string) => (await pg.query<Record<string, string>>(`SHOW ${n}`)).rows[0][n];
      expect(await show("wal_recycle")).toBe("off");
      expect(await show("min_wal_size")).toBe("32MB");
      expect(await show("max_wal_size")).toBe("64MB");
      // PGlite's defaults are kept (search_path=public is one of them).
      expect(await show("search_path")).toBe("public");

      // ~100 MB of WAL, then a CHECKPOINT: back to a couple of segments, none recycled ahead.
      await pg.exec("CREATE TABLE w (x text)");
      for (let i = 0; i < 8; i++) await pg.exec("INSERT INTO w SELECT repeat('x', 1000) FROM generate_series(1, 10000)");
      expect(segments(dir)).toBeGreaterThan(4);
      await pg.exec("CHECKPOINT");
      expect(segments(dir)).toBeLessThanOrEqual(2);
    } finally {
      await pg.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
