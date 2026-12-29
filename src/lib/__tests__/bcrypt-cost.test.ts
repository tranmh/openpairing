import { describe, it, expect } from "vitest";
import { join } from "path";
import { execSync } from "child_process";

/**
 * Regression guard: every bcrypt.hash callsite must use a cost factor of
 * at least 12. Cost 10 was the legacy default and meets the floor for
 * pre-2024 deployments; 12 is the modern recommendation for new systems
 * (≈ 250 ms per hash on commodity CPUs in 2026, balancing user latency
 * against attacker GPU advantage).
 */

const MIN_COST = 12;

describe("bcrypt cost factor at every callsite", () => {
  it("every bcrypt.hash(...) uses cost >= 12", () => {
    // Find every TS source file that imports / uses bcrypt.
    // We grep from the repo root excluding generated/test paths.
    const cwd = join(__dirname, "..", "..", "..");
    const out = execSync(
      'grep -rn "bcrypt\\.hash" src --include="*.ts" --include="*.tsx" || true',
      { cwd, encoding: "utf-8" },
    );
    const lines = out.split("\n").filter((l) => l && !l.includes("__tests__"));
    expect(lines.length, "no bcrypt.hash callsites found — test is stale").toBeGreaterThan(0);

    for (const line of lines) {
      // Format is "path:lineno:  ...bcrypt.hash(<arg>, <cost>)..."
      const match = line.match(/bcrypt\.hash\s*\([^,]+,\s*(\d+)\s*\)/);
      expect(match, `Could not parse cost from: ${line}`).not.toBeNull();
      const cost = parseInt(match![1], 10);
      expect(
        cost,
        `bcrypt.hash cost ${cost} below the floor (${MIN_COST}) at: ${line}`,
      ).toBeGreaterThanOrEqual(MIN_COST);
    }
  });
});
