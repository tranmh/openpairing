/**
 * Local backups of the data directory (docs/plans/offline-single-binary.md,
 * Phase 5 A). Taken by the LAUNCHER, with the server stopped and the data
 * directory's lock held — so a backup is a file copy of a database nobody
 * writes, never a copy of a live one.
 *
 * What a backup holds: `db/` (the whole PGlite cluster, rating lists
 * included — a cluster cannot be copied in parts, and a logical dump would
 * need PGlite in the launcher) and `images/`. Not: logs, temporary files,
 * the lock, the session secret, the owner's password file, the LAN
 * settings, the installation's sync identity (a restore keeps the
 * laptop's current ones), and other backups.
 *
 * Cost: every file whose size and modification time equal the previous
 * backup's entry (rsync's quick check) is a HARD LINK to that backup's file
 * — never to the live file, which PostgreSQL rewrites in place. A rating
 * list nobody re-downloaded therefore costs its disk space once, whatever
 * the number of backups. A file system without hard links (FAT on a USB
 * stick) gets a copy.
 *
 * Verified after writing: every copied file is read back and its SHA-256
 * compared with the source's (computed while copying); the control file's
 * CRC must check out (`pg-control.ts`: what PostgreSQL itself checks first
 * on open). The manifest is written last; the directory is renamed from
 * `.partial-<id>` to `<id>` only after it — a backup without its manifest
 * does not exist, and its leftovers are removed at the next start.
 *
 * Restore (`restore.ts`) runs at the next start, from a marker the page
 * writes. This module is plain `node:fs` (the launcher bundles it); every
 * run-time path carries the finding-31 marker.
 */
