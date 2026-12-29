import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { parseSwiXml, previewSwiXml, mapSwiResult } from "../swi";
import { parseBsb281, previewBsb281 } from "../bsb281";

/**
 * One parametrized smoke test per real-producer file for both legacy
 * portal64godwz formats (SWI-XML and BSB281), driven by
 * `fixtures/real/<producer>/expectations.json` — same shape as
 * `src/lib/trf/__tests__/real-fixtures-smoke.test.ts`.
 */

interface SwiExpectation {
  format: "swi";
  tournamentName: string;
  location?: string;
  date?: string;
  players: number;
  pairings: number;
  previewTotalRecords: number;
  firstResult?: string;
  errors: number;
  warnings: number;
}

interface Bsb281Expectation {
  format: "bsb281";
  entries: number;
  recordsSkipped: number;
  previewTotalRecords: number;
  first: { nationalId: string; name: string; rating: number; federation: string };
}

type FixtureExpectation = SwiExpectation | Bsb281Expectation;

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
      continue;
    }
    for (const file of Object.keys(expectations)) {
      out.push({ producer, file, path: join(dir, file), expected: expectations[file]! });
    }
  }
  return out;
}

const fixtures = collectFixtures();

describe("Real-fixture smoke tests (SWI-XML + BSB281, one per producer file)", () => {
  if (fixtures.length === 0) {
    it.skip("no real fixtures discovered", () => {});
    return;
  }

  for (const fx of fixtures) {
    it(`[${fx.producer}] ${fx.file} (${fx.expected.format})`, () => {
      const content = readFileSync(fx.path, "utf-8");

      if (fx.expected.format === "swi") {
        const expected = fx.expected;
        expect(extname(fx.file)).toBe(".swi");

        const preview = previewSwiXml(content);
        expect(preview.totalRecords).toBe(expected.previewTotalRecords);
        expect(preview.errors).toEqual([]);

        const result = parseSwiXml(content);
        expect(result.errors).toHaveLength(expected.errors);
        expect(result.warnings).toHaveLength(expected.warnings);
        expect(result.tournament.name).toBe(expected.tournamentName);
        if (expected.location) expect(result.tournament.location).toBe(expected.location);
        if (expected.date) expect(result.tournament.dateFrom).toBe(expected.date);
        expect(result.players).toHaveLength(expected.players);
        const totalPairings = result.rounds.reduce((n, r) => n + r.pairings.length, 0);
        expect(totalPairings).toBe(expected.pairings);
        if (expected.firstResult !== undefined && totalPairings > 0) {
          const expectedMapped = mapSwiResult(expected.firstResult);
          expect(result.rounds[0]?.pairings[0]?.result).toBe(expectedMapped.result);
        }
        return;
      }

      const expected = fx.expected;
      expect(extname(fx.file)).toBe(".bsb");

      const preview = previewBsb281(content);
      expect(preview.totalRecords).toBe(expected.previewTotalRecords);

      const result = parseBsb281(content);
      expect(result.entries).toHaveLength(expected.entries);
      expect(result.recordsSkipped).toBe(expected.recordsSkipped);
      expect(result.entries[0]).toMatchObject({
        nationalId: expected.first.nationalId,
        name: expected.first.name,
        rating: expected.first.rating,
        federation: expected.first.federation,
      });
    });
  }
});
