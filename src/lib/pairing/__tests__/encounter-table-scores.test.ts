/**
 * Encounters (docs/plans/swiss-encounters.md): the engine pairs by the table
 * points handed in (`scoreHistory`), not by 1 / ½ / 0 per round. The real
 * bbpPairings binary; skipped where it is not installed.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { BbpPairingsEngine } from "@/lib/pairing/bbp-engine";

const available = existsSync(process.env.BBP_PAIRINGS_PATH ?? path.join(process.cwd(), "bin", "bbpPairings"));

it.skipIf(!available)("pairs the score groups of the table, not those of the encounters won", async () => {
  const players = Array.from({ length: 8 }, (_, i) => ({ id: `p${i + 1}`, rating: 2000 - i * 10 }));
  // Round 1: p1–p5, p2–p6, p3–p7, p4–p8, all won by the first named: 3 : 0, 3 : 0, 2 : 1, 2 : 1.
  const gameHistory = [[1, 2, 3, 4].map((n) => ({ white: `p${n}`, black: `p${n + 4}`, result: 1 as const }))];
  const table = new Map(Object.entries({ p1: 3, p2: 3, p3: 2, p4: 2, p7: 1, p8: 1, p5: 0, p6: 0 }));
  const out = await new BbpPairingsEngine().generatePairings({
    players,
    gameHistory,
    controls: { totalRounds: 5 },
    scoreHistory: [new Map(), table],
  });
  expect(out.pairings.map((p) => [p.white, p.black].sort().join("-")).sort()).toEqual(["p1-p2", "p3-p4", "p5-p6", "p7-p8"]);
});
