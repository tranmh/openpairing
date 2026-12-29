/**
 * Runs scripts/__tests__/bootstrap-deploy.test.sh inside `npm test`: the decisions of
 * scripts/bootstrap-deploy.sh (packages, what to do about the Windows test VM), the pure
 * parts of scripts/offline/winvm/vm-common.sh (evaluation end, data directory), the VM
 * scripts on an empty data directory, and the guard that no committed file names a
 * /home/<user> path. No root, no network, no VM.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";

const script = path.join(__dirname, "bootstrap-deploy.test.sh");

describe("scripts/bootstrap-deploy.sh and the Windows test VM scripts", () => {
  it("pass their shell test", () => {
    const run = spawnSync("bash", [script], { encoding: "utf8", timeout: 120_000 });
    const output = `${run.stdout}\n${run.stderr}`;
    expect(output, output).toMatch(/bootstrap-deploy: \d+ passed, 0 failed/);
    expect(run.status, output).toBe(0);
  });
});
