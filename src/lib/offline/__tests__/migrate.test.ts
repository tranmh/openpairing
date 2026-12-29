import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import {
  applyMigrations,
  migrationChecksum,
  MigrationFailedError,
  MigrationRefusedError,
  readMigrationsDir,
  splitEnumValueAdditions,
  type MigrationFile,
} from "../migrate";
import { pgliteMigrationExecutor } from "../pglite";

function file(name: string, sql: string): MigrationFile {
  return { name, sql, checksum: migrationChecksum(sql) };
}

async function memoryDb() {
  const pg = await PGlite.create({ extensions: { pg_trgm } });
  return { pg, db: pgliteMigrationExecutor(pg) };
}

async function recorded(pg: PGlite) {
  const { rows } = await pg.query<{
    migration_name: string;
    checksum: string;
    finished_at: Date | null;
    applied_steps_count: number;
    id: string;
  }>(`SELECT * FROM "_prisma_migrations" ORDER BY "migration_name"`);
  return rows;
}

describe("migrationChecksum", () => {
  it("is the sha256 hex of the file's bytes, as Prisma Migrate stores it", () => {
    expect(migrationChecksum(Buffer.from("x", "utf8"))).toBe("2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881");
  });
});

describe("readMigrationsDir", () => {
  it("reads the migration folders in lexical order and skips files and folders without migration.sql", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "op-migrations-"));
    await mkdir(path.join(dir, "20260102_b"));
    await mkdir(path.join(dir, "20260101_a"));
    await mkdir(path.join(dir, "20260103_empty"));
    await writeFile(path.join(dir, "20260102_b", "migration.sql"), "SELECT 2;");
    await writeFile(path.join(dir, "20260101_a", "migration.sql"), "SELECT 1;");
    await writeFile(path.join(dir, "migration_lock.toml"), 'provider = "postgresql"');
    const migrations = await readMigrationsDir(dir);
    expect(migrations.map((m) => m.name)).toEqual(["20260101_a", "20260102_b"]);
    expect(migrations[0].checksum).toBe(migrationChecksum("SELECT 1;"));
    await rm(dir, { recursive: true, force: true });
  });
});

describe("splitEnumValueAdditions", () => {
  it("moves ADD VALUE lines out as idempotent statements and leaves the rest in order", () => {
    const sql = [
      "-- ALTER TYPE \"E\" ADD VALUE 'IN_A_COMMENT';",
      "ALTER TYPE \"E\" ADD VALUE 'B';",
      "ALTER TYPE \"E\" ADD VALUE IF NOT EXISTS 'C' AFTER 'B';",
      "ALTER TABLE \"T\" ALTER COLUMN \"e\" SET DEFAULT 'B';",
    ].join("\n");
    const { enumAdditions, rest } = splitEnumValueAdditions(sql);
    expect(enumAdditions).toEqual([
      "ALTER TYPE \"E\" ADD VALUE IF NOT EXISTS 'B';",
      "ALTER TYPE \"E\" ADD VALUE IF NOT EXISTS 'C' AFTER 'B';",
    ]);
    expect(rest).toContain("-- ALTER TYPE \"E\" ADD VALUE 'IN_A_COMMENT';");
    expect(rest).toContain("SET DEFAULT 'B'");
    expect(rest).not.toMatch(/^ALTER TYPE/m);
  });

  it("keeps ADD VALUE in place for a type the migration creates, renames or drops", () => {
    const sql = "CREATE TYPE \"E\" AS ENUM ('A');\nALTER TYPE \"E\" ADD VALUE 'B';";
    expect(splitEnumValueAdditions(sql)).toEqual({ enumAdditions: [], rest: sql });
  });
});

