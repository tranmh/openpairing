/**
 * Unit tests for the PURE parts of bbp-engine.ts: binary-path resolution,
 * argument building (--dutch / --burstein, -p output), the exit-code →
 * message mapping, stderr detail extraction, timeout handling, TRF hand-off
 * and temp-file cleanup. The bbpPairings binary is NEVER spawned —
 * node:child_process and node:fs/promises are fully mocked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "node:events";
import type { PairingInput } from "../types";

// ---- mocks ---------------------------------------------------------------

const execFileMock = vi.fn();
vi.mock("node:child_process", () => ({
  execFile: (...args: unknown[]) => execFileMock(...args),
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

import { BbpPairingsEngine } from "../bbp-engine";

type ExecError = (Error & { code?: number | string; killed?: boolean }) | null;

/** Configure execFile to complete with the given error/stderr. */
function execFileCompletes(error: ExecError, stderr = "") {
  execFileMock.mockImplementation(
    (
      _bin: string,
      _args: string[],
      _opts: unknown,
      cb: (e: ExecError, stdout: string, stderr: string) => void
    ) => {
      setImmediate(() => cb(error, "", stderr));
      return new EventEmitter();
    }
  );
}

function makeInput(playerCount = 4, overrides: Partial<PairingInput> = {}): PairingInput {
  return {
    players: Array.from({ length: playerCount }, (_, i) => ({
      id: `p${i + 1}`,
      rating: 2000 - i * 10,
    })),
    gameHistory: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  accessMock.mockResolvedValue(undefined);
  writeFileMock.mockResolvedValue(undefined);
  unlinkMock.mockResolvedValue(undefined);
  // Valid engine output: 2 boards, 1v2 and 3v4.
  readFileMock.mockResolvedValue("2\n1 2\n3 4\n");
  execFileCompletes(null);
  // The failure path logs the whole TRF — keep test output clean.
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

// ---- binary resolution ----------------------------------------------------

describe("binary path resolution", () => {
  it("throws the install hint when the binary is missing, without invoking it", async () => {
    accessMock.mockRejectedValue(new Error("ENOENT"));
    await expect(new BbpPairingsEngine().generatePairings(makeInput())).rejects.toThrow(
      "bbpPairings binary not found — run `npm run install-bbp`"
    );
    expect(execFileMock).not.toHaveBeenCalled();
  });

  it("honours BBP_PAIRINGS_PATH over the default bin/ location", async () => {
    vi.stubEnv("BBP_PAIRINGS_PATH", "/opt/engines/bbpPairings");
    await new BbpPairingsEngine().generatePairings(makeInput());
    expect(accessMock).toHaveBeenCalledWith("/opt/engines/bbpPairings");
    expect(execFileMock.mock.calls[0][0]).toBe("/opt/engines/bbpPairings");
  });

  it("defaults to bin/bbpPairings under the cwd", async () => {
    await new BbpPairingsEngine().generatePairings(makeInput());
    const binary = execFileMock.mock.calls[0][0] as string;
    expect(binary).toBe(`${process.cwd()}/bin/bbpPairings`);
  });
});

// ---- argument building ----------------------------------------------------

describe("argument building", () => {
  it("passes --dutch by default plus input path and -p output path", async () => {
    await new BbpPairingsEngine().generatePairings(makeInput());
    const args = execFileMock.mock.calls[0][1] as string[];
    expect(args[0]).toBe("--dutch");
    expect(args[1]).toMatch(/bbp-input-[0-9a-f-]+\.trf$/);
    expect(args[2]).toBe("-p");
    expect(args[3]).toMatch(/bbp-output-[0-9a-f-]+\.trf$/);
    // Same UUID for input and output of one invocation.
    const uuid = (s: string) => s.match(/(?:input|output)-([0-9a-f-]+)\.trf$/)![1];
    expect(uuid(args[1])).toBe(uuid(args[3]));
  });

  it("passes --burstein when controls.algorithm is BURSTEIN", async () => {
    await new BbpPairingsEngine().generatePairings(
      makeInput(4, { controls: { algorithm: "BURSTEIN" } })
    );
    expect((execFileMock.mock.calls[0][1] as string[])[0]).toBe("--burstein");
  });

  it("writes the TRF owner-only (0o600) before invoking the engine", async () => {
    await new BbpPairingsEngine().generatePairings(makeInput());
    const [path, content, opts] = writeFileMock.mock.calls[0] as [
      string,
      string,
      { encoding: string; mode: number },
    ];
    expect(path).toMatch(/bbp-input-.*\.trf$/);
    expect(content).toContain("XXR");
    expect(content).toContain("001"); // player lines
    expect(opts).toEqual({ encoding: "utf-8", mode: 0o600 });
  });
});

// ---- output parsing / success path -----------------------------------------

describe("success path", () => {
  it("parses the engine output back to database IDs, filling the bye for the one unlisted player", async () => {
    readFileMock.mockResolvedValue("1\n1 3\n");
    const out = await new BbpPairingsEngine().generatePairings(makeInput(3));
    expect(out.pairings).toEqual([{ white: "p1", black: "p3" }]);
    // p2 is not listed → the round's one bye.
    expect(out.byes).toEqual([{ player: "p2" }]);
  });

  it("refuses an answer leaving two active players unlisted (C.04.1: one bye at most)", async () => {
    readFileMock.mockResolvedValue("1\n1 3\n");
    await expect(new BbpPairingsEngine().generatePairings(makeInput(4))).rejects.toThrow(
      /Pairing incomplete/,
    );
  });

  it("does not grant the fallback bye to withdrawn players", async () => {
    readFileMock.mockResolvedValue("1\n1 2\n");
    const input = makeInput(4);
    input.players[3] = { ...input.players[3], withdrawn: true };
    const out = await new BbpPairingsEngine().generatePairings(input);
    expect(out.byes).toEqual([{ player: "p3" }]);
  });

  it("cleans up both temp files after success", async () => {
    await new BbpPairingsEngine().generatePairings(makeInput());
    const unlinked = unlinkMock.mock.calls.map((c) => c[0] as string);
    expect(unlinked.some((p) => /bbp-input-.*\.trf$/.test(p))).toBe(true);
    expect(unlinked.some((p) => /bbp-output-.*\.trf$/.test(p))).toBe(true);
  });

  it("generatePairingsWithTrf injects cumulative scores into the team TRF", async () => {
    const input = makeInput(2);
    const scores = new Map([
      ["p1", 2.5],
      ["p2", 1],
    ]);
    await new BbpPairingsEngine().generatePairingsWithTrf(input, scores);
    const content = writeFileMock.mock.calls[0][1] as string;
    // Points column of the team lines carries the injected scores.
    expect(content).toContain("2.5");
    expect(content).toContain("Team 1");
  });
});

// ---- error mapping ----------------------------------------------------------

describe("exit-code and error mapping", () => {
  const engine = () => new BbpPairingsEngine();

  it("maps exit code 1 to the no-valid-pairing message", async () => {
    const err = Object.assign(new Error("exit 1"), { code: 1 });
    execFileCompletes(err);
    await expect(engine().generatePairings(makeInput())).rejects.toThrow(
      /^No valid pairing exists for this round\./
    );
  });

  it("appends the stderr detail and strips the 'Error while parsing <file>:' prefix", async () => {
    const err = Object.assign(new Error("exit 3"), { code: 3 });
    execFileCompletes(err, "Error while parsing /tmp/bbp-input-x.trf: bad rating on line 5");
    await expect(engine().generatePairings(makeInput())).rejects.toThrow(
      "Invalid pairing request: the tournament data is malformed. Check that all players have valid ratings and the tournament configuration is complete. (bad rating on line 5)"
    );
  });

  it("maps exit code 4 to the capacity message", async () => {
    const err = Object.assign(new Error("exit 4"), { code: 4 });
    execFileCompletes(err);
    await expect(engine().generatePairings(makeInput())).rejects.toThrow(
      "The number of players exceeds the pairing engine's capacity."
    );
  });

  it("reports a timeout when the process was killed", async () => {
    const err = Object.assign(new Error("killed"), { killed: true });
    execFileCompletes(err);
    await expect(engine().generatePairings(makeInput())).rejects.toThrow(
      "Pairing engine timed out"
    );
  });

  it("falls back to trimmed stderr for unknown errors", async () => {
    const err = Object.assign(new Error("spawn failure"), { code: "ENOENT" });
    execFileCompletes(err, "  something exploded \n");
    await expect(engine().generatePairings(makeInput())).rejects.toThrow(
      "something exploded"
    );
  });

  it("falls back to the error message when stderr is empty", async () => {
    const err = Object.assign(new Error("spawn failure"), { code: "ENOENT" });
    execFileCompletes(err, "");
    await expect(engine().generatePairings(makeInput())).rejects.toThrow("spawn failure");
  });

  it("still unlinks both temp files when the engine fails", async () => {
    const err = Object.assign(new Error("exit 2"), { code: 2 });
    execFileCompletes(err);
    await expect(engine().generatePairings(makeInput())).rejects.toThrow(
      "Unexpected error in pairing engine"
    );
    expect(unlinkMock).toHaveBeenCalledTimes(2);
  });

  it("propagates a parse error for empty engine output", async () => {
    readFileMock.mockResolvedValue("");
    await expect(engine().generatePairings(makeInput())).rejects.toThrow(
      "Failed to parse pairing output: empty output"
    );
  });
});
