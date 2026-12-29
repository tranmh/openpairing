/**
 * Full disk (docs/plans/offline-single-binary.md, Phase 5 C). Measured on a
 * size-limited tmpfs: when PostgreSQL cannot extend a table it answers an
 * ERROR and PGlite goes on (reads, and writes again after space was freed);
 * but when the disk fills while PostgreSQL creates a new write-ahead-log
 * segment (`pg_wal/xlogtemp.N`, 16 MB, during any write) it stops inside a
 * critical section, and PGlite then never answers again — every page of the
 * app hangs until a restart. So the binary never lets the disk run that
 * low: below `minFreeBytes` (default 100 MB: a WAL segment, `max_wal_size`'s
 * headroom and a large request) every request that may write is refused
 * with an explanation (HTTP 507, `/api/offline/disk-full`), before any
 * handler runs — reads, prints and exports go on, nothing is written, and
 * saving works again at the next request after space was freed (no restart).
 *
 * Pure apart from `freeBytes` (one `statfs`, cached for 2 s).
 */
import { statfsSync } from "node:fs";

export const MIN_FREE_BYTES = 100 * 1_048_576;
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
export const DISK_FULL_PATH = "/api/offline/disk-full";

/** Writes that free space or must stay possible (signing in; removing the demo data; cancelling a restore). */
const ALLOWED: readonly { method: string; prefix: string }[] = [
  { method: "*", prefix: "/api/auth/" },
  { method: "DELETE", prefix: "/api/offline/demo-data" },
  { method: "DELETE", prefix: "/api/offline/local/backups" },
];

/** The threshold: `OPENPAIRING_MIN_FREE_MB` (tests) or 100 MB. */
export function minFreeBytes(env: Record<string, string | undefined> = process.env): number {
  const mb = Number(env.OPENPAIRING_MIN_FREE_MB);
  return Number.isFinite(mb) && mb >= 0 && env.OPENPAIRING_MIN_FREE_MB !== undefined && env.OPENPAIRING_MIN_FREE_MB !== "" ? mb * 1_048_576 : MIN_FREE_BYTES;
}

/** Whether this request must be refused: it may write, and the disk is below the threshold. */
export function refuseForDisk(method: string, pathname: string, free: number | null, min: number): boolean {
  if (free === null || free >= min) return false;
  const m = method.toUpperCase();
  if (SAFE.has(m)) return false;
  if (pathname === DISK_FULL_PATH) return false;
  return !ALLOWED.some((a) => (a.method === "*" || a.method === m) && pathname.startsWith(a.prefix));
}

let cache: { dir: string; at: number; free: number | null } | null = null;

/** Free bytes for this user on the disk of `dir`, read now (null when it cannot be read: never refuse on that). */
export function readFreeBytes(dir: string): number | null {
  try {
    const s = statfsSync(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

/** `readFreeBytes`, cached for 2 s (the proxy asks on every write request). */
export function freeBytes(dir: string, now: number = Date.now()): number | null {
  if (cache && cache.dir === dir && now - cache.at >= 0 && now - cache.at < 2000) return cache.free;
  const free = readFreeBytes(dir);
  cache = { dir, at: now, free };
  return free;
}

/** For tests: forget the cached reading. */
export function resetDiskCache(): void {
  cache = null;
}
