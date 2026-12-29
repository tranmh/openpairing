/**
 * Opt-in live mode of the Portal64 oracle (scripts/portal64-oracle/README.md):
 * `RUN_PORTAL64_DIFF=1 npx vitest run src/lib/tiebreak/__tests__/portal64-oracle-live.test.ts`
 * re-runs Portal64's PHP code (docker: php:7.4-cli + MariaDB 10.6, the
 * checkout in PORTAL64_DIR mounted read-only) on the generated inputs and
 * fails if any recorded golden (`fixtures/real/portal64/*.json` here, in
 * src/lib/pairing and in src/lib/team) differs from what the oracle answers
 * now. Skipped otherwise: a normal `npm test` needs no PHP, docker or network.
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const LIVE = process.env.RUN_PORTAL64_DIFF === "1";
const ROOT = join(__dirname, "../../../..");

describe.skipIf(!LIVE)("Portal64 oracle, live (RUN_PORTAL64_DIFF=1)", () => {
  it(
    "the recorded goldens are what Portal64 answers today",
    () => {
      const run = spawnSync("npx", ["tsx", "scripts/portal64-oracle/run.ts", "--check"], {
        cwd: ROOT,
        encoding: "utf8",
        env: process.env,
        maxBuffer: 64 * 1024 * 1024,
      });
      expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    },
    20 * 60 * 1000,
  );
});
