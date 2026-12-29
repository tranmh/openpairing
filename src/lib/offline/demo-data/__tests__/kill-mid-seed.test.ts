/**
 * A demo-data load killed half-way (the program closed, the computer off)
 * leaves nothing behind that "Remove demo data" cannot remove
 * (docs/plans/offline-single-binary.md, Phase 2c): a child process loads the
 * seed into a throwaway data directory and is killed (SIGKILL) mid-seed;
 * this process then opens the same directory, sees the load as
 * `incomplete`, removes it, and every table holds the rows it held before
 * the load (the child's baseline).
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const dataDir = mkdtempSync(path.join(os.tmpdir(), "op-demo-kill-"));
const CHILD = path.join(__dirname, "kill-mid-seed.child.ts");

interface ChildRun {
  baseline: Record<string, number>;
  doneAtKill: number;
}

/**
 * Runs the child, which stops the load at its first statement after `atLeast`
 * tournaments (finding 100: the child's own pause, so the kill never races
 * the end of the load), waits for its `PAUSED`, then SIGKILLs it.
 */
function loadAndKill(atLeast: number): Promise<ChildRun> {
  return new Promise((resolve, reject) => {
    // `node --import tsx`, ONE process: the tsx CLI runs the script in a child node of its own, and a
    // SIGKILL of the CLI left that worker running (orphaned, found in the Phase 5 gate fixes).
    const child = spawn(process.execPath, ["--import", "tsx", CHILD], {
      env: { ...process.env, OPENPAIRING_PROFILE: "offline", OPENPAIRING_DATA_DIR: dataDir, KILL_MID_SEED_PAUSE_AT: String(atLeast) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let baseline: Record<string, number> | null = null;
    let buffer = "";
    let stderr = "";
    let killedAt: number | null = null;
    let loadedFirst = false;
    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line.startsWith("BASELINE ")) baseline = JSON.parse(line.slice(9));
        if (line.startsWith("PAUSED ") && killedAt === null) {
          killedAt = Number(line.slice(7));
          child.kill("SIGKILL");
        }
        if (line.startsWith("STATUS ") && killedAt === null && JSON.parse(line.slice(7)).state === "loaded") {
          loadedFirst = true; // cannot happen with the pause; kept as a loud failure
          child.kill("SIGKILL");
        }
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("exit", (_code, signal) => {
      if (loadedFirst) reject(new Error("the load finished before the pause"));
      else if (signal === "SIGKILL" && baseline && killedAt !== null) resolve({ baseline, doneAtKill: killedAt });
      else reject(new Error(`child ended without the kill (signal ${signal}): ${stderr.slice(-2000)}`));
    });
  });
}

afterAll(() => {
  rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("demo data killed mid-seed", () => {
  it("shows as incomplete after a restart and is removed completely", async () => {
    const { baseline, doneAtKill } = await loadAndKill(5);
    expect(doneAtKill).toBeGreaterThanOrEqual(5);

    // "Restart": this process opens the same data directory.
    vi.stubEnv("OPENPAIRING_PROFILE", "offline");
    vi.stubEnv("OPENPAIRING_DATA_DIR", dataDir);
    const { db } = await import("@/lib/db");
    const service = await import("../service");
    const { countEveryTable } = await import("./table-counts");
    try {
      expect((await db.tournament.count()) > 0).toBe(true);
      const status = await service.demoDataStatus();
      expect(status.state).toBe("incomplete");
      // A second load is refused until the remains are removed.
      await expect(service.startDemoDataLoad("anyone")).resolves.toEqual({ started: false, reason: "exists" });

      let done: Promise<void> | undefined;
      const outcome = await service.startDemoDataRemoval({ confirmChanged: false }, (p) => {
        done = p;
      });
      expect(outcome).toEqual({ started: true });
      await done;
      expect((await service.demoDataStatus()).state).toBe("none");
      expect(await countEveryTable(db)).toEqual(baseline);
    } finally {
      await db.$disconnect();
    }
  }, 300_000);
});
