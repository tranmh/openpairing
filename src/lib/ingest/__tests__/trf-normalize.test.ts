import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeTrfText } from "../trf-normalize";

const TRF_FIXTURES = join(__dirname, "../../trf/__tests__/fixtures");

function read(rel: string): string {
  return readFileSync(join(TRF_FIXTURES, rel), "utf-8");
}

describe("normalizeTrfText", () => {
  test("normalizes a valid individual TRF into a tournament input", () => {
    const result = normalizeTrfText(read("crafted/fully-played.trf"), {
      ratedFide: false,
      ratedNational: false,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input.players.length).toBeGreaterThan(0);
    expect(result.input.rounds.length).toBeGreaterThan(0);
    // Every pairing references a starting/pairing number that exists among players.
    const pairingNumbers = new Set(result.input.players.map((p) => p.pairingNumber));
    for (const round of result.input.rounds) {
      for (const pair of round.pairings) {
        expect(pairingNumbers.has(pair.whitePairingNumber)).toBe(true);
      }
    }
  });

  test("passes through rated flags", () => {
    const result = normalizeTrfText(read("crafted/fully-played.trf"), {
      ratedFide: true,
      ratedNational: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input.tournament.ratedFide).toBe(true);
    expect(result.input.tournament.ratedNational).toBe(true);
  });

  test("rejects a team TRF with a TEAM_TOURNAMENT code", () => {
    const result = normalizeTrfText(read("real/echecs-trf/trf26_team.trf"), {
      ratedFide: false,
      ratedNational: false,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.stage).toBe("structure");
    if (result.stage !== "structure") return;
    expect(result.code).toBe("TEAM_TOURNAMENT");
  });

  test("rejects a knockout TRF with a KNOCKOUT_TOURNAMENT code", () => {
    const result = normalizeTrfText(read("crafted/knockout.trf"), {
      ratedFide: false,
      ratedNational: false,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.stage).toBe("structure");
    if (result.stage !== "structure") return;
    expect(result.code).toBe("KNOCKOUT_TOURNAMENT");
  });

  test("returns a parse failure for garbage input", () => {
    const result = normalizeTrfText("this is not a TRF file at all\n\x00\x01", {
      ratedFide: false,
      ratedNational: false,
    });
    // Either the parser errors (stage: parse) or the structure check rejects an
    // empty player set — both are non-ok. Assert it never silently succeeds.
    expect(result.ok).toBe(false);
  });
});
