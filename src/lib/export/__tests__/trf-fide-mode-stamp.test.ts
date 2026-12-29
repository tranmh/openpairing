// FIDE-Mode stamp in the TRF 005 producer line (docs/plans/fide-endorsement.md,
// Workstream A). Mirrors the SwissChess header
// (`005 SWISS-CHESS ... / FIDE-Mode: NO`, see the real fixtures under
// src/lib/trf/__tests__/fixtures/real/swisschess/): YES only while the hard
// lock is ACTIVE; NONE and REVOKED both stamp NO, as does an absent field.
import { describe, it, expect } from "vitest";
import { parse } from "@echecs/trf";
import { buildTrfExport } from "../trf-export";

const tournament = {
  name: "City Open 2026",
  city: "Berlin",
  federation: "GER",
  chiefArbiter: "Dr. Werner",
  deputyArbiter: null,
  dateFrom: new Date("2026-03-15"),
  dateTo: new Date("2026-03-17"),
  timeControl: "90/40+30+30",
  rounds: 1,
  remarks: null,
};

const players = [
  {
    id: "p1",
    name: "Carlsen, Magnus",
    startingRank: 1,
    title: "GM" as const,
    ratingInternational: 2830,
    fideId: "1503014",
    birthDate: new Date("1990-11-30"),
    federation: "NOR",
    sex: "m",
  },
  {
    id: "p2",
    name: "Caruana, Fabiano",
    startingRank: 2,
    title: "GM" as const,
    ratingInternational: 2796,
    fideId: "2020009",
    birthDate: new Date("1992-07-30"),
    federation: "USA",
    sex: "m",
  },
];

const rounds = [
  {
    roundNumber: 1,
    pairings: [
      { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" as const },
    ],
  },
];

function producerLine(trf: string): string {
  const line = trf.split("\n").find((l) => l.startsWith("005 "));
  expect(line).toBeDefined();
  return line!;
}

describe("TRF FIDE-Mode stamp (005 producer line)", () => {
  it("stamps YES while fideMode is ACTIVE", () => {
    const trf = buildTrfExport({ ...tournament, fideMode: "ACTIVE" }, players, rounds);
    expect(producerLine(trf)).toBe("005 OpenPairing / FIDE-Mode: YES");
  });

  it("stamps NO for NONE", () => {
    const trf = buildTrfExport({ ...tournament, fideMode: "NONE" }, players, rounds);
    expect(producerLine(trf)).toBe("005 OpenPairing / FIDE-Mode: NO");
  });

  it("stamps NO for REVOKED (a revoked tournament makes no conformance claim)", () => {
    const trf = buildTrfExport({ ...tournament, fideMode: "REVOKED" }, players, rounds);
    expect(producerLine(trf)).toBe("005 OpenPairing / FIDE-Mode: NO");
  });

  it("stamps NO when the field is absent (legacy callers)", () => {
    const trf = buildTrfExport(tournament, players, rounds);
    expect(producerLine(trf)).toBe("005 OpenPairing / FIDE-Mode: NO");
  });

  it("keeps the file parseable — the 005 line round-trips harmlessly", () => {
    const trf = buildTrfExport({ ...tournament, fideMode: "ACTIVE" }, players, rounds);
    const parsed = parse(trf);
    expect(parsed?.players).toHaveLength(2);
  });
});
