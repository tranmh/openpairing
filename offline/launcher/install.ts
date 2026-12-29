/**
 * The unpacked app of one version (docs/plans/offline-single-binary.md,
 * Phase 2): `<home>/app-<version>/`.
 *
 * First start of a version: every embedded archive is checked against the
 * embedded manifest (SHA-256 of the archive bytes), unpacked into a temporary
 * sibling (`app-<version>.partial-<pid>-<random>`), the files on disk are
 * counted against the manifest, an install marker is written, and the
 * directory is renamed into place — the only step that makes it visible. A
 * start killed half-way leaves a `.partial-…` directory (removed by a later
 * start once its pid is gone) and no `app-<version>`, so the next start
 * unpacks again. An `app-<version>` without a matching marker (damaged by
 * hand) is moved aside and redone.
 *
 * Later starts read the marker only. Older versions' directories are removed
 * after the new version's server answered (`removeObsoleteApps`), unless a
 * running launcher on another data directory still uses them (`app-users.ts`;
 * both steps run under its maintenance lock); the data directory is never
 * touched here.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { appEntryVersion } from "./app-users";
import { sha256, unpackArchive } from "./archive";
import { appDirName, obsoleteAppEntries } from "./home";

export const INSTALL_MARKER = ".openpairing-install.json";

export interface ArchiveSpec {
  name: string;
  sha256: string;
  size: number;
  files: number;
}

export interface EmbeddedManifest {
  version: string;
  commit: string;
  target: string;
  archives: ArchiveSpec[];
}

export interface InstallMarker {
  version: string;
  target: string;
  archives: { name: string; sha256: string }[];
  files: number;
}

export class ArchiveCorruptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArchiveCorruptError";
  }
}

export function markerFor(manifest: EmbeddedManifest): InstallMarker {
  return {
    version: manifest.version,
    target: manifest.target,
    archives: manifest.archives.map((a) => ({ name: a.name, sha256: a.sha256 })),
    files: manifest.archives.reduce((n, a) => n + a.files, 0),
  };
}

/** Whether `dir` holds a complete unpack of exactly this manifest. */
export function installIsComplete(dir: string, manifest: EmbeddedManifest): boolean {
  try {
    const marker = JSON.parse(readFileSync(path.join(dir, INSTALL_MARKER), "utf8")) as InstallMarker;
    return JSON.stringify(marker) === JSON.stringify(markerFor(manifest));
  } catch {
    return false;
  }
}

/** Number of entries under `dir` — regular files and directory links (not followed) — the marker excluded. */
export function countFiles(dir: string): number {
  let n = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) n += 1;
    else if (entry.isDirectory()) n += countFiles(path.join(dir, entry.name));
    else if (entry.isFile() && entry.name !== INSTALL_MARKER) n += 1;
  }
  return n;
}

const RETRY_CODES = new Set(["EPERM", "EACCES", "EBUSY", "ENOTEMPTY"]);

/**
 * `rename`, retried for up to ~10 s on the errors Windows gives while an
 * antivirus scanner still holds one of the freshly written files.
 */
