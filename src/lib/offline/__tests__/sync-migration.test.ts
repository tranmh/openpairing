/**
 * The offline-sync migration (docs/plans/offline-single-binary.md, Phase 3a)
 * through the binary's own migration runner on PGlite: the columns exist,
 * are nullable or defaulted (an existing row needs nothing), and
 * `readSyncVersion` reads the migration head the runner recorded — the
 * version the push compares.
 */
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));

import { applyMigrations, readMigrationsDir } from "../migrate";
import { pgliteMigrationExecutor } from "../pglite";
import { readSyncVersion } from "../sync-payload";

describe("the offline_sync migration on PGlite", () => {
  it("adds the sync columns to Tournament and Event, nullable or defaulted, and the head is readable", async () => {
    const pg = await PGlite.create({ extensions: { pg_trgm } });
    const migrations = await readMigrationsDir(path.resolve(__dirname, "../../../../prisma/migrations"));
    expect(migrations.some((m) => m.name.endsWith("_offline_sync"))).toBe(true);
    await applyMigrations(pgliteMigrationExecutor(pg), migrations);
    const { rows } = await pg.query<{ table_name: string; column_name: string; is_nullable: string; column_default: string | null }>(
      `SELECT table_name, column_name, is_nullable, column_default FROM information_schema.columns
        WHERE table_name IN ('Tournament', 'Event') AND column_name IN
        ('checkedOutAt','checkedOutById','checkedOutDevice','syncRevision','lastPushAt','syncState','remoteId','remoteBaseUrl','remoteRevision')`,
    );
    expect(rows).toHaveLength(18);
    for (const r of rows) {
      if (r.column_name === "syncRevision") expect(r.column_default).toBe("0");
      else expect(r.is_nullable, `${r.table_name}.${r.column_name}`).toBe("YES");
    }
    const version = await readSyncVersion({
      $queryRawUnsafe: async <T,>(q: string) => (await pg.query(q)).rows as T,
    });
    expect(version.migrationHead).toBe(migrations[migrations.length - 1].name);
    await pg.close();
  }, 60_000);
});
