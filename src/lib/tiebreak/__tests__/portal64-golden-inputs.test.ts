/**
 * Staleness of the Portal64 goldens without the oracle (final review M7).
 * The oracle itself needs docker and a private Portal64 checkout, so CI never
 * runs it (`npm run portal64:check` / `RUN_PORTAL64_DIFF=1` do, by hand). What
 * a plain `npm test` can check is the other half: each golden
 * (`fixtures/real/portal64/*.json` here, in src/lib/pairing and in
 * src/lib/team) answers exactly the inputs `scripts/portal64-oracle/generate.ts`
 * produces today. `run.ts` stores their SHA-256 in `meta.inputsSha256` when it
 * records; a generator changed without re-recording fails here, and so does a
 * golden whose recorded inputs were edited by hand.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  GOLDENS,
  PAIRING_COMPUTED_BITS,
  canonicalJson,
  goldenInputs,
  inputsHash,
  recordedInputs,
  type OracleName,
} from "../../../../scripts/portal64-oracle/generate";

type Golden = Parameters<typeof recordedInputs>[0] & { meta: { oracle: string; inputsSha256?: string } };
const load = (oracle: OracleName) => JSON.parse(readFileSync(GOLDENS[oracle], "utf8")) as Golden;

describe.each(Object.keys(GOLDENS) as OracleName[])("Portal64 golden %s: recorded for today's generated inputs", (oracle) => {
  const golden = load(oracle);

  it("carries the hash of its inputs", () => {
    expect(golden.meta.oracle).toBe(oracle);
    expect(golden.meta.inputsSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("the generator produces the inputs the golden was recorded for (else: npx tsx scripts/portal64-oracle/run.ts)", () => {
    expect(inputsHash(goldenInputs(oracle)), "generate.ts changed: re-record the golden").toBe(golden.meta.inputsSha256);
  });

  it("the golden holds exactly those inputs", () => {
    expect(inputsHash(recordedInputs(golden))).toBe(golden.meta.inputsSha256);
  });
});

describe("Portal64 golden inputs: the hash", () => {
  it("does not depend on key order, and changes with any value", () => {
    const a = { cases: [{ id: "x", input: { teams: 4, mode: 1 } }] };
    const b = { cases: [{ input: { mode: 1, teams: 4 }, id: "x" }] };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(inputsHash(a)).toBe(inputsHash(b));
    expect(inputsHash({ cases: [{ id: "x", input: { teams: 4, mode: 2 } }] })).not.toBe(inputsHash(a));
  });
});

describe("Portal64 pairing golden: no hard-coded table of pairing.php (final review B4)", () => {
  it("records only the modes pairing.php computes (no Bundesliga or Nuber table, no table from the database)", () => {
    const modes = new Set(goldenInputs("pairing").cases.map((c) => (c.input as { mode: number }).mode));
    for (const mode of modes) expect(mode & ~PAIRING_COMPUTED_BITS, `mode ${mode}`).toBe(0);
    const recorded = new Set((load("pairing").cases ?? []).map((c) => (c.input as { mode: number }).mode));
    expect([...recorded].sort((a, b) => a - b)).toEqual([...modes].sort((a, b) => a - b));
  });
});
