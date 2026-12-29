import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "@echecs/trf";
import { TournamentType } from "@/generated/prisma/client";
import { preprocessAltFormByes } from "../preprocess";
import { correctParsedBirthDates } from "../correct-birthdate";
import { validateTrfStructure } from "../validation";
import { trfToTournamentInput } from "../transform";

interface FixtureExpectation {
  players: number;
  rounds: number;
  /** Distinct round numbers actually appearing in player results. Defaults to `rounds` if absent. */
  roundsWithData?: number;
  version: "TRF16" | "TRF26";
  type: "SWISS" | "ROUND_ROBIN" | "TEAM_SWISS" | "TEAM_RR";
  shouldImport: boolean;
  rejectReason?: string;
  maxWarnings?: number;
  expectedWarningCodes?: string[];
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
      continue; // folders without expectations.json (e.g. swiss-manager, swisschess gaps)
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
    it(`[${fx.producer}] ${fx.file}: parses + ${fx.expected.shouldImport ? "imports" : "rejects"} per expectations`, () => {
      const text = readFileSync(fx.path, "utf-8");
      const preprocessed = preprocessAltFormByes(text);
      const errors: string[] = [];
      const trf = parse(preprocessed, {
        onError: (e) => errors.push(e.message),
      });

      expect(trf, `parse should not return null for ${fx.file}`).not.toBeNull();
      expect(errors, `parse errors for ${fx.file}`).toEqual([]);
      expect(trf!.players.length).toBe(fx.expected.players);
      expect(trf!.rounds).toBe(fx.expected.rounds);
      expect(trf!.version).toBe(fx.expected.version);

      // Mirror the production import path: repair the parser's off-by-one
      // birth-date column. This also guards against the upstream bug regressing
      // — a mangled 3-digit "year" would surface here on every real fixture.
      correctParsedBirthDates(preprocessed, trf!);
      for (const p of trf!.players) {
        if (p.birthDate && /^\d/.test(p.birthDate)) {
          expect(
            p.birthDate,
            `birth date for player ${p.pairingNumber} in ${fx.file} lost its leading digit`,
          ).toMatch(/^\d{4}/);
        }
      }

      const validation = validateTrfStructure(trf!);

      if (!fx.expected.shouldImport) {
        expect(validation.ok).toBe(false);
        if (fx.expected.rejectReason) {
          expect(validation.error?.code).toBe(fx.expected.rejectReason);
        }
        return;
      }

      expect(validation.ok, `validation should pass for ${fx.file}: ${validation.error?.message}`).toBe(true);

      const input = trfToTournamentInput(trf!);
      expect(input.players.length).toBe(fx.expected.players);

      const expectedType =
        fx.expected.type === "SWISS" ? TournamentType.SWISS : TournamentType.ROUND_ROBIN;
      expect(input.tournament.type).toBe(expectedType);

      const expectedRoundsWithData = fx.expected.roundsWithData ?? fx.expected.rounds;
      expect(
        input.rounds.length,
        `expected ${expectedRoundsWithData} rounds with data in ${fx.file}, got ${input.rounds.length}`,
      ).toBe(expectedRoundsWithData);
      // tournament.rounds should track actual data rounds (per the import contract).
      expect(input.tournament.rounds).toBe(expectedRoundsWithData);

      if (fx.expected.maxWarnings !== undefined) {
        expect(input.warnings.length).toBeLessThanOrEqual(fx.expected.maxWarnings);
      }

      if (fx.expected.expectedWarningCodes) {
        for (const code of fx.expected.expectedWarningCodes) {
          expect(
            input.warnings.some((w) => w.code === code),
            `expected at least one warning with code ${code} in ${fx.file}`,
          ).toBe(true);
        }
      }
    });
  }
});
