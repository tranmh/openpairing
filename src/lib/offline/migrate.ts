/**
 * Migration runner of the offline profile (docs/plans/offline-single-binary.md).
 *
 * Applies `prisma/migrations/<name>/migration.sql` in lexical order and
 * records each one in `_prisma_migrations` with the columns and checksum
 * Prisma Migrate writes (sha256 hex of the file's bytes), so a database
 * migrated here and one migrated by `prisma migrate deploy` look the same.
 * No Prisma CLI needed at run time.
 *
 * - one transaction per migration: the script and its `_prisma_migrations`
 *   row commit together, a failing script leaves nothing behind;
 * - an applied migration (finished, not rolled back) is skipped;
 * - refuses when the database holds a migration the folder does not know
 *   (a newer binary's data opened by an older one) or one that failed
 *   half-way under Prisma (finished_at and rolled_back_at both NULL);
 * - a checksum differing from the recorded one is reported, not refused
 *   (Prisma's `migrate deploy` does not refuse it either).
 *
 * One exception to "one transaction": PostgreSQL refuses to use an enum value
 * in the transaction that added it ("unsafe use of new value", 55P04), and
 * several migrations add a value and then use it (e.g. as a column default).
 * So a migration's single-line `ALTER TYPE … ADD VALUE …;` statements on a
 * type the migration does not itself create, rename or drop are run first, as
 * `ADD VALUE IF NOT EXISTS`, in a committed transaction of their own; the rest
 * of the script and its `_prisma_migrations` row follow in a second one. A
 * failure in the second leaves only the added enum values behind — harmless,
 * idempotent on the retry, and the same state a failed Prisma run leaves.
 *
 * The runner talks to the database through `MigrationExecutor` only, so it
 * runs on PGlite, on a `pg` client, or on a fake in tests.
 */
import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/** The few database calls the runner needs. */
export interface MigrationQueryable {
  /** One statement with `$1…` parameters. */
  query<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
  /** A script of several statements, no parameters. */
  exec(sql: string): Promise<unknown>;
}

export interface MigrationExecutor extends MigrationQueryable {
  /** Runs `fn` in one transaction: commit when it resolves, roll back when it throws. */
  transaction<T>(fn: (tx: MigrationQueryable) => Promise<T>): Promise<T>;
}

export interface MigrationFile {
  name: string;
  sql: string;
  checksum: string;
}

export interface MigrationRunResult {
  applied: string[];
  skipped: string[];
  /** Applied migrations whose file no longer has the recorded checksum. */
  checksumMismatches: string[];
}

export type MigrationRefusalCode = "UNKNOWN_MIGRATION_IN_DATABASE" | "FAILED_MIGRATION_IN_DATABASE";

export class MigrationRefusedError extends Error {
  constructor(
    readonly code: MigrationRefusalCode,
    readonly migrations: string[],
  ) {
    super(`${code}: ${migrations.join(", ")}`);
    this.name = "MigrationRefusedError";
  }
}

