/**
 * The pairing engines with a temporary directory whose path has blanks and
 * non-ASCII letters (docs/plans/offline-single-binary.md, Phase 2): the
 * binary's launcher points the server's temporary files at
 * `<home>/tmp`, under the user's profile — on Windows e.g.
 * `C:\Users\Jürgen Müller\AppData\Local\OpenPairing\tmp`. Both engines get
 * their TRF files there by path: bbpPairings as process arguments, JaVaFo
 * through its daemon's request line ("inputPath -p outputPath"), which split
 * at every blank before (src/lib/pairing/JaVaFoDaemon.java `requestArgs`).
 *
 * Real engines (bin/bbpPairings, bin/javafo.jar, java + javac): skipped
 * where they are not installed.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PairingInput } from "@/lib/pairing/types";

const binDir = path.join(process.cwd(), "bin");
const bbp = path.join(binDir, process.platform === "win32" ? "bbpPairings.exe" : "bbpPairings");
const jar = path.join(binDir, "javafo.jar");

function hasJava(): boolean {
  try {
    execFileSync("java", ["-version"], { stdio: "pipe" });
    execFileSync("javac", ["-version"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

const input: PairingInput = {
  players: Array.from({ length: 8 }, (_, i) => ({ id: `p${i + 1}`, rating: 2200 - i * 50 })),
  gameHistory: [],
};

let base: string;
let tmp: string;

beforeEach(() => {
  base = mkdtempSync(path.join(os.tmpdir(), "op-engine-path-"));
  tmp = path.join(base, "Jürgen Müller", "App Data", "tmp");
  mkdirSync(tmp, { recursive: true });
  // os.tmpdir() reads these at each call.
  vi.stubEnv("TMPDIR", tmp);
  vi.stubEnv("TEMP", tmp);
  vi.stubEnv("TMP", tmp);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

function expectFullRound(out: Awaited<ReturnType<import("@/lib/pairing/types").PairingEngine["generatePairings"]>>) {
  expect(out.pairings).toHaveLength(4);
  const seated = out.pairings.flatMap((p) => [p.white, p.black]).sort();
  expect(seated).toEqual(input.players.map((p) => p.id).sort());
}

describe.skipIf(!existsSync(bbp))("bbpPairings with blanks and umlauts in the temporary path", () => {
  it("pairs round 1 and leaves no TRF file behind", async () => {
    expect(os.tmpdir()).toBe(tmp);
    vi.stubEnv("BBP_PAIRINGS_PATH", bbp);
    const { BbpPairingsEngine } = await import("@/lib/pairing/bbp-engine");
    expectFullRound(await new BbpPairingsEngine().generatePairings(input));
    expect(readdirSync(tmp)).toEqual([]);
  });
});

describe.skipIf(!existsSync(jar) || !hasJava())("JaVaFo with blanks and umlauts in the temporary path", () => {
  it("pairs round 1 through the daemon and leaves no TRF file behind", async () => {
    expect(os.tmpdir()).toBe(tmp);
    vi.stubEnv("JAVAFO_PATH", jar);
    vi.resetModules();
    const { JaVaFoEngine } = await import("@/lib/pairing/javafo-engine");
    expectFullRound(await new JaVaFoEngine().generatePairings(input));
    expect(readdirSync(tmp).filter((f) => f.endsWith(".trf"))).toEqual([]);
  }, 60_000);
});
