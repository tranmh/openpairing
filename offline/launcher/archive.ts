/**
 * The app archive embedded in the offline binary (docs/plans/offline-single-binary.md,
 * Phase 2): written by the build (`scripts/offline/package-binary.ts`), read
 * by the launcher on the first start of a version.
 *
 * Format (before compression):
 *
 *   "OPARCH01"                    8 bytes, magic
 *   u32 big-endian                length of the index
 *   index                         UTF-8 JSON: { files: [{ p, s, x?, l? }] }
 *   file bytes                    concatenated, in index order
 *
 * `p` is a relative POSIX path, `s` the size, `x: 1` an executable file
 * (mode 0755 on unpack, else 0644). `l` makes the entry a link to a
 * directory inside the archive (relative POSIX target, `s` 0): Next's
 * standalone output reaches its external packages through such links
 * (`.next-offline/node_modules/<package>-<hash>` → `node_modules/<package>`).
 * Unpacked as a relative symlink on Linux and as a directory junction on
 * Windows (no privilege needed; junction targets are absolute, so they are
 * made for the final directory, `finalDest`, not the temporary one). No
 * directories (made on demand), no times: the same files give the same
 * bytes, and the whole is brotli
 * compressed with fixed parameters, so the same input gives the same archive
 * hash. Entries are sorted by path (byte order).
 *
 * Reading streams: the archive is never held uncompressed in memory as a whole
 * (only the files being written, bounded by `UNPACK_MAX_PENDING_BYTES`).
 */
import { createHash } from "node:crypto";
import { mkdirSync, symlinkSync } from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { constants as zlibConstants, createBrotliDecompress, brotliCompress } from "node:zlib";

export const ARCHIVE_MAGIC = "OPARCH01";

export interface ArchiveEntry {
  /** Relative POSIX path. */
  p: string;
  /** Size in bytes. */
  s: number;
  /** 1 = executable. */
  x?: 1;
  /** Directory link: relative POSIX target. */
  l?: string;
}

export interface ArchiveIndex {
  files: ArchiveEntry[];
}

/** One file to pack: its path in the archive, its bytes (or a directory link's target), whether it is executable. */
export interface PackInput {
  path: string;
  data: Buffer;
  executable?: boolean;
  /** A link to a directory of the archive (relative POSIX target); `data` is empty. */
  link?: string;
}

/** Why a link target is unsafe (it must stay inside the archive), or null. */
export function linkTargetProblem(linkPath: string, target: string): string | null {
  if (!target || target.startsWith("/") || target.includes("\\") || /^[A-Za-z]:/.test(target)) return "link target must be relative POSIX";
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(linkPath), target));
  if (resolved === "." || resolved.startsWith("../") || resolved === "..") return "link target leaves the archive";
  return null;
}

/** Windows device names: a path segment named like one cannot be created there. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/**
 * Why an archive path is unsafe or unportable, or null. Refused: empty,
 * absolute, drive letters, backslashes, `.` / `..` segments, characters
 * Windows forbids, Windows device names, a trailing dot or space.
 */
