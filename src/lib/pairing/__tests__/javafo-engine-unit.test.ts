/**
 * Unit tests for the PURE parts of javafo-engine.ts: java/jar path
 * resolution, the Java-availability and compile error paths, the daemon
 * request line format, marker-protocol parsing (READY / OK / ERROR /
 * chatter) and temp-file cleanup. NO JVM is ever spawned — child_process,
 * fs and fs/promises are fully mocked and the "daemon" is a scripted
 * PassThrough stream.
 *
 * The engine keeps module-level daemon state, so every test re-imports a
 * fresh module via vi.resetModules().
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { PairingInput } from "../types";

// ---- mocks ---------------------------------------------------------------

const spawnMock = vi.fn();
const execFileSyncMock = vi.fn();
vi.mock("node:child_process", () => ({
  spawn: (...args: unknown[]) => spawnMock(...args),
  execFileSync: (...args: unknown[]) => execFileSyncMock(...args),
}));

const writeFileMock = vi.fn();
const readFileMock = vi.fn();
const unlinkMock = vi.fn();
const accessMock = vi.fn();
vi.mock("node:fs/promises", () => ({
  writeFile: (...args: unknown[]) => writeFileMock(...args),
  readFile: (...args: unknown[]) => readFileMock(...args),
  unlink: (...args: unknown[]) => unlinkMock(...args),
  access: (...args: unknown[]) => accessMock(...args),
}));

const existsSyncMock = vi.fn();
const statSyncMock = vi.fn();
vi.mock("node:fs", () => ({
  existsSync: (...args: unknown[]) => existsSyncMock(...args),
  statSync: (...args: unknown[]) => statSyncMock(...args),
}));

class FakeDaemon extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  kill = vi.fn();
  stdin: { writable: boolean; write: ReturnType<typeof vi.fn> };

  constructor(respond: (line: string, proc: FakeDaemon) => void) {
    super();
    this.stdin = {
      writable: true,
      write: vi.fn((line: string) => {
        setImmediate(() => respond(line, this));
        return true;
      }),
    };
  }
}

/** Script the next spawn: emit READY, then answer each request with `reply`. */
function scriptDaemon(reply: string | ((line: string) => string)) {
  spawnMock.mockImplementation(() => {
    const proc = new FakeDaemon((line, p) => {
      const out = typeof reply === "function" ? reply(line) : reply;
      p.stdout.write(out);
    });
    proc.stdout.write("JaVaFo diagnostic chatter\n##JAVAFO-DAEMON-READY##\n");
    return proc;
  });
}

function makeInput(playerCount = 2): PairingInput {
  return {
    players: Array.from({ length: playerCount }, (_, i) => ({
      id: `p${i + 1}`,
      rating: 2000 - i * 10,
    })),
    gameHistory: [],
  };
}

