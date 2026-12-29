/**
 * The data directory's schema head (src/lib/offline/schema-head.ts, Phase 5 D):
 * what the launcher reads to refuse a NEWER version's data before anything
 * touches it; a restore removes it (it described the data that left).
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { migrationNames, readSchemaHead, SCHEMA_HEAD_FILE, unknownMigrations, writeSchemaHead } from "../schema-head";
import { createBackup } from "../backups/store";
import { requestRestore, runPendingRestore } from "../backups/restore";
import { openPGlite } from "../pglite";

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(path.join(os.tmpdir(), "op-schema-head-"));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("schema head", () => {
  it("written atomically, read back sorted; an unreadable / missing file proves nothing", async () => {
    const root = tmp();
    expect(readSchemaHead(root)).toBeNull();
    await writeSchemaHead(root, ["20261218_b", "20261215_a"], "1.2.3", new Date("2026-12-18T10:00:00Z"));
    expect(readSchemaHead(root)).toEqual({ migrations: ["20261215_a", "20261218_b"], appVersion: "1.2.3", writtenAt: "2026-12-18T10:00:00.000Z" });
    writeFileSync(path.join(root, SCHEMA_HEAD_FILE), "{ half");
    expect(readSchemaHead(root)).toBeNull();
    writeFileSync(path.join(root, SCHEMA_HEAD_FILE), JSON.stringify({ migrations: [1, 2] }));
    expect(readSchemaHead(root)).toBeNull();
  });

  it("unknownMigrations: the recorded ones this build lacks; none for older or equal data, none without a head", () => {
    const head = { migrations: ["a", "b", "c"], appVersion: "x", writtenAt: "" };
    expect(unknownMigrations(head, ["a", "b", "c", "d"])).toEqual([]);
    expect(unknownMigrations(head, ["a", "b", "c"])).toEqual([]);
    expect(unknownMigrations(head, ["a", "b"])).toEqual(["c"]);
    expect(unknownMigrations(null, ["a"])).toEqual([]);
  });

  it("migrationNames: the folder's sub-folders (migration_lock.toml and other files left out) — the repository's own folder", () => {
    const dir = tmp();
    mkdirSync(path.join(dir, "20261215_a"));
    mkdirSync(path.join(dir, "20261214_b"));
    writeFileSync(path.join(dir, "migration_lock.toml"), "");
    expect(migrationNames(dir)).toEqual(["20261214_b", "20261215_a"]);
    const repo = migrationNames(path.join(process.cwd(), "prisma", "migrations"));
    expect(repo.length).toBeGreaterThan(50);
    expect(repo).toContain("20261217010023_offline_sync");
  });

  it("a restore removes the head (it described the data that left); the server writes it anew after migrating", async () => {
    const root = tmp();
    const pg = await openPGlite(path.join(root, "db"));
    await pg.exec("CREATE TABLE t (x int); INSERT INTO t VALUES (1);");
    await pg.close();
    const backup = await createBackup(root, { kind: "start", appVersion: "1.0" });
    await writeSchemaHead(root, ["a", "from_a_newer_version"], "2.0");
    await requestRestore(root, backup.id);
    const outcome = await runPendingRestore(root, { appVersion: "2.0" });
    expect(outcome.kind).toBe("restored");
    expect(existsSync(path.join(root, SCHEMA_HEAD_FILE))).toBe(false);
  }, 120_000);
});