describe("applyMigrations", () => {
  it("applies in lexical order and records each migration like Prisma Migrate", async () => {
    const { pg, db } = await memoryDb();
    const result = await applyMigrations(db, [
      file("20260102_b", 'ALTER TABLE "T" ADD COLUMN "b" INT;'),
      file("20260101_a", 'CREATE TABLE "T" ("id" INT PRIMARY KEY);'),
    ]);
    expect(result).toEqual({ applied: ["20260101_a", "20260102_b"], skipped: [], checksumMismatches: [] });
    const rows = await recorded(pg);
    expect(rows.map((r) => r.migration_name)).toEqual(["20260101_a", "20260102_b"]);
    expect(rows[0].checksum).toBe(migrationChecksum('CREATE TABLE "T" ("id" INT PRIMARY KEY);'));
    expect(rows.every((r) => r.finished_at instanceof Date && r.applied_steps_count === 1)).toBe(true);
    expect(rows[0].id).toMatch(/^[0-9a-f-]{36}$/);
    await pg.close();
  });

  it("skips applied migrations and reports a changed checksum without refusing", async () => {
    const { pg, db } = await memoryDb();
    await applyMigrations(db, [file("1_a", 'CREATE TABLE "T" ("id" INT);')]);
    const again = await applyMigrations(db, [
      file("1_a", 'CREATE TABLE "T" ("id" INT); -- edited'),
      file("2_b", 'ALTER TABLE "T" ADD COLUMN "b" INT;'),
    ]);
    expect(again).toEqual({ applied: ["2_b"], skipped: ["1_a"], checksumMismatches: ["1_a"] });
    await pg.close();
  });

  it("rolls a failing migration back completely and records nothing for it", async () => {
    const { pg, db } = await memoryDb();
    const run = applyMigrations(db, [
      file("1_a", 'CREATE TABLE "T" ("id" INT);'),
      file("2_bad", 'CREATE TABLE "U" ("id" INT); SELECT * FROM "missing";'),
    ]);
    await expect(run).rejects.toBeInstanceOf(MigrationFailedError);
    await expect(run).rejects.toMatchObject({ migration: "2_bad" });
    expect((await recorded(pg)).map((r) => r.migration_name)).toEqual(["1_a"]);
    const { rows } = await pg.query(`SELECT to_regclass('"U"') AS u`);
    expect(rows).toEqual([{ u: null }]);
    await pg.close();
  });

  it("refuses a database holding a migration the folder does not know", async () => {
    const { pg, db } = await memoryDb();
    await applyMigrations(db, [file("1_a", "SELECT 1;"), file("2_newer", "SELECT 2;")]);
    const run = applyMigrations(db, [file("1_a", "SELECT 1;")]);
    await expect(run).rejects.toBeInstanceOf(MigrationRefusedError);
    await expect(run).rejects.toMatchObject({ code: "UNKNOWN_MIGRATION_IN_DATABASE", migrations: ["2_newer"] });
    await pg.close();
  });

  it("refuses a database with a migration Prisma left half-applied", async () => {
    const { pg, db } = await memoryDb();
    await applyMigrations(db, []);
    await pg.query(
      `INSERT INTO "_prisma_migrations" ("id", "checksum", "migration_name") VALUES ('x', 'c', '1_a')`,
    );
    await expect(applyMigrations(db, [file("1_a", "SELECT 1;")])).rejects.toMatchObject({
      code: "FAILED_MIGRATION_IN_DATABASE",
      migrations: ["1_a"],
    });
    await pg.close();
  });

  it("adds an enum value and uses it in the same migration", async () => {
    const { pg, db } = await memoryDb();
    await applyMigrations(db, [
      file("1_a", `CREATE TYPE "E" AS ENUM ('A'); CREATE TABLE "T" ("e" "E" NOT NULL DEFAULT 'A');`),
      file("2_b", `ALTER TYPE "E" ADD VALUE 'B';\nALTER TABLE "T" ALTER COLUMN "e" SET DEFAULT 'B';`),
    ]);
    await pg.query(`INSERT INTO "T" DEFAULT VALUES`);
    expect((await pg.query(`SELECT "e" FROM "T"`)).rows).toEqual([{ e: "B" }]);
    await pg.close();
  });

  it("applies every migration of prisma/migrations to a fresh database, then has nothing left to do", async () => {
    const { pg, db } = await memoryDb();
    const migrations = await readMigrationsDir(path.resolve(__dirname, "../../../../prisma/migrations"));
    expect(migrations.length).toBeGreaterThan(100);
    const first = await applyMigrations(db, migrations);
    expect(first.applied).toHaveLength(migrations.length);
    const second = await applyMigrations(db, migrations);
    expect(second).toEqual({ applied: [], skipped: migrations.map((m) => m.name), checksumMismatches: [] });
    await pg.close();
  }, 60_000);
});