import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { link, lstat, mkdir, open, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { readControlFacts, type DbState } from "./pg-control";
import { backupsToDelete, DEFAULT_RETENTION, type RetentionPolicy } from "./retention";
import { retryTransient } from "./fs-retry";
import { minFreeBytes, readFreeBytes } from "../disk-guard";

export const BACKUP_FORMAT = 1;
/** The parts of the data directory a backup holds. */
export const BACKUP_PARTS = ["db", "images"] as const;
export type BackupPart = (typeof BACKUP_PARTS)[number];
export type BackupKind = "start" | "pre-restore";

export interface BackupFile {
  /** `db/base/5/1259` — forward slashes on every platform. */
  rel: string;
  size: number;
  mtimeMs: number;
  sha256: string;
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  id: string;
  kind: BackupKind;
  createdAt: string;
  /** The app version that wrote it (a restore into an older version is refused by that version: data too new). */
  appVersion: string;
  files: BackupFile[];
  /** Every directory, empty ones included (PostgreSQL needs `pg_tblspc/`, `pg_notify/` … to exist). */
  dirs: string[];
  bytes: number;
  bytesCopied: number;
  bytesLinked: number;
  control: { ok: boolean; state: DbState; clean: boolean };
  ms: number;
}

export interface BackupSummary {
  id: string;
  kind: BackupKind;
  createdAt: string;
  appVersion: string;
  bytes: number;
  /** The bytes this backup alone holds (copied, not linked). */
  bytesOwn: number;
  clean: boolean;
}

export const MANIFEST = "manifest.json";
const PARTIAL = ".partial-";
const CHUNK = 1 << 20;

/** `<data>/backups`. */
export function backupsDir(root: string): string {
  return path.join(/*turbopackIgnore: true*/ root, "backups");
}

function backupDir(root: string, id: string): string {
  return path.join(/*turbopackIgnore: true*/ backupsDir(root), id);
}

/** `20261218-142501-123-start`: sortable, a valid file name everywhere. */
export function backupId(now: Date, kind: BackupKind): string {
  const iso = now.toISOString(); // 2026-12-18T14:25:01.123Z
  return `${iso.slice(0, 10).replaceAll("-", "")}-${iso.slice(11, 19).replaceAll(":", "")}-${iso.slice(20, 23)}-${kind}`;
}

const ID_RE = /^\d{8}-\d{6}-\d{3}-(start|pre-restore)(-\d+)?$/;
export function isBackupId(id: string): boolean {
  return ID_RE.test(id);
}

async function exists(p: string): Promise<boolean> {
  return lstat(p).then(
    () => true,
    () => false,
  );
}

type Listed = { rel: string; abs: string; size: number; mtimeMs: number };

/** Every regular file under `dir`, as `prefix/…` with forward slashes, sorted; `dirs` collects the directories. */
async function listFiles(dir: string, prefix: string, dirs: string[] = []): Promise<Listed[]> {
  const out: Listed[] = [];
  async function walk(abs: string, rel: string) {
    let entries;
    try {
      entries = await readdir(abs, { withFileTypes: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
      throw err;
    }
    dirs.push(rel);
    for (const e of entries) {
      const a = path.join(/*turbopackIgnore: true*/ abs, e.name);
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) await walk(a, r);
      else if (e.isFile()) {
        const s = await stat(a);
        out.push({ rel: r, abs: a, size: s.size, mtimeMs: s.mtimeMs });
      }
    }
  }
  await walk(dir, prefix);
  dirs.sort();
  return out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

async function sourceFiles(root: string, dirs: string[] = []): Promise<Listed[]> {
  const all: Listed[] = [];
  for (const part of BACKUP_PARTS) all.push(...(await listFiles(path.join(/*turbopackIgnore: true*/ root, part), part, dirs)));
  dirs.sort();
  return all;
}

function absOf(base: string, rel: string): string {
  return path.join(/*turbopackIgnore: true*/ base, ...rel.split("/"));
}

/** Copies `from` to `to` (exclusive create), fsynced; the SHA-256 of what was read. */
async function copyHashed(from: string, to: string): Promise<string> {
  const hash = createHash("sha256");
  const src = await open(from, "r");
  try {
    const dst = await open(to, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL, 0o600);
    try {
      const buf = Buffer.allocUnsafe(CHUNK);
      for (;;) {
        const { bytesRead } = await src.read(buf, 0, CHUNK, null);
        if (bytesRead === 0) break;
        hash.update(buf.subarray(0, bytesRead));
        let written = 0;
        while (written < bytesRead) written += (await dst.write(buf, written, bytesRead - written)).bytesWritten;
      }
      await dst.sync();
    } finally {
      await dst.close();
    }
  } finally {
    await src.close();
  }
  return hash.digest("hex");
}

export async function sha256File(file: string): Promise<string> {
  const hash = createHash("sha256");
  const fh = await open(file, "r");
  try {
    const buf = Buffer.allocUnsafe(CHUNK);
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, CHUNK, null);
      if (bytesRead === 0) break;
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    await fh.close();
  }
  return hash.digest("hex");
}

/** fsync of a directory (its entries); a no-op where the platform refuses it (Windows). */
export async function syncDir(dir: string): Promise<void> {
  let fh;
  try {
    fh = await open(dir, "r");
    await fh.sync();
  } catch {
    // Windows cannot open / fsync a directory; NTFS journals its metadata.
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

async function writeFileSynced(file: string, content: string): Promise<void> {
  const fh = await open(file, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC, 0o600);
  try {
    await fh.writeFile(content);
    await fh.sync();
  } finally {
    await fh.close();
  }
}

export async function readManifest(dir: string): Promise<BackupManifest | null> {
  try {
    const m = JSON.parse(await readFile(path.join(/*turbopackIgnore: true*/ dir, MANIFEST), "utf8")) as BackupManifest;
    return m && m.format === BACKUP_FORMAT && Array.isArray(m.files) && Array.isArray(m.dirs) ? m : null;
  } catch {
    return null;
  }
}

/** The complete backups, newest first (a directory without a readable manifest is not one). */
export async function listBackups(root: string): Promise<BackupManifest[]> {
  let names: string[];
  try {
    names = await readdir(backupsDir(root));
  } catch {
    return [];
  }
  const out: BackupManifest[] = [];
  for (const name of names.filter(isBackupId)) {
    const m = await readManifest(backupDir(root, name));
    if (m && m.id === name) out.push(m);
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1));
}

export function summarize(m: BackupManifest): BackupSummary {
  return { id: m.id, kind: m.kind, createdAt: m.createdAt, appVersion: m.appVersion, bytes: m.bytes, bytesOwn: m.bytesCopied, clean: m.control.clean };
}

/** Whether `db/` and `images/` differ from the newest backup (names, sizes, modification times). */
export async function dataChangedSince(root: string, latest: BackupManifest | null): Promise<boolean> {
  if (!latest) return true;
  const dirs: string[] = [];
  const now = await sourceFiles(root, dirs);
  if (now.length !== latest.files.length || dirs.join("\n") !== latest.dirs.join("\n")) return true;
  return now.some((f, i) => {
    const b = latest.files[i];
    return b.rel !== f.rel || b.size !== f.size || b.mtimeMs !== f.mtimeMs;
  });
}

export class BackupVerifyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupVerifyError";
  }
}

export interface CreateBackupOptions {
  kind: BackupKind;
  appVersion: string;
  now?: Date;
  log?: (line: string) => void;
  onProgress?: (doneBytes: number, totalBytes: number) => void;
  /** Space left free after the backup (default: the disk guard's threshold). */
  minFreeBytes?: number;
}

/**
 * Takes a backup of `db/` and `images/` (the server must not run). Throws
 * when the copy cannot be written or does not verify; the partial directory
 * is then removed.
 */
export async function createBackup(root: string, options: CreateBackupOptions): Promise<BackupManifest> {
  const t0 = Date.now();
  const now = options.now ?? new Date();
  let id = backupId(now, options.kind);
  for (let n = 2; await exists(backupDir(root, id)); n += 1) id = `${backupId(now, options.kind)}-${n}`;
  const dir = path.join(/*turbopackIgnore: true*/ backupsDir(root), `${PARTIAL}${id}`);
  await mkdir(backupsDir(root), { recursive: true });
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });

  const previous = (await listBackups(root))[0] ?? null;
  const prevByRel = new Map((previous?.files ?? []).map((f) => [f.rel, f]));
  const prevDir = previous ? backupDir(root, previous.id) : null;
  const dirs: string[] = [];
  const files = await sourceFiles(root, dirs);
  const total = files.reduce((n, f) => n + f.size, 0);
  // Phase 5 C: never fill the disk with a backup — the database needs its headroom (disk-guard.ts).
  const toCopy = files.filter((f) => {
    const p = prevByRel.get(f.rel);
    return !(p && p.size === f.size && p.mtimeMs === f.mtimeMs);
  }).reduce((n, f) => n + f.size, 0);
  const free = readFreeBytes(backupsDir(root));
  const reserve = options.minFreeBytes ?? minFreeBytes();
  if (free !== null && toCopy + reserve > free) {
    await rm(dir, { recursive: true, force: true });
    throw Object.assign(new Error(`not enough disk space for the backup: ${mb(toCopy)} to copy, ${mb(free)} free, ${mb(reserve)} kept free for the database`), { code: "ENOSPC" });
  }
  const entries: BackupFile[] = [];
  let done = 0;
  let copied = 0;
  let linked = 0;
  try {
    const made = new Set<string>();
    for (const d of dirs) {
      const abs = absOf(dir, d);
      await mkdir(abs, { recursive: true });
      made.add(abs);
    }
    for (const f of files) {
      const target = absOf(dir, f.rel);
      const parent = path.dirname(target);
      if (!made.has(parent)) {
        await mkdir(parent, { recursive: true });
        made.add(parent);
      }
      const prev = prevByRel.get(f.rel);
      let sha256: string | null = null;
      if (prev && prevDir && prev.size === f.size && prev.mtimeMs === f.mtimeMs) {
        try {
          await link(absOf(prevDir, f.rel), target);
          const s = await stat(target);
          if (s.size === prev.size) {
            sha256 = prev.sha256;
            linked += f.size;
          } else {
            await rm(target, { force: true });
          }
        } catch {
          // no hard links here (FAT) or the earlier file is gone: copy
        }
      }
      if (sha256 === null) {
        sha256 = await copyHashed(f.abs, target);
        // Verified: read back what was written.
        if ((await sha256File(target)) !== sha256) throw new BackupVerifyError(`${f.rel}: the copy differs from the original`);
        copied += f.size;
      }
      entries.push({ rel: f.rel, size: f.size, mtimeMs: f.mtimeMs, sha256 });
      done += f.size;
      options.onProgress?.(done, total);
    }
    for (const d of [...made].sort((a, b) => b.length - a.length)) await syncDir(d);

    const control = readControlFacts(await readFile(absOf(dir, "db/global/pg_control")).catch(() => new Uint8Array()));
    if (!control.ok) throw new BackupVerifyError("db/global/pg_control: missing or its checksum does not match");

    const manifest: BackupManifest = {
      format: BACKUP_FORMAT,
      id,
      kind: options.kind,
      createdAt: now.toISOString(),
      appVersion: options.appVersion,
      files: entries,
      dirs,
      bytes: total,
      bytesCopied: copied,
      bytesLinked: linked,
      control: { ok: control.ok, state: control.state, clean: control.clean },
      ms: Date.now() - t0,
    };
    await writeFileSynced(path.join(/*turbopackIgnore: true*/ dir, MANIFEST), JSON.stringify(manifest));
    await syncDir(dir);
    await retryTransient(() => rename(dir, backupDir(root, id)));
    await syncDir(backupsDir(root));
    options.log?.(`backup ${id}: ${files.length} files, ${mb(total)} (${mb(copied)} copied, ${mb(linked)} linked), ${manifest.ms} ms, database ${control.state}`);
    return manifest;
  } catch (err) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
}

