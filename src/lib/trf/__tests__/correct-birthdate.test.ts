import { describe, it, expect } from "vitest";
import { parse } from "@echecs/trf";
import { buildTrfExport } from "@/lib/export/trf-export";
import { correctParsedBirthDates } from "../correct-birthdate";
import { trfToTournamentInput } from "../transform";

/**
 * The `@echecs/trf` parser reads the birth date from columns 71-80 instead of
 * the FIDE TRF16 spec's 70-79, so it silently drops the leading year digit on
 * every spec-compliant file (swisschess included). `correctParsedBirthDates`
 * re-reads the field from the raw text at the correct columns.
 */
const tournament = {
  name: "City Open 2026",
  city: "Berlin",
  federation: "GER",
  chiefArbiter: null,
  deputyArbiter: null,
  dateFrom: new Date("2026-03-15"),
  dateTo: new Date("2026-03-17"),
  timeControl: "tc",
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

describe("correctParsedBirthDates", () => {
  // The library's underlying off-by-one parse bug is pinned in
  // echecs-trf-bug-canaries.test.ts; here we only assert the corrector's output.
  it("restores the full birth date from the spec columns (70-79)", () => {
    const trf = buildTrfExport(tournament, players, rounds);
    const parsed = parse(trf)!;
    correctParsedBirthDates(trf, parsed);
    expect(parsed.players[0]!.birthDate).toBe("1990/11/30");
    expect(parsed.players[1]!.birthDate).toBe("1992/07/30");
  });

  it("feeds the corrected date through to the tournament input", () => {
    const trf = buildTrfExport(tournament, players, rounds);
    const parsed = parse(trf)!;
    correctParsedBirthDates(trf, parsed);
    const input = trfToTournamentInput(parsed);
    const p1 = input.players.find((p) => p.name === "Carlsen,Magnus");
    expect(p1?.birthDate).toBe("1990-11-30");
  });

  it("leaves players without a birth date untouched", () => {
    const noDob = players.map((p) => ({ ...p, birthDate: null }));
    const trf = buildTrfExport(tournament, noDob, rounds);
    const parsed = parse(trf)!;
    correctParsedBirthDates(trf, parsed);
    expect(parsed.players[0]!.birthDate).toBeUndefined();
  });

  it("recovers the date even when a producer wrote it at columns 71-80", () => {
    // Some producers (and @echecs/trf's own stringifier pre-fix) place the
    // date one column right. The corrector reads a window that spans both.
    const trf = buildTrfExport(tournament, players, rounds);
    const shifted = trf
      .split("\n")
      .map((l) =>
        l.startsWith("001")
          ? l.slice(0, 69) + " " + l.slice(69, 79) + l.slice(80)
          : l,
      )
      .join("\n");
    const parsed = parse(shifted)!;
    correctParsedBirthDates(shifted, parsed);
    expect(parsed.players[0]!.birthDate).toBe("1990/11/30");
  });
});