export class MigrationFailedError extends Error {
  constructor(
    readonly migration: string,
    readonly cause: unknown,
  ) {
    super(`Migration ${migration} failed: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "MigrationFailedError";
  }
}

/** sha256 hex of the file's bytes — the checksum Prisma Migrate stores. */
export function migrationChecksum(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** The migrations of a `prisma/migrations` folder, in lexical order. */
export async function readMigrationsDir(dir: string): Promise<MigrationFile[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const names = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  const out: MigrationFile[] = [];
  for (const name of names) {
    let bytes: Buffer;
    try {
      bytes = await readFile(path.join(dir, name, "migration.sql"));
    } catch {
      continue; // a folder without migration.sql is not a migration
    }
    out.push({ name, sql: bytes.toString("utf8"), checksum: migrationChecksum(bytes) });
  }
  return out;
}

const ADD_ENUM_VALUE_LINE =
  /^[ \t]*ALTER[ \t]+TYPE[ \t]+("[^"]+"|[A-Za-z_][\w.]*)[ \t]+ADD[ \t]+VALUE[ \t]+(?:IF[ \t]+NOT[ \t]+EXISTS[ \t]+)?('(?:[^']|'')*'[^;\n]*);[ \t]*(?:--[^\n]*)?$/gim;

function typeTouchedBy(sql: string, typeName: string): boolean {
  const escaped = typeName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b(?:CREATE|DROP)[ \\t]+TYPE[ \\t]+(?:IF[ \\t]+EXISTS[ \\t]+)?${escaped}|\\bALTER[ \\t]+TYPE[ \\t]+${escaped}[ \\t]+RENAME\\b`, "i").test(sql);
}

/**
 * Splits a migration into the enum values to add first (as idempotent
 * statements) and the rest of the script. See the module comment.
 */
export function splitEnumValueAdditions(sql: string): { enumAdditions: string[]; rest: string } {
  const enumAdditions: string[] = [];
  const rest = sql.replace(ADD_ENUM_VALUE_LINE, (line, typeName: string, valueAndPosition: string) => {
    if (typeTouchedBy(sql, typeName)) return line;
    enumAdditions.push(`ALTER TYPE ${typeName} ADD VALUE IF NOT EXISTS ${valueAndPosition.trim()};`);
    return `-- (run before this script) ${line.trim()}`;
  });
  return { enumAdditions, rest };
}

// The table exactly as Prisma Migrate creates it (PostgreSQL connector).
const CREATE_MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    VARCHAR(36) PRIMARY KEY NOT NULL,
    "checksum"              VARCHAR(64) NOT NULL,
    "finished_at"           TIMESTAMPTZ,
    "migration_name"        VARCHAR(255) NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        TIMESTAMPTZ,
    "started_at"            TIMESTAMPTZ NOT NULL DEFAULT now(),
    "applied_steps_count"   INTEGER NOT NULL DEFAULT 0
)`;

interface MigrationRow {
  migration_name: string;
  checksum: string;
  finished_at: unknown;
  rolled_back_at: unknown;
}

/** Applies the pending migrations; see the module comment for the rules. */
export async function applyMigrations(
  db: MigrationExecutor,
  migrations: MigrationFile[],
): Promise<MigrationRunResult> {
  const sorted = [...migrations].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  await db.exec(CREATE_MIGRATIONS_TABLE);
  const { rows } = await db.query<MigrationRow>(
    `SELECT "migration_name", "checksum", "finished_at", "rolled_back_at" FROM "_prisma_migrations"`,
  );

  const failed = rows
    .filter((r) => r.finished_at == null && r.rolled_back_at == null)
    .map((r) => r.migration_name);
  if (failed.length > 0) throw new MigrationRefusedError("FAILED_MIGRATION_IN_DATABASE", failed.sort());

  const applied = new Map<string, string>();
  for (const r of rows) {
    if (r.finished_at != null && r.rolled_back_at == null) applied.set(r.migration_name, r.checksum);
  }
  const known = new Set(sorted.map((m) => m.name));
  const unknown = [...applied.keys()].filter((name) => !known.has(name));
  if (unknown.length > 0) throw new MigrationRefusedError("UNKNOWN_MIGRATION_IN_DATABASE", unknown.sort());

  const result: MigrationRunResult = { applied: [], skipped: [], checksumMismatches: [] };
  for (const m of sorted) {
    const recorded = applied.get(m.name);
    if (recorded !== undefined) {
      result.skipped.push(m.name);
      if (recorded !== m.checksum) result.checksumMismatches.push(m.name);
      continue;
    }
    const { enumAdditions, rest } = splitEnumValueAdditions(m.sql);
    try {
      if (enumAdditions.length > 0) {
        await db.transaction(async (tx) => {
          await tx.exec(enumAdditions.join("\n"));
        });
      }
      await db.transaction(async (tx) => {
        const id = randomUUID();
        await tx.query(
          `INSERT INTO "_prisma_migrations" ("id", "checksum", "migration_name", "started_at", "applied_steps_count")
           VALUES ($1, $2, $3, now(), 0)`,
          [id, m.checksum, m.name],
        );
        await tx.exec(rest);
        await tx.query(
          `UPDATE "_prisma_migrations" SET "finished_at" = clock_timestamp(), "applied_steps_count" = 1 WHERE "id" = $1`,
          [id],
        );
      });
    } catch (e) {
      throw new MigrationFailedError(m.name, e);
    }
    result.applied.push(m.name);
  }
  return result;
}