/** Re-reads every file of a backup and compares it with its manifest (before a restore). */
export async function verifyBackup(root: string, id: string): Promise<{ ok: true; manifest: BackupManifest } | { ok: false; reason: string }> {
  if (!isBackupId(id)) return { ok: false, reason: "not a backup name" };
  const dir = backupDir(root, id);
  const manifest = await readManifest(dir);
  if (!manifest || manifest.id !== id) return { ok: false, reason: "no manifest" };
  for (const f of manifest.files) {
    const file = absOf(dir, f.rel);
    const s = await stat(file).catch(() => null);
    if (!s || s.size !== f.size) return { ok: false, reason: `${f.rel}: missing or of another size` };
    if ((await sha256File(file)) !== f.sha256) return { ok: false, reason: `${f.rel}: content changed` };
  }
  const control = readControlFacts(await readFile(absOf(dir, "db/global/pg_control")).catch(() => new Uint8Array()));
  if (!control.ok) return { ok: false, reason: "db/global/pg_control: checksum does not match" };
  return { ok: true, manifest };
}

/** Copies a verified backup's parts to `target/<part>` (fresh), each file checked against its manifest hash. */
export async function copyBackupTo(root: string, manifest: BackupManifest, target: string, onProgress?: (done: number, total: number) => void): Promise<void> {
  const dir = backupDir(root, manifest.id);
  const made = new Set<string>();
  let done = 0;
  for (const part of BACKUP_PARTS) await mkdir(path.join(/*turbopackIgnore: true*/ target, part), { recursive: true });
  for (const d of manifest.dirs) {
    const abs = absOf(target, d);
    await mkdir(abs, { recursive: true });
    made.add(abs);
  }
  for (const f of manifest.files) {
    const to = absOf(target, f.rel);
    const parent = path.dirname(to);
    if (!made.has(parent)) {
      await mkdir(parent, { recursive: true });
      made.add(parent);
    }
    const sha = await copyHashed(absOf(dir, f.rel), to);
    if (sha !== f.sha256) throw new BackupVerifyError(`${f.rel}: the backup's file changed`);
    done += f.size;
    onProgress?.(done, manifest.bytes);
  }
  for (const d of [...made, ...BACKUP_PARTS.map((p) => path.join(/*turbopackIgnore: true*/ target, p))].sort((a, b) => b.length - a.length)) await syncDir(d);
  await syncDir(target);
}