export async function renameWithRetry(from: string, to: string, attempts = 50): Promise<void> {
  for (let i = 0; ; i += 1) {
    try {
      renameSync(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? "";
      if (i >= attempts - 1 || !RETRY_CODES.has(code) || existsSync(to)) throw err;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

function removeQuietly(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows: something still holds a file in it; a later start tries again.
  }
}

/** The pid in a `.partial-<pid>-<random>` name, or null. */
export function partialOwnerPid(name: string): number | null {
  const m = /\.partial-(\d+)-[0-9a-f]+$/.exec(name);
  return m ? Number(m[1]) : null;
}

export interface InstallDeps {
  isAlive(pid: number): boolean;
  log(line: string): void;
  /** Unpack progress: entries done of all (only when unpacking). */
  onProgress?(done: number, total: number): void;
  /** Files written at the same time (`archive.ts`). */
  concurrency?: number;
  /**
   * `removeObsoleteApps`: versions some running launcher uses
   * (`app-users.ts`); their directories and leftovers are kept.
   */
  inUse?: ReadonlySet<string>;
}

export interface InstallResult {
  unpacked: boolean;
  ms: number;
  files: number;
}

/**
 * Makes sure `<home>/app-<version>` is a complete unpack of the embedded
 * archives. `archives` holds the embedded bytes by name.
 */
export async function ensureAppInstalled(
  home: string,
  manifest: EmbeddedManifest,
  archives: ReadonlyMap<string, Uint8Array>,
  deps: InstallDeps,
): Promise<InstallResult> {
  const t0 = Date.now();
  const appDir = path.join(home, appDirName(manifest.version));
  const expectedFiles = markerFor(manifest).files;
  if (installIsComplete(appDir, manifest)) return { unpacked: false, ms: Date.now() - t0, files: expectedFiles };

  for (const spec of manifest.archives) {
    const data = archives.get(spec.name);
    if (!data) throw new ArchiveCorruptError(`archive "${spec.name}" is missing from the binary`);
    if (data.byteLength !== spec.size || sha256(data) !== spec.sha256) {
      throw new ArchiveCorruptError(`archive "${spec.name}" does not match its checksum (the file is damaged; download it again)`);
    }
  }

  mkdirSync(home, { recursive: true });
  // Leftovers of this version: an interrupted unpack whose process is gone, a damaged install.
  for (const name of readdirSync(home)) {
    if (!name.startsWith(`${appDirName(manifest.version)}.`)) continue;
    const owner = partialOwnerPid(name);
    if (owner !== null && deps.isAlive(owner)) continue;
    deps.log(`removing leftover ${name}`);
    removeQuietly(path.join(home, name));
  }
  if (existsSync(appDir)) {
    deps.log(`${appDirName(manifest.version)} is incomplete or damaged: unpacking again`);
    const aside = `${appDir}.stale-${randomBytes(4).toString("hex")}`;
    await renameWithRetry(appDir, aside);
    removeQuietly(aside);
  }

  const partial = `${appDir}.partial-${process.pid}-${randomBytes(4).toString("hex")}`;
  mkdirSync(partial);
  try {
    let files = 0;
    const mtime = new Date();
    deps.onProgress?.(0, expectedFiles);
    for (const spec of manifest.archives) {
      const before = files;
      const result = await unpackArchive(archives.get(spec.name) as Uint8Array, partial, {
        finalDest: appDir,
        mtime,
        concurrency: deps.concurrency,
        onEntry: (done) => deps.onProgress?.(before + done, expectedFiles),
      });
      if (result.files !== spec.files) {
        throw new ArchiveCorruptError(`archive "${spec.name}" holds ${result.files} files, the manifest says ${spec.files}`);
      }
      files += result.files;
    }
    const onDisk = countFiles(partial);
    if (onDisk !== expectedFiles || files !== expectedFiles) {
      throw new ArchiveCorruptError(`unpacked ${onDisk} files, the manifest says ${expectedFiles}`);
    }
    writeFileSync(path.join(partial, INSTALL_MARKER), JSON.stringify(markerFor(manifest)));
    try {
      await renameWithRetry(partial, appDir);
    } catch (err) {
      // Another launcher (another data directory) finished the same version first.
      if (!installIsComplete(appDir, manifest)) throw err;
      removeQuietly(partial);
    }
    return { unpacked: true, ms: Date.now() - t0, files: expectedFiles };
  } catch (err) {
    removeQuietly(partial);
    throw err;
  }
}

/**
 * Removes older versions and dead leftovers; never the current version, never
 * a version in `deps.inUse` (another data directory runs it), never `data/`.
 * The caller holds the maintenance lock (`app-users.ts`).
 */
export function removeObsoleteApps(home: string, version: string, deps: InstallDeps): string[] {
  const removed: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(home);
  } catch {
    return removed;
  }
  for (const name of obsoleteAppEntries(entries, version)) {
    const entryVersion = appEntryVersion(name);
    if (entryVersion !== null && entryVersion !== version && deps.inUse?.has(entryVersion)) continue;
    const owner = partialOwnerPid(name);
    if (owner !== null && deps.isAlive(owner)) continue;
    removeQuietly(path.join(home, name));
    if (!existsSync(path.join(home, name))) removed.push(name);
  }
  if (removed.length > 0) deps.log(`removed older app directories: ${removed.join(", ")}`);
  return removed;
}
