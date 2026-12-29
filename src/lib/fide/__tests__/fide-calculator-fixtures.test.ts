// Real fixtures from FIDE's official online rating-change calculator
// (docs/plans/fide-endorsement.md, Workstream C — resolves the TODO that
// lived in elo-change-b02-exact.test.ts).
//
// Source + download date: fixtures/real/fide-calculator/README.md. Each raw
// response prints the per-game change K · (W − We) unrounded; the test
// parametrizes over expectations.json.
//
// Conformance classes (see the README):
//  - "match": our computeEloChange must reproduce the calculator exactly.
//  - "table-drift": inside the known FIDE_TABLE transcription drift for
//    dp ≥ 207 (RISK-016, fide-tables-conformance.test.ts) — pinned it.fails
//    until the triaged table fix; the fixture is the target value.
//  - "calculator-lags-regulation": the online calculator contradicts current
//    B.02 (it still 400-caps players rated 2650+; Art. 8.3.1 effective
//    1 Oct 2025 exempts them) — the test asserts our regulation-conform
//    value and documents the calculator's stale one.

import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { computeEloChange } from "../elo-change";

interface CalculatorCase {
  file: string;
  ro: number;
  rc: number;
  w: number;
  k: number;
  /** The change the official calculator printed (unrounded). */
  deltaRaw: number;
  conformance: "match" | "table-drift" | "calculator-lags-regulation";
  /** For calculator-lags-regulation: the B.02-conform value we must produce. */
  regulationDeltaRaw?: number;
}

const fixtureDir = path.resolve(__dirname, "fixtures/real/fide-calculator");
const expectations = JSON.parse(
  fs.readFileSync(path.join(fixtureDir, "expectations.json"), "utf-8"),
) as { cases: CalculatorCase[] };

function computedDeltaRaw(c: CalculatorCase): number {
  const snap = computeEloChange({
    ratingOld: c.ro,
    kFactor: c.k,
    games: [{ opponentRating: c.rc, score: c.w, isForfeit: false, isBye: false }],
  });
  return snap.deltaRaw;
}

const label = (c: CalculatorCase) =>
  `Ro=${c.ro} Rc=${c.rc} W=${c.w} K=${c.k} → ${c.deltaRaw >= 0 ? "+" : ""}${c.deltaRaw}`;

describe("FIDE online calculator fixtures — raw responses parse to expectations.json", () => {
  it.each(expectations.cases)("$file pins deltaRaw $deltaRaw", (c) => {
    const raw = fs.readFileSync(path.join(fixtureDir, c.file), "utf-8");
    const m = raw.match(/Rating Change is:.*?>([+-][\d.]+)</);
    expect(m, `no rating change found in ${c.file}`).not.toBeNull();
    expect(Number(m![1])).toBeCloseTo(c.deltaRaw, 6);
  });
});

describe("computeEloChange vs the official calculator", () => {
  const matches = expectations.cases.filter((c) => c.conformance === "match");
  const drifts = expectations.cases.filter(
    (c) => c.conformance === "table-drift",
  );
  const stale = expectations.cases.filter(
    (c) => c.conformance === "calculator-lags-regulation",
  );

  it.each(matches)("matches: %#", (c) => {
    expect(computedDeltaRaw(c), label(c)).toBeCloseTo(c.deltaRaw, 6);
  });

  // Former FIDE_TABLE drift (RISK-016), fixed with the official Table 8.1.2.
  it.each(drifts)("table-drift (RISK-016, fixed): %#", (c) => {
    expect(computedDeltaRaw(c), label(c)).toBeCloseTo(c.deltaRaw, 6);
  });

  it.each(stale)(
    "calculator lags B.02 Art. 8.3.1 (2650+ exemption): %#",
    (c) => {
      const ours = computedDeltaRaw(c);
      // We must NOT reproduce the stale capped value…
      expect(ours, label(c)).not.toBeCloseTo(c.deltaRaw, 6);
      // …and must produce the regulation-conform one (as our current table
      // computes it — see driftNote in expectations.json).
      expect(ours).toBeCloseTo(c.regulationDeltaRaw!, 6);
    },
  );
});