async function freshEngine() {
  vi.resetModules();
  const mod = await import("../javafo-engine");
  return new mod.JaVaFoEngine();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  execFileSyncMock.mockReturnValue(Buffer.from("")); // java -version + javac OK
  accessMock.mockResolvedValue(undefined);
  writeFileMock.mockResolvedValue(undefined);
  unlinkMock.mockResolvedValue(undefined);
  readFileMock.mockResolvedValue("1\n1 2\n");
  existsSyncMock.mockReturnValue(true);
  // .class (mtime 2000) newer than .java (mtime 1000) → no recompilation.
  statSyncMock.mockImplementation((p: string) => ({
    mtimeMs: p.endsWith(".class") ? 2000 : 1000,
  }));
  scriptDaemon("##JAVAFO-DAEMON-OK##\n");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

// ---- preflight failures -----------------------------------------------------

describe("environment preflight", () => {
  it("throws the JRE hint when `java -version` fails, without spawning anything", async () => {
    execFileSyncMock.mockImplementation(() => {
      throw new Error("not found");
    });
    const engine = await freshEngine();
    await expect(engine.generatePairings(makeInput())).rejects.toThrow(
      "JaVaFo requires Java Runtime Environment — install Java 8+ and ensure `java` is on your PATH"
    );
    expect(execFileSyncMock).toHaveBeenCalledWith(
      "java",
      ["-version"],
      expect.objectContaining({ stdio: "pipe" })
    );
    expect(spawnMock).not.toHaveBeenCalled();
    expect(writeFileMock).not.toHaveBeenCalled();
  });

  it("throws the install hint when javafo.jar is missing", async () => {
    accessMock.mockRejectedValue(new Error("ENOENT"));
    const engine = await freshEngine();
    await expect(engine.generatePairings(makeInput())).rejects.toThrow(
      "javafo.jar not found — run `npm run install-javafo`"
    );
    expect(accessMock).toHaveBeenCalledWith(`${process.cwd()}/bin/javafo.jar`);
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("honours JAVAFO_PATH and JAVA_PATH overrides", async () => {
    vi.stubEnv("JAVAFO_PATH", "/opt/javafo.jar");
    vi.stubEnv("JAVA_PATH", "/usr/lib/jvm/java-21/bin/java");
    const engine = await freshEngine();
    await engine.generatePairings(makeInput());
    expect(accessMock).toHaveBeenCalledWith("/opt/javafo.jar");
    expect(execFileSyncMock).toHaveBeenCalledWith(
      "/usr/lib/jvm/java-21/bin/java",
      ["-version"],
      expect.anything()
    );
    // spawn(javaPath, ["-cp", classDir, "JaVaFoDaemon", jarPath])
    const [javaPath, spawnArgs] = spawnMock.mock.calls[0] as [string, string[]];
    expect(javaPath).toBe("/usr/lib/jvm/java-21/bin/java");
    expect(spawnArgs[0]).toBe("-cp");
    expect(spawnArgs[2]).toBe("JaVaFoDaemon");
    expect(spawnArgs[3]).toBe("/opt/javafo.jar");
  });

  it("surfaces a javac failure as a compile error and still cleans up temp files", async () => {
    existsSyncMock.mockReturnValue(false); // .class missing → must compile
    execFileSyncMock.mockImplementation((_cmd: string, args: string[]) => {
      if (args[0] === "-version") return Buffer.from("");
      throw new Error("javac exploded");
    });
    const engine = await freshEngine();
    await expect(engine.generatePairings(makeInput())).rejects.toThrow(
      /Failed to compile JaVaFoDaemon\.java: javac exploded/
    );
    expect(spawnMock).not.toHaveBeenCalled();
    expect(unlinkMock).toHaveBeenCalledTimes(2); // input + output
  });

  it("skips recompilation when the .class is fresh (only `java -version` runs)", async () => {
    const engine = await freshEngine();
    await engine.generatePairings(makeInput());
    expect(execFileSyncMock).toHaveBeenCalledTimes(1);
    expect(execFileSyncMock.mock.calls[0][1]).toEqual(["-version"]);
  });

  it("recompiles when the .class is older than the .java source", async () => {
    statSyncMock.mockImplementation((p: string) => ({
      mtimeMs: p.endsWith(".class") ? 500 : 1000, // stale class
    }));
    const engine = await freshEngine();
    await engine.generatePairings(makeInput());
    const javacCall = execFileSyncMock.mock.calls.find(
      (c) => (c[1] as string[])[0]?.endsWith("JaVaFoDaemon.java")
    );
    expect(javacCall).toBeDefined();
    expect(javacCall![0]).toBe("javac");
  });
});

// ---- daemon protocol --------------------------------------------------------

describe("daemon request/response protocol", () => {
  it("writes the TRF owner-only, sends '<input> -p <output>' and parses the OK result", async () => {
    const engine = await freshEngine();
    const out = await engine.generatePairings(makeInput(2));

    const [inputPath, content, opts] = writeFileMock.mock.calls[0] as [
      string,
      string,
      { encoding: string; mode: number },
    ];
    expect(inputPath).toMatch(/javafo-input-[0-9a-f-]+\.trf$/);
    expect(content).toContain("XXR");
    expect(opts).toEqual({ encoding: "utf-8", mode: 0o600 });

    const proc = spawnMock.mock.results[0].value as FakeDaemon;
    const request = proc.stdin.write.mock.calls[0][0] as string;
    expect(request).toBe(
      `${inputPath} -p ${inputPath.replace("javafo-input-", "javafo-output-")}\n`
    );

    expect(out.pairings).toEqual([{ white: "p1", black: "p2" }]);
    expect(out.byes).toEqual([]);
    expect(unlinkMock).toHaveBeenCalledTimes(2);
  });

  it("ignores non-marker chatter lines and resolves on the OK marker", async () => {
    scriptDaemon("random JaVaFo output\nanother line\n##JAVAFO-DAEMON-OK##\n");
    const engine = await freshEngine();
    const out = await engine.generatePairings(makeInput(2));
    expect(out.pairings).toHaveLength(1);
  });

  it("rejects with the daemon's detail on an ERROR marker and still cleans up", async () => {
    scriptDaemon("##JAVAFO-DAEMON-ERROR## no valid pairing for this round\n");
    const engine = await freshEngine();
    await expect(engine.generatePairings(makeInput())).rejects.toThrow(
      "JaVaFo pairing failed: no valid pairing for this round"
    );
    expect(unlinkMock).toHaveBeenCalledTimes(2);
  });

  it("attaches the daemon's stderr of the failed request to the thrown error", async () => {
    // JaVaFo writes its diagnostics (stack traces, TRF parse errors) to
    // stderr; the ERROR marker alone often says little. The engine keeps a
    // bounded tail and attaches it, like bbp-engine.ts does with bbpPairings.
    spawnMock.mockImplementation(() => {
      const proc = new FakeDaemon((_line, p) => {
        p.stderr.write("java.lang.IllegalStateException: bad XXR line 7\n");
        setImmediate(() => p.stdout.write("##JAVAFO-DAEMON-ERROR## pairing failed\n"));
      });
      proc.stdout.write("##JAVAFO-DAEMON-READY##\n");
      return proc;
    });
    const engine = await freshEngine();
    await expect(engine.generatePairings(makeInput())).rejects.toThrow(
      /JaVaFo pairing failed: pairing failed[\s\S]*IllegalStateException: bad XXR line 7/,
    );
  });

  it("keeps only a bounded tail of stderr, and only the failed request's output", async () => {
    let call = 0;
    spawnMock.mockImplementation(() => {
      const proc = new FakeDaemon((_line, p) => {
        call += 1;
        if (call === 1) {
          // Chatter of an earlier, successful request must not leak into
          // the next error.
          p.stderr.write("old warning from request one\n");
          setImmediate(() => p.stdout.write("##JAVAFO-DAEMON-OK##\n"));
          return;
        }
        p.stderr.write("x".repeat(20_000) + "TAIL-END\n");
        setImmediate(() => p.stdout.write("##JAVAFO-DAEMON-ERROR## boom\n"));
      });
      proc.stdout.write("##JAVAFO-DAEMON-READY##\n");
      return proc;
    });
    const engine = await freshEngine();
    await engine.generatePairings(makeInput());
    const err = await engine.generatePairings(makeInput()).then(
      () => null,
      (e: Error) => e,
    );
    expect(err).toBeInstanceOf(Error);
    expect(err!.message).toContain("TAIL-END");
    expect(err!.message).not.toContain("old warning from request one");
    expect(err!.message.length).toBeLessThan(4_000);
  });

  it("reuses the running daemon for subsequent requests (single spawn)", async () => {
    const engine = await freshEngine();
    await engine.generatePairings(makeInput());
    await engine.generatePairings(makeInput());
    expect(spawnMock).toHaveBeenCalledTimes(1);
  });

  it("generatePairingsWithTrf routes the team TRF through the same daemon protocol", async () => {
    const engine = await freshEngine();
    const input = makeInput(2);
    const scores = new Map([
      ["p1", 3.5],
      ["p2", 2],
    ]);
    const out = await engine.generatePairingsWithTrf(input, scores);
    const content = writeFileMock.mock.calls[0][1] as string;
    expect(content).toContain("Team 1");
    expect(content).toContain("3.5");
    expect(out.pairings).toEqual([{ white: "p1", black: "p2" }]);
  });
});
