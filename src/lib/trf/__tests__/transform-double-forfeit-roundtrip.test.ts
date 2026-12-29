import { describe, it, expect } from "vitest";
import { parse } from "@echecs/trf";
import { GameResult } from "@/generated/prisma/client";
import { buildTrfExport } from "@/lib/export/trf-export";
import { trfToTournamentInput } from "../transform";

/**
 * RISK: a double forfeit does not survive the repo's own TRF export→import
 * round trip.
 *
 * The exporter encodes DOUBLE_FORFEIT as result '-' on BOTH player rows with
 * the opponent listed (trf-export.ts gameResultToPlayedCode) — which is the
 * correct TRF16 encoding: each player lost by forfeit. On import, however,
 * mapTrfResult reads a with-opponent '-' as "the OTHER player won by forfeit",
 * so white's row maps to BLACK_WIN_FORFEIT and black's row to
 * WHITE_WIN_FORFEIT. The canonicalizer (lower pairing number wins) then stores
 * BLACK_WIN_FORFEIT — the black player gains a full point that neither player
 * scored in the source event — and emits a spurious ASYMMETRIC_RESULT warning.
 * Flagged in docs/qa/test-audit.md (RISK-020); fixed: `assemblePairings`
 * reads a '-' / 'L' on both rows as DOUBLE_FORFEIT, without the warning.
 */

const tournament = {
  name: "Roundtrip Cup",
  city: "Berlin",
  federation: "GER",
  chiefArbiter: null,
  deputyArbiter: null,
  dateFrom: new Date("2026-03-15"),
  dateTo: new Date("2026-03-15"),
  timeControl: "90'+30''",
  rounds: 1,
  remarks: null,
};

const players = [
  {
    id: "p1",
    name: "White, Walter",
    startingRank: 1,
    title: null,
    ratingInternational: 2000,
    fideId: "1000001",
    birthDate: null,
    federation: "GER",
    sex: "m",
  },
  {
    id: "p2",
    name: "Black, Bertha",
    startingRank: 2,
    title: null,
    ratingInternational: 1990,
    fideId: "1000002",
    birthDate: null,
    federation: "GER",
    sex: "f",
  },
];

const roundsWith = (result: string) => [
  {
    roundNumber: 1,
    pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result }],
  },
];

const roundTrip = (result: string) => {
  const trf = buildTrfExport(tournament, players, roundsWith(result));
  const parsed = parse(trf);
  if (!parsed) throw new Error("round-trip parse failed");
  return { trf, input: trfToTournamentInput(parsed) };
};

describe("TRF export→import round trip of forfeit results", () => {
  it("preserves a single forfeit win (WHITE_WIN_FORFEIT) without warnings", () => {
    const { input } = roundTrip("WHITE_WIN_FORFEIT");
    expect(input.rounds[0]!.pairings).toHaveLength(1);
    const pairing = input.rounds[0]!.pairings[0]!;
    expect(pairing.whitePairingNumber).toBe(1);
    expect(pairing.blackPairingNumber).toBe(2);
    expect(pairing.result).toBe(GameResult.WHITE_WIN_FORFEIT);
    expect(input.warnings.some((w) => w.code === "ASYMMETRIC_RESULT")).toBe(false);
  });

  it("preserves a single forfeit loss of white (BLACK_WIN_FORFEIT) without warnings", () => {
    const { input } = roundTrip("BLACK_WIN_FORFEIT");
    const pairing = input.rounds[0]!.pairings[0]!;
    expect(pairing.result).toBe(GameResult.BLACK_WIN_FORFEIT);
    expect(input.warnings.some((w) => w.code === "ASYMMETRIC_RESULT")).toBe(false);
  });

  it("round-trips a forfeit draw (DRAW_FORFEIT) via 'D'/'D' without warnings", () => {
    const { trf, input } = roundTrip("DRAW_FORFEIT");
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    for (const line of playerLines) {
      expect(line[98]).toBe("D");
      expect(line.slice(80, 84).trim()).toBe("0.5");
    }
    expect(input.rounds[0]!.pairings).toHaveLength(1);
    expect(input.rounds[0]!.pairings[0]!.result).toBe("DRAW_FORFEIT");
    expect(input.warnings.some((w) => w.code === "ASYMMETRIC_RESULT")).toBe(false);
  });

  it("exports a double forfeit as '-' on both rows with 0.0 points each (TRF16-correct)", () => {
    const { trf } = roundTrip("DOUBLE_FORFEIT");
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    expect(playerLines).toHaveLength(2);
    for (const line of playerLines) {
      // Result code at col 99 (0-indexed 98) of the single round slot
      // (TRF16 round slot: opponent 92-95, color 97, result 99).
      expect(line[98]).toBe("-");
      // Points field cols 81-84.
      expect(line.slice(80, 84).trim()).toBe("0.0");
    }
  });

  it("re-imports a double forfeit as DOUBLE_FORFEIT without a spurious warning", () => {
    const { input } = roundTrip("DOUBLE_FORFEIT");
    expect(input.rounds[0]!.pairings).toHaveLength(1);
    const pairing = input.rounds[0]!.pairings[0]!;
    // Currently: BLACK_WIN_FORFEIT (lower-numbered white's '-' row wins the
    // canonical claim) + an ASYMMETRIC_RESULT warning — black silently gains
    // a point the source tournament never awarded.
    expect(pairing.result).toBe(GameResult.DOUBLE_FORFEIT);
    expect(input.warnings.some((w) => w.code === "ASYMMETRIC_RESULT")).toBe(false);
  });
});
