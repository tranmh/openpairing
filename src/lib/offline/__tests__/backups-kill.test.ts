/**
 * Phase 5 A / B: the launcher-level backup steps killed for real — a child
 * process runs the backup or the restore and is SIGKILLed at an exact step
 * (after the n-th copied file; after each restore step); then the next
 * start (`backupsAtStart`, in this process) must leave a data directory
 * that opens with the right rows, and every listed backup must verify.
 * Linux / macOS (SIGKILL of a child; the Windows binary runs the same code).
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openPGlite } from "../pglite";
import { backupsAtStart } from "../backups/at-start";
import { requestRestore } from "../backups/restore";
import { copyBackupTo, createBackup, listBackups, verifyBackup } from "../backups/store";

const CHILD = path.join(__dirname, "helpers", "backups-kill-child.ts");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), "op-bkill-"));
  dirs.push(d);
  return d;
};

async function rows(dir: string): Promise<string[]> {
  const pg = await openPGlite(dir);
  try {
    return (await pg.query<{ v: string }>("SELECT v FROM t ORDER BY v")).rows.map((r) => r.v);
  } finally {
    await pg.close();
  }
}

async function put(root: string, v: string) {
  const pg = await openPGlite(path.join(root, "db"));
  await pg.query("INSERT INTO t VALUES ($1)", [v]);
  await pg.close();
}

/** Runs the child until it prints `AT …`, then SIGKILLs it. */
function killAt(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    // `node --import tsx`, ONE process: `node_modules/.bin/tsx` runs the script in a child node of its
    // own, and a SIGKILL of the CLI left that worker running, held at its step for good (orphaned;
    // found in the Phase 5 gate fixes). The kill must hit the process that writes.
    const child = spawn(process.execPath, ["--import", "tsx", CHILD, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (b) => {
      out += String(b);
      const m = /AT (.+)\n/.exec(out);
      if (m) {
        child.kill("SIGKILL");
        resolve(m[1]);
      }
    });
    child.stderr.on("data", (b) => (err += String(b)));
    child.on("exit", (code, signal) => {
      if (signal !== "SIGKILL") reject(new Error(`child ended without reaching its point (code ${code}): ${out}${err}`));
    });
  });
}

async function seeded(): Promise<string> {
  const root = tmp();
  const pg = await openPGlite(path.join(root, "db"));
  await pg.exec("CREATE TABLE t (v text); INSERT INTO t VALUES ('a');");
  await pg.close();
  return root;
}

describe.skipIf(process.platform === "win32")("backups killed at exact steps (SIGKILL)", () => {
  it("a backup killed half-way leaves no listed backup; the next start removes it and makes a good one", async () => {
    const root = await seeded();
    await killAt(["backup", root, "300"]);
    expect((await listBackups(root)).length).toBe(0);
    expect(readdirSync(path.join(root, "backups")).some((n) => n.startsWith(".partial-"))).toBe(true);
    const next = await backupsAtStart(root, { appVersion: "1" });
    expect(next.backup).not.toBeNull();
    expect(readdirSync(path.join(root, "backups")).filter((n) => n.startsWith(".partial-"))).toEqual([]);
    expect((await verifyBackup(root, next.backup!.id)).ok).toBe(true);
    const scratch = tmp();
    await copyBackupTo(root, next.backup!, scratch);
    expect(await rows(path.join(scratch, "db"))).toEqual(["a"]);
  }, 180_000);

  for (const step of ["verified", "safety", "staged", "journal", "old-moved", "swapped"]) {
    it(`a restore killed after "${step}": the next start finishes it or redoes it — the backup's data, the data before it kept`, async () => {
      const root = await seeded();
      const point = await createBackup(root, { kind: "start", appVersion: "1" });
      await put(root, "current");
      await requestRestore(root, point.id);
      expect(await killAt(["restore", root, step])).toBe(step);
      await backupsAtStart(root, { appVersion: "1", now: new Date(Date.now() + 5000) });
      expect(await rows(path.join(root, "db"))).toEqual(["a"]);
      expect(readdirSync(root).filter((n) => n.startsWith("restore"))).toEqual([]);
      const all = await listBackups(root);
      for (const m of all) expect((await verifyBackup(root, m.id)).ok, m.id).toBe(true);
      const pre = all.find((m) => m.kind === "pre-restore");
      expect(pre, "the data before the restore is kept").toBeTruthy();
      const scratch = tmp();
      await copyBackupTo(root, pre!, scratch);
      expect(await rows(path.join(scratch, "db"))).toEqual(["a", "current"]);
    }, 240_000);
  }
});
