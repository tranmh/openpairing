import { describe, test, expect, vi, beforeEach } from "vitest";
import { EventEmitter } from "node:events";

// Hoisted so vi.mock factories (which run before module imports) can see them.
const { spawnMock, statSyncMock, mkdirSyncMock, createWriteStreamMock, createGzipMock } =
  vi.hoisted(() => ({
    spawnMock: vi.fn(),
    statSyncMock: vi.fn(),
    mkdirSyncMock: vi.fn(),
    createWriteStreamMock: vi.fn(),
    createGzipMock: vi.fn(),
  }));

vi.mock("node:child_process", () => ({ spawn: spawnMock }));
vi.mock("node:fs", () => ({
  statSync: statSyncMock,
  mkdirSync: mkdirSyncMock,
  createWriteStream: createWriteStreamMock,
}));
vi.mock("node:zlib", () => ({ createGzip: createGzipMock }));

import { runDbBackup } from "../db-backup";

interface FakeProc extends EventEmitter {
  stdout: EventEmitter & { pipe: (next: unknown) => unknown };
  stderr: EventEmitter;
  killed?: boolean;
}

function makeFakeProc(): FakeProc {
  const stdout = Object.assign(new EventEmitter(), {
    pipe: vi.fn(function (this: unknown, next: { pipe?: unknown }) {
      // Return the destination so .pipe() chains, like real Readable.
      return next as { pipe: unknown };
    }),
  });
  const stderr = new EventEmitter();
  return Object.assign(new EventEmitter(), { stdout, stderr }) as FakeProc;
}

function makeFakeWriteStream(): EventEmitter & { pipe?: unknown } {
  return new EventEmitter();
}

beforeEach(() => {
  vi.clearAllMocks();
  spawnMock.mockReset();
  statSyncMock.mockReset();
  mkdirSyncMock.mockReset();
  createWriteStreamMock.mockReset();
  createGzipMock.mockReset();
  process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
  // Default: gzip is a passthrough EventEmitter that pipes to the next sink.
  createGzipMock.mockImplementation(() => {
    const gz = new EventEmitter();
    (gz as unknown as { pipe: (next: unknown) => unknown }).pipe = (next) =>
      next as { pipe: unknown };
    return gz;
  });
});

describe("runDbBackup", () => {
  test("spawns pg_dump as an array-arg invocation (no shell, no command interpolation)", async () => {
    // Security: the previous implementation invoked `bash -c "...${path}..."`,
    // making BACKUP_DIR a shell-injection vector. The new implementation
    // must spawn pg_dump directly with array args.
    const proc = makeFakeProc();
    spawnMock.mockReturnValue(proc);
    const out = makeFakeWriteStream();
    createWriteStreamMock.mockReturnValue(out);
    statSyncMock.mockReturnValue({ size: 1024 * 30 });

    const promise = runDbBackup(() => {});
    setImmediate(() => {
      proc.emit("close", 0);
      out.emit("close");
    });
    const result = await promise;

    expect(spawnMock).toHaveBeenCalledTimes(1);
    const [cmd, args] = spawnMock.mock.calls[0];
    expect(cmd).toBe("pg_dump");
    expect(Array.isArray(args)).toBe(true);
    expect(args).toContain("--no-owner");
    expect(args).toContain("--no-privileges");
    // CRITICAL: NO "bash" / "-c" / shell-string anywhere in the call.
    expect(cmd).not.toBe("bash");
    expect((args as string[]).join(" ")).not.toMatch(/\|/);
    expect((args as string[]).join(" ")).not.toMatch(/>/);

    expect(result.filename).toMatch(/^openpairing2_\d{8}_\d{6}\.sql\.gz$/);
    expect(result.sizeBytes).toBe(1024 * 30);
  });

  test("creates the output file via createWriteStream + createGzip pipeline", async () => {
    const proc = makeFakeProc();
    spawnMock.mockReturnValue(proc);
    const out = makeFakeWriteStream();
    createWriteStreamMock.mockReturnValue(out);
    statSyncMock.mockReturnValue({ size: 100 });

    const promise = runDbBackup(() => {});
    setImmediate(() => {
      proc.emit("close", 0);
      out.emit("close");
    });
    await promise;

    expect(createGzipMock).toHaveBeenCalledTimes(1);
    expect(createWriteStreamMock).toHaveBeenCalledTimes(1);
    const writePath = createWriteStreamMock.mock.calls[0][0] as string;
    expect(writePath).toMatch(/\/backups\/openpairing2_\d{8}_\d{6}\.sql\.gz$/);
  });

  test("forwards stderr lines through the log callback", async () => {
    const proc = makeFakeProc();
    spawnMock.mockReturnValue(proc);
    const out = makeFakeWriteStream();
    createWriteStreamMock.mockReturnValue(out);
    statSyncMock.mockReturnValue({ size: 100 });

    const lines: string[] = [];
    const promise = runDbBackup((line) => lines.push(line));

    proc.stderr.emit("data", Buffer.from("notice: about to vacuum\n"));
    setImmediate(() => {
      proc.emit("close", 0);
      out.emit("close");
    });
    await promise;

    expect(lines.some((l) => l.includes("notice: about to vacuum"))).toBe(true);
  });

  test("creates BACKUP_DIR if missing so a fresh dev box doesn't fail late", async () => {
    const proc = makeFakeProc();
    spawnMock.mockReturnValue(proc);
    const out = makeFakeWriteStream();
    createWriteStreamMock.mockReturnValue(out);
    statSyncMock.mockReturnValue({ size: 100 });

    const promise = runDbBackup(() => {});
    setImmediate(() => {
      proc.emit("close", 0);
      out.emit("close");
    });
    await promise;

    expect(mkdirSyncMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/backups|backups$/),
      { recursive: true },
    );
  });

  test("rejects when pg_dump exits non-zero (no longer relies on pipefail)", async () => {
    const proc = makeFakeProc();
    spawnMock.mockReturnValue(proc);
    const out = makeFakeWriteStream();
    createWriteStreamMock.mockReturnValue(out);

    const lines: string[] = [];
    const promise = runDbBackup((line) => lines.push(line));

    proc.stderr.emit("data", Buffer.from("FATAL: connection refused\n"));
    setImmediate(() => {
      proc.emit("close", 2);
      out.emit("close");
    });

    await expect(promise).rejects.toThrow(/exit code 2|pg_dump/i);
    expect(statSyncMock).not.toHaveBeenCalled();
  });

  test("rejects when DATABASE_URL is not set", async () => {
    const original = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      await expect(runDbBackup(() => {})).rejects.toThrow(/DATABASE_URL/i);
      expect(spawnMock).not.toHaveBeenCalled();
    } finally {
      process.env.DATABASE_URL = original;
    }
  });
});
