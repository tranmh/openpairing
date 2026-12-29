/**
 * Local backups of the data directory (docs/plans/offline-single-binary.md,
 * Phase 5 A) on a real PGlite cluster: a backup opens (PGlite reads it, the
 * rows are there), unchanged files are hard links to the previous backup,
 * a damaged backup is refused, retention, and the restore — including a
 * crash after EVERY step of it, recovered at the next start without losing
 * either the current data or the backup.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openPGlite } from "../pglite";
import { backupsAtStart } from "../backups/at-start";
import { readControlFacts, crc32c } from "../backups/pg-control";
import { backupsToDelete } from "../backups/retention";
import { readRestoreRequest, recoverRestore, requestRestore, runPendingRestore } from "../backups/restore";
import { backupsDiskUse, createBackup, dataChangedSince, listBackups, verifyBackup } from "../backups/store";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function dataDir(): string {
  const d = mkdtempSync(path.join(os.tmpdir(), "op-backups-"));
  dirs.push(d);
  return d;
}

async function withDb<T>(root: string, fn: (pg: Awaited<ReturnType<typeof openPGlite>>) => Promise<T>): Promise<T> {
  const pg = await openPGlite(path.join(root, "db"));
  try {
    return await fn(pg);
  } finally {
    await pg.close();
  }
}

const rows = (root: string) => withDb(root, async (pg) => (await pg.query<{ v: string }>("SELECT v FROM t ORDER BY v")).rows.map((r) => r.v));
const put = (root: string, v: string) => withDb(root, async (pg) => void (await pg.query("INSERT INTO t VALUES ($1)", [v])));

async function seeded(): Promise<string> {
  const root = dataDir();
  await withDb(root, async (pg) => {
    await pg.exec("CREATE TABLE t (v text); INSERT INTO t VALUES ('a'); CREATE TABLE big AS SELECT g AS id, md5(g::text) AS h FROM generate_series(1, 20000) g;");
  });
  writeFileSync(path.join(root, "images-marker"), "not part of a backup");
  return root;
}

const opts = { appVersion: "1.0.0" };

describe("pg_control check", () => {
  it("CRC-32C as PostgreSQL computes it (known vector); a flipped byte fails the check", async () => {
    expect(crc32c(Buffer.from("123456789"))).toBe(0xe3069283);
    const root = await seeded();
    const bytes = readFileSync(path.join(root, "db/global/pg_control"));
    expect(readControlFacts(bytes)).toMatchObject({ ok: true, state: "shut down", clean: true });
    bytes[40] ^= 0xff;
    expect(readControlFacts(bytes).ok).toBe(false);
  }, 60_000);
});

describe("createBackup", () => {
  it("copies db/ and images/, verifies, and the copy opens in PGlite with the rows", async () => {
    const root = await seeded();
    const m = await createBackup(root, { ...opts, kind: "start" });
    expect(m.control).toEqual({ ok: true, state: "shut down", clean: true });
    expect(m.files.every((f) => f.rel.startsWith("db/") || f.rel.startsWith("images/"))).toBe(true);
    expect(m.bytesCopied).toBe(m.bytes);
    const copy = path.join(root, "backups", m.id);
    expect(existsSync(path.join(copy, "images-marker"))).toBe(false);
    // Opens: a scratch copy of the backup (opening writes to a cluster).
    const scratch = dataDir();
    const { copyBackupTo } = await import("../backups/store");
    await copyBackupTo(root, m, scratch);
    expect(await rows(scratch)).toEqual(["a"]);
    expect((await verifyBackup(root, m.id)).ok).toBe(true);
  }, 120_000);

  it("unchanged files are hard links to the previous backup; changed ones are copied; disk use counts a file once", async () => {
    const root = await seeded();
    const first = await createBackup(root, { ...opts, kind: "start" });
    expect(await dataChangedSince(root, first)).toBe(false);
    await put(root, "b");
    expect(await dataChangedSince(root, first)).toBe(true);
    const second = await createBackup(root, { ...opts, kind: "start", now: new Date(Date.now() + 1000) });
    expect(second.bytesLinked).toBeGreaterThan(0);
    expect(second.bytesCopied).toBeLessThan(second.bytes);
    const linkedFile = second.files.find((f) => first.files.some((g) => g.rel === f.rel && g.mtimeMs === f.mtimeMs && g.size === f.size))!;
    const a = statSync(path.join(root, "backups", first.id, ...linkedFile.rel.split("/")));
    const b = statSync(path.join(root, "backups", second.id, ...linkedFile.rel.split("/")));
    expect(a.ino).toBe(b.ino);
    const use = await backupsDiskUse(root);
    expect(use).toBeLessThan(first.bytes + second.bytes);
    expect(use).toBeGreaterThanOrEqual(first.bytes);
  }, 120_000);

  it("a backup with a damaged file does not verify", async () => {
    const root = await seeded();
    const m = await createBackup(root, { ...opts, kind: "start" });
    const victim = m.files.find((f) => f.rel.startsWith("db/base/") && f.size > 0)!;
    const file = path.join(root, "backups", m.id, ...victim.rel.split("/"));
    const bytes = readFileSync(file);
    bytes[0] ^= 1;
    writeFileSync(file, bytes);
    expect(await verifyBackup(root, m.id)).toEqual({ ok: false, reason: `${victim.rel}: content changed` });
  }, 120_000);
});

describe("retention", () => {
  const b = (id: string, createdAt: string, kind = "start") => ({ id, createdAt, kind });
  it("keeps the newest 5, the newest of each of the last 14 days and the newest pre-restore", () => {
    const now = new Date("2026-12-31T20:00:00Z");
    const list = [
      ...Array.from({ length: 8 }, (_, i) => b(`d31-${i}`, `2026-12-31T1${i}:00:00.000Z`)),
      b("d30-a", "2026-12-30T10:00:00.000Z"),
      b("d30-b", "2026-12-30T11:00:00.000Z"),
      b("d10", "2026-12-10T11:00:00.000Z"),
      b("pr-old", "2026-11-01T10:00:00.000Z", "pre-restore"),
      b("pr-older", "2026-10-01T10:00:00.000Z", "pre-restore"),
    ];
    expect(backupsToDelete(list, now).sort()).toEqual(["d10", "d30-a", "d31-0", "d31-1", "d31-2", "pr-older"].sort());
    expect(backupsToDelete(list, now, undefined, new Set(["d10"]))).not.toContain("d10");
  });
});

describe("restore", () => {
  it("requested on the page, carried out at the next start: the backup's data, the current data kept as a pre-restore backup", async () => {
    const root = await seeded();
    const start1 = await backupsAtStart(root, opts);
    expect(start1.backup?.kind).toBe("start");
    await put(root, "after");
    await requestRestore(root, start1.backup!.id);
    const start2 = await backupsAtStart(root, { ...opts, now: new Date(Date.now() + 2000) });
    expect(start2.restore.kind).toBe("restored");
    expect(await rows(root)).toEqual(["a"]);
    expect(await readRestoreRequest(root)).toBeNull();
    const safety = (await listBackups(root)).find((m) => m.kind === "pre-restore")!;
    const scratch = dataDir();
    const { copyBackupTo } = await import("../backups/store");
    await copyBackupTo(root, safety, scratch);
    expect(await rows(scratch)).toEqual(["a", "after"]);
    expect(readdirSync(root).filter((n) => n.startsWith("restore"))).toEqual([]);
  }, 180_000);

  it("a request for a damaged backup is refused and dropped; the data stays", async () => {
    const root = await seeded();
    const m = await createBackup(root, { ...opts, kind: "start" });
    rmSync(path.join(root, "backups", m.id, "db", "global", "pg_control"));
    await put(root, "kept");
    await requestRestore(root, m.id);
    const r = await runPendingRestore(root, opts);
    expect(r).toMatchObject({ kind: "refused", backupId: m.id });
    expect(await readRestoreRequest(root)).toBeNull();
    expect(await rows(root)).toEqual(["a", "kept"]);
  }, 120_000);

  for (const step of ["verified", "safety", "staged", "journal", "old-moved", "swapped"] as const) {
    it(`a crash after "${step}": the next start ends with a consistent data directory`, async () => {
      const root = await seeded();
      const target = await createBackup(root, { ...opts, kind: "start" });
      await put(root, "current");
      await requestRestore(root, target.id);
      await expect(
        runPendingRestore(root, {
          ...opts,
          now: new Date(Date.now() + 3000),
          step: (name) => {
            if (name === step) throw new Error("crash");
          },
        }),
      ).rejects.toThrow("crash");
      // The next start: recover, then the (still pending) request, then the usual backup.
      const next = await backupsAtStart(root, { ...opts, now: new Date(Date.now() + 6000) });
      const restored = ["old-moved", "journal", "swapped"].includes(step);
      // Before the journal, the request stays and is carried out at this start; after it, the swap is finished.
      if (restored) expect(next.recovered).toBeTruthy();
      expect(await rows(root)).toEqual(["a"]);
      expect(readdirSync(root).filter((n) => n.startsWith("restore"))).toEqual([]);
      // The data before the restore is in a pre-restore backup, every backup verifies.
      const all = await listBackups(root);
      const pre = all.filter((m) => m.kind === "pre-restore");
      expect(pre.length).toBeGreaterThanOrEqual(1);
      for (const m of all) expect((await verifyBackup(root, m.id)).ok).toBe(true);
      const scratch = dataDir();
      const { copyBackupTo } = await import("../backups/store");
      await copyBackupTo(root, pre[0], scratch);
      expect(await rows(scratch)).toEqual(["a", "current"]);
    }, 240_000);
  }

  it("recoverRestore with nothing pending does nothing", async () => {
    const root = await seeded();
    expect(await recoverRestore(root)).toBeNull();
  }, 60_000);
});

describe("at start", () => {
  it("no backup when nothing changed; a failed backup is fatal only after an update", async () => {
    const root = await seeded();
    const first = await backupsAtStart(root, opts);
    expect(first.backup).not.toBeNull();
    const again = await backupsAtStart(root, opts);
    expect(again.backup).toBeNull();
    await put(root, "x");
    // An unreadable data file makes the copy fail.
    const victim = path.join(root, "db", "global", "pg_control");
    const { chmodSync } = await import("node:fs");
    chmodSync(victim, 0o000);
    try {
      if (process.getuid?.() === 0) return; // root reads anything
      const same = await backupsAtStart(root, opts);
      expect(same.failed).toMatchObject({ fatal: false });
      const updated = await backupsAtStart(root, { appVersion: "1.1.0" });
      expect(updated.failed).toMatchObject({ fatal: true });
    } finally {
      chmodSync(victim, 0o600);
    }
  }, 180_000);
});