export function archivePathProblem(p: string): string | null {
  if (!p) return "empty path";
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) return "absolute path";
  if (p.includes("\\")) return "backslash in path";
  for (const seg of p.split("/")) {
    if (seg === "" || seg === "." || seg === "..") return `bad segment "${seg}"`;
    if (/[<>:"|?*\u0000-\u001f]/.test(seg)) return `character Windows forbids in "${seg}"`;
    if (WINDOWS_RESERVED.test(seg)) return `Windows device name "${seg}"`;
    if (/[. ]$/.test(seg)) return `trailing dot or space in "${seg}"`;
  }
  return null;
}

/** Paths that differ only by case (one file on Windows' and macOS' file systems). */
export function caseCollisions(paths: readonly string[]): string[][] {
  const byLower = new Map<string, string[]>();
  for (const p of paths) {
    const key = p.toLowerCase();
    byLower.set(key, [...(byLower.get(key) ?? []), p]);
  }
  return [...byLower.values()].filter((group) => group.length > 1);
}

/** Byte-order comparison (not locale): the same order on every machine. */
export function compareBytes(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

/** The uncompressed archive bytes of `inputs` (sorted, checked). */
export function packUncompressed(inputs: readonly PackInput[]): Buffer {
  const sorted = [...inputs].sort((a, b) => compareBytes(a.path, b.path));
  for (let i = 0; i < sorted.length; i += 1) {
    const problem = archivePathProblem(sorted[i].path);
    if (problem) throw new Error(`archive: ${sorted[i].path}: ${problem}`);
    if (i > 0 && sorted[i - 1].path === sorted[i].path) throw new Error(`archive: duplicate ${sorted[i].path}`);
    const link = sorted[i].link;
    if (link !== undefined) {
      const linkProblem = linkTargetProblem(sorted[i].path, link);
      if (linkProblem) throw new Error(`archive: ${sorted[i].path}: ${linkProblem}`);
      if (sorted[i].data.length > 0) throw new Error(`archive: ${sorted[i].path}: a link carries no bytes`);
    }
  }
  const collisions = caseCollisions(sorted.map((e) => e.path));
  if (collisions.length > 0) throw new Error(`archive: paths differing only by case: ${JSON.stringify(collisions)}`);
  const index: ArchiveIndex = {
    files: sorted.map((e) => ({
      p: e.path,
      s: e.data.length,
      ...(e.executable ? { x: 1 as const } : {}),
      ...(e.link !== undefined ? { l: e.link } : {}),
    })),
  };
  const indexBytes = Buffer.from(JSON.stringify(index), "utf8");
  const head = Buffer.alloc(ARCHIVE_MAGIC.length + 4);
  head.write(ARCHIVE_MAGIC, 0, "ascii");
  head.writeUInt32BE(indexBytes.length, ARCHIVE_MAGIC.length);
  return Buffer.concat([head, indexBytes, ...sorted.map((e) => e.data)]);
}

/** Brotli parameters of the archive: fixed, so the output is reproducible. */
export function brotliParams(quality: number): Record<number, number> {
  return {
    [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_GENERIC,
    [zlibConstants.BROTLI_PARAM_QUALITY]: quality,
    [zlibConstants.BROTLI_PARAM_LGWIN]: 24,
  };
}

/** The compressed archive of `inputs`. */
export async function packArchive(inputs: readonly PackInput[], quality = 9): Promise<Buffer> {
  const raw = packUncompressed(inputs);
  return new Promise((resolve, reject) => {
    brotliCompress(raw, { params: brotliParams(quality) }, (err, out) => (err ? reject(err) : resolve(out)));
  });
}

export function sha256(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export interface UnpackResult {
  files: number;
  bytes: number;
}

export interface UnpackOptions {
  /** Where `dest` will finally be (renamed there): the base of Windows junction targets. Default `dest`. */
  finalDest?: string;
  platform?: NodeJS.Platform;
  /**
   * The modification time every unpacked file gets (default: now, once).
   * One time for all: the JaVaFo engine recompiles its daemon when the
   * `.class` is older than the `.java` (src/lib/pairing/javafo-engine.ts), and
   * written one after the other the `.class` (sorted first) would be.
   */
  mtime?: Date;
  /** Called after each finished entry with the number of entries done so far. */
  onEntry?: (done: number) => void;
  /** Files written at the same time (default `UNPACK_CONCURRENCY`). */
  concurrency?: number;
}

/**
 * Files written at the same time. On Windows every new file is scanned by
 * the antivirus when it is closed, which dominates the first start
 * (finding 28); overlapping those scans is what makes it faster. Measured in
 * the Windows test machine: docs/plans/offline-single-binary.md, "Phase 2 result".
 */
export const UNPACK_CONCURRENCY = 16;
/** At most this many bytes of finished-but-unwritten files are held in memory. */
export const UNPACK_MAX_PENDING_BYTES = 64 * 1024 * 1024;

/** Writes one file: exclusive create, one write, the fixed time, the mode; closed in any case. */
async function writeEntry(target: string, data: Buffer, executable: boolean, mtime: Date): Promise<void> {
  const handle = await fsp.open(target, "wx", executable ? 0o755 : 0o644);
  try {
    if (data.length > 0) await handle.writeFile(data);
    await handle.utimes(mtime, mtime);
    if (executable) {
      try {
        await handle.chmod(0o755);
      } catch {
        // No POSIX modes (Windows).
      }
    }
  } finally {
    await handle.close();
  }
}

/**
 * Unpacks a compressed archive into `dest` (which must exist), streaming.
 * Every path is checked again (a damaged or hostile archive cannot write
 * outside `dest`). Throws on a bad magic, a truncated archive or trailing
 * bytes. Each file is collected whole and written with one call; up to
 * `concurrency` files are written at the same time (bounded in bytes too).
 */
export async function unpackArchive(compressed: Uint8Array, dest: string, options: UnpackOptions = {}): Promise<UnpackResult> {
  const root = path.resolve(dest);
  const finalRoot = path.resolve(options.finalDest ?? dest);
  const platform = options.platform ?? process.platform;
  const mtime = options.mtime ?? new Date();
  const concurrency = Math.max(1, options.concurrency ?? UNPACK_CONCURRENCY);
  const madeDirs = new Set<string>();
  const ensureDir = (dir: string) => {
    if (madeDirs.has(dir)) return;
    mkdirSync(dir, { recursive: true });
    madeDirs.add(dir);
  };

  let state: "head" | "index" | "files" = "head";
  let pending = Buffer.alloc(0);
  let indexLength = 0;
  let entries: ArchiveEntry[] = [];
  let current = -1;
  let remaining = 0;
  let parts: Buffer[] = [];
  let target = "";
  let bytes = 0;
  let done = 0;

  // The write pool: finished files waiting for / being written.
  const inFlight = new Set<Promise<void>>();
  let inFlightBytes = 0;
  let failure: unknown = null;
  const finished = () => {
    done += 1;
    options.onEntry?.(done);
  };
  const submit = async (file: string, data: Buffer, executable: boolean) => {
    while (inFlight.size >= concurrency || (inFlightBytes > 0 && inFlightBytes + data.length > UNPACK_MAX_PENDING_BYTES)) {
      await Promise.race(inFlight);
    }
    if (failure) throw failure;
    inFlightBytes += data.length;
    const task: Promise<void> = writeEntry(file, data, executable, mtime)
      .then(finished, (err) => {
        failure ??= err;
      })
      .finally(() => {
        inFlightBytes -= data.length;
        inFlight.delete(task);
      });
    inFlight.add(task);
  };

  /** Moves to the next entry; returns a file to write when one was completed without bytes. */
  const openNext = async () => {
    for (;;) {
      current += 1;
      if (current >= entries.length) return;
      const entry = entries[current];
      const problem = archivePathProblem(entry.p);
      if (problem) throw new Error(`archive: ${entry.p}: ${problem}`);
      target = path.resolve(root, ...entry.p.split("/"));
      if (!target.startsWith(root + path.sep)) throw new Error(`archive: ${entry.p} leaves the target directory`);
      ensureDir(path.dirname(target));
      if (entry.l !== undefined) {
        const linkProblem = linkTargetProblem(entry.p, entry.l);
        if (linkProblem || entry.s !== 0) throw new Error(`archive: ${entry.p}: ${linkProblem ?? "a link carries no bytes"}`);
        if (platform === "win32") {
          const finalLink = path.resolve(finalRoot, ...entry.p.split("/"));
          symlinkSync(path.resolve(path.dirname(finalLink), ...entry.l.split("/")), target, "junction");
        } else {
          symlinkSync(entry.l, target, "dir");
        }
        finished();
        continue;
      }
      parts = [];
      remaining = entry.s;
      if (remaining > 0) return;
      await submit(target, Buffer.alloc(0), entry.x === 1);
    }
  };

  const consume = async (chunk: Buffer) => {
    let buf = pending.length > 0 ? Buffer.concat([pending, chunk]) : chunk;
    pending = Buffer.alloc(0);
    for (;;) {
      if (state === "head") {
        if (buf.length < ARCHIVE_MAGIC.length + 4) break;
        if (buf.toString("ascii", 0, ARCHIVE_MAGIC.length) !== ARCHIVE_MAGIC) throw new Error("archive: bad magic");
        indexLength = buf.readUInt32BE(ARCHIVE_MAGIC.length);
        buf = buf.subarray(ARCHIVE_MAGIC.length + 4);
        state = "index";
      } else if (state === "index") {
        if (buf.length < indexLength) break;
        const index = JSON.parse(buf.toString("utf8", 0, indexLength)) as ArchiveIndex;
        if (!index || !Array.isArray(index.files)) throw new Error("archive: bad index");
        entries = index.files;
        buf = buf.subarray(indexLength);
        state = "files";
        await openNext();
      } else {
        if (current >= entries.length) {
          if (buf.length > 0) throw new Error("archive: trailing bytes");
          break;
        }
        if (buf.length === 0) break;
        const take = Math.min(remaining, buf.length);
        // copied: the decompressor may reuse its output buffers
        parts.push(Buffer.from(buf.subarray(0, take)));
        bytes += take;
        remaining -= take;
        buf = buf.subarray(take);
        if (remaining === 0) {
          const entry = entries[current];
          await submit(target, parts.length === 1 ? parts[0] : Buffer.concat(parts), entry.x === 1);
          parts = [];
          await openNext();
        }
      }
      if (failure) throw failure;
    }
    if (buf.length > 0) pending = Buffer.from(buf);
  };

  try {
    const stream = Readable.from([Buffer.from(compressed.buffer, compressed.byteOffset, compressed.byteLength)]).pipe(
      createBrotliDecompress(),
    );
    for await (const chunk of stream) await consume(chunk as Buffer);
    if ((state as string) !== "files" || current < entries.length || pending.length > 0) throw new Error("archive: truncated");
  } finally {
    await Promise.allSettled([...inFlight]);
  }
  if (failure) throw failure;
  return { files: entries.length, bytes };
}
