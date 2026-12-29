import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseMultiGamePgn } from "../parse";
import { matchGames } from "../match";
import type { CandidatePairing } from "../types";

interface FixtureExpectation {
  /** Number of complete games in the file. */
  games: number;
  /** Games whose movetext replays without an illegal-move error. Defaults to `games`. */
  legalGames?: number;
  /** Games carrying at least one %clk clock for either side. */
  gamesWithClocks?: number;
  /** Games with a decisive/drawn result tag. */
  finishedGames?: number;
  /** Games carrying a numeric Board tag. */
  gamesWithBoard?: number;
  /** Total plies across all games must reach this. */
  minTotalMoves?: number;
}

const REAL_DIR = join(__dirname, "fixtures/real");

function collectFixtures(): Array<{ producer: string; file: string; path: string; expected: FixtureExpectation }> {
  const out: Array<{ producer: string; file: string; path: string; expected: FixtureExpectation }> = [];
  for (const producer of readdirSync(REAL_DIR)) {
    const dir = join(REAL_DIR, producer);
    if (!statSync(dir).isDirectory()) continue;
    let expectations: Record<string, FixtureExpectation>;
    try {
      expectations = JSON.parse(readFileSync(join(dir, "expectations.json"), "utf-8"));
    } catch {
      continue; // producer folders documenting a fixture gap (README only)
    }
    for (const file of Object.keys(expectations)) {
      out.push({ producer, file, path: join(dir, file), expected: expectations[file]! });
    }
  }
  return out;
}

const fixtures = collectFixtures();

describe("Real-fixture smoke tests (one per producer file)", () => {
  if (fixtures.length === 0) {
    it.skip("no real fixtures discovered", () => {});
    return;
  }

  for (const fx of fixtures) {
    it(`[${fx.producer}] ${fx.file}: parses per expectations`, () => {
      const text = readFileSync(fx.path, "utf-8");
      const games = parseMultiGamePgn(text);

      expect(games.length, `game count in ${fx.file}`).toBe(fx.expected.games);

      const legal = games.filter((g) => g.error === null);
      expect(legal.length, `legal games in ${fx.file}`).toBe(fx.expected.legalGames ?? fx.expected.games);

      if (fx.expected.gamesWithClocks !== undefined) {
        const withClocks = games.filter((g) => g.whiteClockSec !== null || g.blackClockSec !== null);
        expect(withClocks.length, `games with clocks in ${fx.file}`).toBe(fx.expected.gamesWithClocks);
      }

      if (fx.expected.finishedGames !== undefined) {
        expect(games.filter((g) => g.resultTag !== null).length).toBe(fx.expected.finishedGames);
      }

      if (fx.expected.gamesWithBoard !== undefined) {
        expect(games.filter((g) => g.venueBoard !== null).length).toBe(fx.expected.gamesWithBoard);
      }

      if (fx.expected.minTotalMoves !== undefined) {
        const total = games.reduce((sum, g) => sum + g.moveCount, 0);
        expect(total).toBeGreaterThanOrEqual(fx.expected.minTotalMoves);
      }

      // Every real producer file must round-trip through the matcher when the
      // candidates are derived from its own games — sanity that real name
      // formats are matchable.
      const candidates: CandidatePairing[] = games
        .filter((g) => g.whiteName && g.blackName)
        .map((g, i) => ({
          id: `c${i}`,
          boardNumber: g.venueBoard ?? i + 1,
          whiteName: g.whiteName!,
          blackName: g.blackName!,
        }));
      const results = matchGames(
        games.filter((g) => g.whiteName && g.blackName),
        candidates,
      );
      expect(results.every((r) => r.status === "MATCHED")).toBe(true);
    });
  }
});
