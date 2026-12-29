/**
 * bbpPairings gets its TRF files relative to their directory, which is its
 * working directory (bbp-engine.ts `runBbpPairings`): the Windows
 * bbpPairings.exe opens no path with non-ASCII letters, and the temporary
 * directory is under the user profile (docs/plans/offline-single-binary.md,
 * Phase 2). No binary runs: child_process and fs are mocked.
 */
import { EventEmitter } from "node:events";
import os from "node:os";
import path from "node:path";

const execFileMock = vi.fn();
vi.mock("node:child_process", () => ({ execFile: (...args: unknown[]) => execFileMock(...args) }));
const writeFileMock = vi.fn();
vi.mock("node:fs/promises", () => ({
  writeFile: (...args: unknown[]) => writeFileMock(...args),
  readFile: async () => "2\n1 2\n3 4\n",
  unlink: async () => {},
  access: async () => {},
}));

import { BbpPairingsEngine } from "../bbp-engine";

beforeEach(() => {
  vi.clearAllMocks();
  writeFileMock.mockResolvedValue(undefined);
  execFileMock.mockImplementation((_bin: string, _args: string[], _opts: unknown, cb: (e: null, o: string, s: string) => void) => {
    setImmediate(() => cb(null, "", ""));
    return new EventEmitter();
  });
});
afterEach(() => vi.unstubAllEnvs());

const input = { players: [1, 2, 3, 4].map((i) => ({ id: `p${i}`, rating: 2000 - i })), gameHistory: [] };

it("runs in the temporary directory and names the files without it", async () => {
  const tmp = path.join(os.tmpdir(), "Jürgen Müller", "tmp");
  vi.stubEnv("TMPDIR", tmp);
  vi.stubEnv("TEMP", tmp);
  vi.stubEnv("TMP", tmp);
  await new BbpPairingsEngine().generatePairings(input);
  const [, args, opts] = execFileMock.mock.calls[0] as [string, string[], { cwd: string }];
  expect(opts.cwd).toBe(tmp);
  expect(args[1]).toMatch(/^bbp-input-[0-9a-f-]+\.trf$/);
  expect(args[3]).toMatch(/^bbp-output-[0-9a-f-]+\.trf$/);
  // the file written is the one named, in that directory
  expect(writeFileMock.mock.calls[0][0]).toBe(path.join(tmp, args[1]));
});
