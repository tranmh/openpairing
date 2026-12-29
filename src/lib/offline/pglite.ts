/**
 * PGlite (PostgreSQL in WASM, in-process) for the offline profile
 * (docs/plans/offline-single-binary.md). One instance per process: PGlite is
 * a single session, so every caller shares it.
 */
import { fsyncSync, mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { NodeFS } from "@electric-sql/pglite/nodefs";
import type { MigrationExecutor, MigrationQueryable } from "./migrate";

/**
 * Write-ahead-log settings added to PGlite's start parameters (finding 6).
 * PGlite runs PostgreSQL in single-user mode: no checkpointer, so the log
 * grows until an explicit CHECKPOINT, and PostgreSQL's defaults then keep the
 * old segments as recycled future ones (up to `max_wal_size`, 1 GB) — a
 * million-row rating-list load left 576 MB behind for a 218 MB table.
 * Without recycling and with a small size the CHECKPOINT returns the log to
 * one 16 MB segment (measured: data directory 821 MB → 261 MB). Segments
 * an older data directory already recycled are used up first, never grown.
 */
export const PGLITE_WAL_PARAMS = ["-c", "wal_recycle=off", "-c", "min_wal_size=32MB", "-c", "max_wal_size=64MB"] as const;

/**
 * Durability (finding 10). PGlite's default start parameters turn fsync off
 * (`-F`); the offline database is the tournament's only copy on the laptop,
 * so it starts with fsync on, `synchronous_commit` and `full_page_writes`
 * pinned on, and `wal_sync_method=fsync`.
 *
 * Why `fsync` as the WAL method: in PGlite's Emscripten build (0.6.3)
 * `fdatasync()` (PostgreSQL's default WAL method on Linux) is a stub that
 * returns 0 without touching the file, and `fsync()` reaches the file
 * system's `stream_ops.fsync` — which Emscripten's NODEFS does not define, so
 * it is a no-op as well. `DurableNodeFS` below adds it (`fs.fsyncSync` on the
 * real descriptor: `fsync(2)` on Linux, `FlushFileBuffers` on Windows). Both
 * together make PostgreSQL's own flush points (WAL at commit, data files and
 * directories at a checkpoint, durable renames) real.
 */
export const PGLITE_DURABILITY_PARAMS = [
  "-c",
  "fsync=on",
  "-c",
  "synchronous_commit=on",
  "-c",
  "full_page_writes=on",
  "-c",
  "wal_sync_method=fsync",
] as const;

/** PGlite's start parameters without its fsync-off switch, plus ours. */
export function pgliteStartParams(defaults: readonly string[] = PGlite.defaultStartParams): string[] {
  return [...defaults.filter((p) => p !== "-F"), ...PGLITE_DURABILITY_PARAMS, ...PGLITE_WAL_PARAMS];
}

/** Emscripten's errno numbers (not the host's) that `fd_sync` hands back to PostgreSQL. */
const EMSCRIPTEN_EINVAL = 28;
const EMSCRIPTEN_EIO = 29;

interface EmscriptenModule {
  FS: { isDir(mode: number): boolean; ErrnoError: new (errno: number) => Error };
  NODEFS: { stream_ops: Record<string, unknown> };
}
interface NodefsStream {
  nfd?: number;
  node: { mode: number };
}

/**
 * PGlite's Node file system with a real `fsync`. A failed fsync of a file is
 * EIO to PostgreSQL (which then stops rather than trust the data); a
 * directory that cannot be synced (Windows cannot open one) is EINVAL, which
 * PostgreSQL ignores for directories (`fsync_fname_ext`). `fsyncCalls`
 * counts them, for the tests.
 */
export class DurableNodeFS extends NodeFS {
  fsyncCalls = 0;

  override async init(...args: Parameters<NodeFS["init"]>): ReturnType<NodeFS["init"]> {
    const result = await super.init(...args);
    const preRun = (result.emscriptenOpts.preRun ?? []) as ((m: EmscriptenModule) => void)[];
    result.emscriptenOpts.preRun = [
      ...preRun,
      (m: EmscriptenModule) => {
        m.NODEFS.stream_ops.fsync = (stream: NodefsStream) => {
          this.fsyncCalls += 1;
          if (stream.nfd === undefined) throw new m.FS.ErrnoError(EMSCRIPTEN_EINVAL);
          try {
            fsyncSync(stream.nfd);
          } catch {
            throw new m.FS.ErrnoError(m.FS.isDir(stream.node.mode) ? EMSCRIPTEN_EINVAL : EMSCRIPTEN_EIO);
          }
          return 0;
        };
      },
    ];
    return result;
  }
}

/** Opens (or creates) the database in `dataDir` with the extensions the migrations need. */
export async function openPGlite(dataDir: string): Promise<PGlite> {
  const inMemory = dataDir.startsWith("memory://");
  if (!inMemory) mkdirSync(dataDir, { recursive: true });
  const pg = await PGlite.create({
    ...(inMemory ? { dataDir } : { fs: new DurableNodeFS(dataDir) }),
    extensions: { pg_trgm },
    startParams: pgliteStartParams(),
  });
  return pg;
}

interface PGliteLike {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
}

function queryable(pg: PGliteLike): MigrationQueryable {
  return {
    query: <T>(sql: string, params?: unknown[]) => pg.query<T>(sql, params),
    exec: (sql: string) => pg.exec(sql),
  };
}

/** The migration runner's executor over a PGlite instance. */
export function pgliteMigrationExecutor(pg: PGlite): MigrationExecutor {
  return {
    ...queryable(pg),
    transaction: (fn) => pg.transaction((tx) => fn(queryable(tx))),
  };
}
