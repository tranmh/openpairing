/**
 * The data directory's schema head (docs/plans/offline-single-binary.md,
 * Phase 5 D): `<data>/schema-head.json`, the names of every migration the
 * database holds, written by the server after its migrations ran.
 *
 * Why: the migration runner can see that the data is NEWER than the binary
 * (`UNKNOWN_MIGRATION_IN_DATABASE`, exit 22) only after it opened the
 * database — and opening it is not read-only: PostgreSQL rewrites
 * `pg_control`, leaves `postmaster.pid` when the process ends without a
 * clean close (measured with the Phase 2 binary on newer data, Phase 5 D).
 * The launcher reads this file first and refuses an older binary's start
 * before anything — backup, retention, server — touches the data.
 *
 * Plain `node:fs`: the launcher bundles this module. A missing or unreadable
 * file proves nothing (data of a build before this file, a crash before the
 * first write): the server's own check stays the last word.
 */
import { readdirSync, readFileSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { retryTransient } from "./backups/fs-retry";

export const SCHEMA_HEAD_FILE = "schema-head.json";

export interface SchemaHead {
  migrations: string[];
  appVersion: string;
  writtenAt: string;
}

function headFile(root: string): string {
  return path.join(/*turbopackIgnore: true*/ root, SCHEMA_HEAD_FILE);
}

/** The recorded head, or null when there is none / it cannot be read. */
export function readSchemaHead(root: string): SchemaHead | null {
  try {
    const head = JSON.parse(readFileSync(headFile(root), "utf8")) as SchemaHead;
    return Array.isArray(head.migrations) && head.migrations.every((m) => typeof m === "string") ? head : null;
  } catch {
    return null;
  }
}

/** Written after the migrations ran (temporary file + rename: never half a file). */
export async function writeSchemaHead(root: string, migrations: readonly string[], appVersion: string, now = new Date()): Promise<void> {
  const file = headFile(root);
  const tmp = `${file}.${process.pid}.tmp`;
  const head: SchemaHead = { migrations: [...migrations].sort(), appVersion, writtenAt: now.toISOString() };
  await writeFile(tmp, JSON.stringify(head, null, 1));
  await retryTransient(() => rename(tmp, file));
}

/** The migration names of a migrations folder (`prisma/migrations`): its sub-folders. */
export function migrationNames(migrationsDir: string): string[] {
  return readdirSync(migrationsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

/** The recorded migrations this binary does not know (sorted); empty = the data is not newer. */
export function unknownMigrations(head: SchemaHead | null, known: readonly string[]): string[] {
  if (!head) return [];
  const set = new Set(known);
  return head.migrations.filter((m) => !set.has(m)).sort();
}
