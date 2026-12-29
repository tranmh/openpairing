/**
 * Source scan of the SWT overwrite sink (overwrite.ts): the rows of the
 * file's rounds and rosters come from the pure builders of overwrite-rows.ts,
 * which throw on a reference they cannot resolve. The sink never resolves a
 * pairing number itself (a skipped pairing, a black turned into a bye or a
 * non-null assertion would drop or corrupt a game instead of aborting).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = readFileSync(join(__dirname, "..", "overwrite.ts"), "utf-8");

describe("overwrite.ts builds its rows only through overwrite-rows.ts", () => {
  it("uses the throwing builders", () => {
    expect(SRC).toMatch(/individualRoundRows\(/);
    expect(SRC).toMatch(/teamRoundRows\(/);
    expect(SRC).toMatch(/teamRosterRows\(/);
  });

  it("never skips a pairing or resolves a pairing number or team rank by hand", () => {
    expect(SRC).not.toMatch(/if \(!white\) continue/);
    expect(SRC).not.toMatch(/playerId\.get\([^)]*\)\s*\?\?\s*null/);
    expect(SRC).not.toMatch(/playerId\.get\([^)]*\)!/);
    expect(SRC).not.toMatch(/teamId\.get\([^)]*\)!/);
  });
});