/** Removes leftovers of a backup a stop or a crash interrupted. */
export async function removePartialBackups(root: string): Promise<string[]> {
  const names = await readdir(backupsDir(root)).catch(() => [] as string[]);
  const gone: string[] = [];
  for (const name of names) {
    if (!name.startsWith(PARTIAL)) continue;
    await rm(path.join(/*turbopackIgnore: true*/ backupsDir(root), name), { recursive: true, force: true });
    gone.push(name);
  }
  return gone;
}

/** Applies the retention rule; `protectedIds`: a backup a pending restore names. */
export async function pruneBackups(root: string, now: Date, policy: RetentionPolicy = DEFAULT_RETENTION, protectedIds: ReadonlySet<string> = new Set()): Promise<string[]> {
  const all = await listBackups(root);
  const doomed = backupsToDelete(all, now, policy, protectedIds);
  for (const id of doomed) {
    // Manifest first: a half-removed backup is no longer listed.
    await rm(path.join(/*turbopackIgnore: true*/ backupDir(root, id), MANIFEST), { force: true });
    await rm(backupDir(root, id), { recursive: true, force: true });
  }
  return doomed;
}

/** Disk space the backups take (a hard-linked file counted once). */
export async function backupsDiskUse(root: string): Promise<number> {
  const seen = new Set<string>();
  let bytes = 0;
  for (const f of await listFiles(backupsDir(root), "")) {
    const s = await stat(f.abs, { bigint: true });
    const key = `${s.dev}:${s.ino}`;
    if (seen.has(key)) continue;
    seen.add(key);
    bytes += Number(s.size);
  }
  return bytes;
}

export function mb(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

