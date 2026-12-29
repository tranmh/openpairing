import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Every starting rank a transaction hands out is read under the Tournament
 * row (src/lib/starting-rank.ts; Altbach FINDING-11, follow-up F-A1): a
 * `max(startingRank)` read anywhere else — before the lock, as the move and
 * the team routes did — lets a concurrent entry take the same number.
 */
const ROOT = join(__dirname, "..", "..");
const ALLOWED = new Set(["lib/starting-rank.ts"]);

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === "__tests__" || name === "generated" || name === "node_modules") continue;
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe("starting-rank allocation sites", () => {
  it("no max(startingRank) is read outside src/lib/starting-rank.ts", () => {
    const offenders = sources(ROOT)
      .filter((path) => !ALLOWED.has(relative(ROOT, path)))
      .filter((path) => /_max:\s*\{\s*startingRank:\s*true/.test(readFileSync(path, "utf8")))
      .map((path) => relative(ROOT, path));
    expect(offenders).toEqual([]);
  });

  // The player move settles the destination's ranks after it holds the
  // Tournament rows: driven through the handler in
  // app/api/tournaments/[id]/__tests__/route-characterization/player-move-plans
  // ("starting-rank-sites: …").
});
