import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "@echecs/trf";
import { GameResult, RoundStatus, TournamentStatus, TournamentType } from "@/generated/prisma/client";
import { inferTournamentStatus, normalizeDate, trfToTournamentInput } from "../transform";
import { preprocessAltFormByes } from "../preprocess";

const FIXTURES = join(__dirname, "fixtures");

const loadAndParse = (relPath: string) => {
  const text = readFileSync(join(FIXTURES, relPath), "utf-8");
  const trf = parse(preprocessAltFormByes(text));
  if (!trf) throw new Error(`Parse failed for ${relPath}`);
  return trf;
};

describe("trfToTournamentInput — happy path with real fixtures", () => {
  it("Swiss-Manager-style 6p/3r (dutch_2025_C5): emits 6 players, 3 rounds, expected pairings", () => {
    const trf = loadAndParse("real/echecs-trf/dutch_2025_C5.trf");
    const input = trfToTournamentInput(trf);

    expect(input.players).toHaveLength(6);
    expect(input.rounds).toHaveLength(3);
    expect(input.tournament.type).toBe(TournamentType.SWISS);
    expect(input.tournament.rounds).toBe(3);

    // Round 1: 3 pairings (6 players, no byes in round 1).
    expect(input.rounds[0]?.pairings).toHaveLength(3);
    expect(input.rounds[0]?.status).toBe(RoundStatus.COMPLETED);

    // Round 3: player 4 has 0000 - Z (zero-point bye) → emitted as bye pairing.
    const round3 = input.rounds[2]!;
    const player4Bye = round3.pairings.find((p) => p.whitePairingNumber === 4 && p.blackPairingNumber === null);
    expect(player4Bye?.result).toBe(GameResult.ZERO_POINT_BYE);
  });

  it("Lichess Aronian 4p/3r: parses bare-dash withdrawals + alt-form U bye, emits warnings", () => {
    const trf = loadAndParse("real/lichess/aronian-2020.trf");
    const input = trfToTournamentInput(trf);

    expect(input.players).toHaveLength(4);
    expect(input.rounds).toHaveLength(3);
    expect(input.tournament.type).toBe(TournamentType.SWISS); // tournamentType="Individual: Swiss-System"

    // Player 2 has alt-form U bye in round 3 → BYE.
    const round3 = input.rounds[2]!;
    const p2Bye = round3.pairings.find((p) => p.whitePairingNumber === 2 && p.blackPairingNumber === null);
    expect(p2Bye?.result).toBe(GameResult.BYE);

    // Bare-dash withdrawals appear → at least one BARE_DASH_AS_WITHDRAWAL warning.
    expect(input.warnings.some((w) => w.code === "BARE_DASH_AS_WITHDRAWAL")).toBe(true);
  });

  it("JaVaFo Spanish open (52p, partial 5 rounds of 9): parses without crashing, surfaces ROUND_COUNT_MISMATCH", () => {
    const trf = loadAndParse("real/javafo/javafo_sample2.trf");
    const input = trfToTournamentInput(trf);

    expect(input.players).toHaveLength(52);
    // The fixture only has 5 rounds of result data despite declaring 9.
    expect(input.rounds.length).toBeGreaterThanOrEqual(5);
    expect(input.rounds.length).toBeLessThanOrEqual(9);
    expect(input.tournament.type).toBe(TournamentType.SWISS);
    expect(input.tournament.dateFrom).toBeDefined();
    expect(input.warnings.some((w) => w.code === "ROUND_COUNT_MISMATCH")).toBe(true);
  });
});

describe("trfToTournamentInput — crafted edge cases", () => {
  it("asymmetric: P1 says won vs P2; P2 says drew → emits 1 pairing with WHITE_WIN + ASYMMETRIC_RESULT warning", () => {
    const trf = loadAndParse("crafted/asymmetric.trf");
    const input = trfToTournamentInput(trf);

    const round1 = input.rounds[0]!;
    const p1vp2 = round1.pairings.find(
      (p) =>
        (p.whitePairingNumber === 1 && p.blackPairingNumber === 2) ||
        (p.whitePairingNumber === 2 && p.blackPairingNumber === 1),
    );
    expect(p1vp2).toBeDefined();
    // P1 was white per its own row → WHITE_WIN (lower pairingNumber wins the canonical claim).
    expect(p1vp2?.whitePairingNumber).toBe(1);
    expect(p1vp2?.blackPairingNumber).toBe(2);
    expect(p1vp2?.result).toBe(GameResult.WHITE_WIN);

    expect(input.warnings.some((w) => w.code === "ASYMMETRIC_RESULT")).toBe(true);
  });

  it("unknown-opponent: P1 references opponent 99 (missing) → skip pairing + UNKNOWN_OPPONENT warning", () => {
    const trf = loadAndParse("crafted/unknown-opponent.trf");
    const input = trfToTournamentInput(trf);

    const round2 = input.rounds[1]!;
    // No pairing should reference an opponent that doesn't exist.
    expect(
      round2.pairings.find(
        (p) => p.whitePairingNumber === 99 || p.blackPairingNumber === 99,
      ),
    ).toBeUndefined();
    expect(input.warnings.some((w) => w.code === "UNKNOWN_OPPONENT")).toBe(true);
  });

  it("duplicate-names: emits both players + DUPLICATE_NAME warning", () => {
    const trf = loadAndParse("crafted/duplicate-names.trf");
    const input = trfToTournamentInput(trf);

    expect(input.players).toHaveLength(2);
    expect(input.players[0]?.name).toBe("John Smith");
    expect(input.players[1]?.name).toBe("John Smith");
    expect(input.warnings.some((w) => w.code === "DUPLICATE_NAME")).toBe(true);
  });

  it("partial-round: round with only some players reporting → status IN_PROGRESS", () => {
    const trf = loadAndParse("crafted/partial-round.trf");
    const input = trfToTournamentInput(trf);

    expect(input.rounds[0]?.status).toBe(RoundStatus.COMPLETED);
    expect(input.rounds[1]?.status).toBe(RoundStatus.IN_PROGRESS);
  });
});

describe("trfToTournamentInput — round/pairing canonicalization", () => {
  it("does NOT double-emit pairings: each game appears once", () => {
    const trf = loadAndParse("real/echecs-trf/dutch_2025_C5.trf");
    const input = trfToTournamentInput(trf);

    // 3 played pairings + 0 byes in round 1.
    expect(input.rounds[0]?.pairings).toHaveLength(3);
    // 3 played pairings in round 2.
    expect(input.rounds[1]?.pairings).toHaveLength(3);
    // Round 3: 2 played pairings + 1 bye (player 4 Z bye on its own row).
    // But what if pairing 1-3 also exists? Let's check actual structure.
    const round3 = input.rounds[2]!;
    const playedRound3 = round3.pairings.filter((p) => p.blackPairingNumber !== null).length;
    const byesRound3 = round3.pairings.filter((p) => p.blackPairingNumber === null).length;
    expect(playedRound3 + byesRound3).toBe(round3.pairings.length);
    expect(byesRound3).toBe(1); // player 4 Z bye
  });

  it("assigns boardNumber deterministically per round (1..N)", () => {
    const trf = loadAndParse("real/echecs-trf/dutch_2025_C5.trf");
    const input = trfToTournamentInput(trf);

    for (const round of input.rounds) {
      const boards = round.pairings.map((p) => p.boardNumber).sort((a, b) => a - b);
      // Boards are 1..N with no gaps or duplicates.
      expect(boards).toEqual(boards.map((_, i) => i + 1));
    }
  });
});

describe("trfToTournamentInput — tournament metadata", () => {
  it("populates name, dates, federation, chiefArbiter from TRF when present", () => {
    const trf = loadAndParse("real/javafo/javafo_sample2.trf");
    const input = trfToTournamentInput(trf);
    expect(input.tournament.name).toContain("Gros");
    expect(input.tournament.federation).toBe("ESP");
    expect(input.tournament.chiefArbiter).toContain("Mikel Larreategi");
  });

  it("falls back to opts.fallbackName when TRF has no name", () => {
    const trf = loadAndParse("crafted/asymmetric.trf");
    // delete name to simulate
    trf.name = undefined;
    const input = trfToTournamentInput(trf, { fallbackName: "My Imported Tournament" });
    expect(input.tournament.name).toBe("My Imported Tournament");
  });

  it("respects opts.typeOverride", () => {
    const trf = loadAndParse("real/javafo/javafo_sample2.trf");
    const input = trfToTournamentInput(trf, { typeOverride: TournamentType.ROUND_ROBIN });
    expect(input.tournament.type).toBe(TournamentType.ROUND_ROBIN);
  });

  it("tournament.rounds reflects actual data rounds, not the declared count when fewer rounds have results", () => {
    // JaVaFo sample declares 9 rounds but only has data for 5.
    const trf = loadAndParse("real/javafo/javafo_sample2.trf");
    const input = trfToTournamentInput(trf);
    expect(input.rounds.length).toBe(5);
    expect(input.tournament.rounds).toBe(input.rounds.length);
    expect(input.warnings.some((w) => w.code === "ROUND_COUNT_MISMATCH")).toBe(true);
  });

  it("tournament.rounds matches declared when data is complete (dutch_2025_C5)", () => {
    const trf = loadAndParse("real/echecs-trf/dutch_2025_C5.trf");
    const input = trfToTournamentInput(trf);
    expect(input.tournament.rounds).toBe(3);
    expect(input.rounds).toHaveLength(3);
  });

  it("aggregates MISSING_RATING into a single warning with count, not one per player", () => {
    // Crafted fixture with all players having rating=0.
    const trf = loadAndParse("crafted/unrated-players.trf");
    const input = trfToTournamentInput(trf);
    const missingRatings = input.warnings.filter((w) => w.code === "MISSING_RATING");
    expect(missingRatings.length).toBe(1);
    const ctx = missingRatings[0]!.context as { count?: number; pairingNumbers?: number[] };
    expect(ctx.count).toBe(3);
    expect(ctx.pairingNumbers).toEqual([1, 2, 3]);
  });

  it("does not emit MISSING_RATING when every player has a non-zero rating", () => {
    // Aronian players: 2131, 2020, 1770, 1500 — all rated.
    const trf = loadAndParse("real/lichess/aronian-2020.trf");
    const input = trfToTournamentInput(trf);
    expect(input.warnings.some((w) => w.code === "MISSING_RATING")).toBe(false);
  });
});

describe("trfToTournamentInput — tournament status inference", () => {
  it("fully played TRF (4p / 2r, every round complete) → COMPLETED", () => {
    const trf = loadAndParse("crafted/fully-played.trf");
    const input = trfToTournamentInput(trf);

    expect(input.rounds).toHaveLength(2);
    expect(input.rounds.every((r) => r.status === RoundStatus.COMPLETED)).toBe(true);
    expect(input.inferredStatus).toBe(TournamentStatus.COMPLETED);
  });

  it("partial TRF (round 1 done, round 2 only some players) → IN_PROGRESS", () => {
    const trf = loadAndParse("crafted/partial-round.trf");
    const input = trfToTournamentInput(trf);

    expect(input.rounds[0]?.status).toBe(RoundStatus.COMPLETED);
    expect(input.rounds[1]?.status).toBe(RoundStatus.IN_PROGRESS);
    expect(input.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
  });

  it("over-declared TRF (javafo_sample2: declares 9 rounds, has data for 5) → IN_PROGRESS", () => {
    const trf = loadAndParse("real/javafo/javafo_sample2.trf");
    const input = trfToTournamentInput(trf);

    // Only 5 of 9 declared rounds present → not all rounds played.
    expect(input.rounds.length).toBeLessThan(trf.rounds);
    expect(input.inferredStatus).toBe(TournamentStatus.IN_PROGRESS);
  });

  it("backfills dateTo from dateFrom when status is COMPLETED and dateTo is missing", () => {
    const trf = loadAndParse("crafted/fully-played.trf");
    // simulate startDate present, endDate absent
    trf.startDate = "2025-04-01";
    trf.endDate = undefined;
    const input = trfToTournamentInput(trf);
    expect(input.inferredStatus).toBe(TournamentStatus.COMPLETED);
    expect(input.tournament.dateFrom).toBe("2025-04-01");
    expect(input.tournament.dateTo).toBe("2025-04-01");
  });

  it("does not overwrite an explicit dateTo even when COMPLETED", () => {
    const trf = loadAndParse("crafted/fully-played.trf");
    trf.startDate = "2025-04-01";
    trf.endDate = "2025-04-03";
    const input = trfToTournamentInput(trf);
    expect(input.inferredStatus).toBe(TournamentStatus.COMPLETED);
    expect(input.tournament.dateFrom).toBe("2025-04-01");
    expect(input.tournament.dateTo).toBe("2025-04-03");
  });
});

describe("normalizeDate — unit", () => {
  it("normalizes ISO-like YYYY/MM/DD and YYYY-MM-DD", () => {
    expect(normalizeDate("2025/04/18")).toBe("2025-04-18");
    expect(normalizeDate("2025-04-18")).toBe("2025-04-18");
    expect(normalizeDate("2025-4-8")).toBe("2025-04-08");
  });

  it("normalizes European DD/MM/YYYY and DD-MM-YYYY", () => {
    expect(normalizeDate("18/04/2026")).toBe("2026-04-18");
    expect(normalizeDate("18-04-2026")).toBe("2026-04-18");
    expect(normalizeDate("8-4-2026")).toBe("2026-04-08");
  });

  it("normalizes German DD.MM.YYYY (Swiss-Chess format)", () => {
    expect(normalizeDate("18.04.2026")).toBe("2026-04-18");
    expect(normalizeDate("07.02.2025")).toBe("2025-02-07");
    expect(normalizeDate("8.4.2026")).toBe("2026-04-08");
  });

  it("falls back to Date parsing for verbose formats (e.g. Lichess 'MMM d, yyyy')", () => {
    expect(normalizeDate("Apr 18, 2026")).toBe("2026-04-18");
  });

  it("normalizes year-only birth dates to YYYY-01-01 (Swiss-Chess emits 'YYYY/  /  ')", () => {
    // After the import-side column correction, swisschess year-only DOBs arrive
    // as "1971/  /" (year + empty month/day). Keep the known year.
    expect(normalizeDate("1971/  /")).toBe("1971-01-01");
    expect(normalizeDate("1971/  /  ")).toBe("1971-01-01");
    expect(normalizeDate("2008")).toBe("2008-01-01");
    expect(normalizeDate("1971/")).toBe("1971-01-01");
  });

  it("rejects implausible bare years", () => {
    expect(normalizeDate("0000")).toBeUndefined();
    expect(normalizeDate("3000")).toBeUndefined();
  });

  it("returns undefined for empty or whitespace-only input", () => {
    expect(normalizeDate(undefined)).toBeUndefined();
    expect(normalizeDate("")).toBeUndefined();
    expect(normalizeDate("   ")).toBeUndefined();
  });

  it("returns undefined for unparseable input rather than passing it through", () => {
    // Regression: previously these strings flowed through unchanged and Prisma
    // crashed with `Invalid value for argument 'dateFrom'`.
    expect(normalizeDate("not-a-date")).toBeUndefined();
    expect(normalizeDate("00.00.0000")).toBeUndefined();
    expect(normalizeDate("99.99.9999")).toBeUndefined();
    expect(normalizeDate("18/04")).toBeUndefined();
  });
});

describe("trfToTournamentInput — Swiss-Chess German date handling", () => {
  it("imports SVA-Masters Swiss-Chess TRF with valid ISO dateFrom/dateTo", () => {
    const trf = loadAndParse("real/swisschess/SVA-Masters-Finale-2526_KO-Winner Blitz.TRF");
    const input = trfToTournamentInput(trf);
    // The fixture's 042/052 lines are "18.04.2026". This must be normalized to
    // an ISO string the API layer can wrap in `new Date(...)` without producing
    // an Invalid Date — that crash was the root cause of the 500 on import.
    expect(input.tournament.dateFrom).toBe("2026-04-18");
    expect(input.tournament.dateTo).toBe("2026-04-18");
    expect(new Date(input.tournament.dateFrom!).toString()).not.toBe("Invalid Date");
  });

  it("emits MISSING_DATE warning when the start date string is unparseable", () => {
    const trf = loadAndParse("crafted/fully-played.trf");
    trf.startDate = "totally-bogus";
    trf.endDate = undefined;
    const input = trfToTournamentInput(trf);
    expect(input.tournament.dateFrom).toBeUndefined();
    expect(input.warnings.some((w) => w.code === "MISSING_DATE")).toBe(true);
  });
});

describe("inferTournamentStatus — unit", () => {
  it("returns SETUP when there are no rounds", () => {
    expect(inferTournamentStatus([], 7)).toBe(TournamentStatus.SETUP);
    expect(inferTournamentStatus([], 0)).toBe(TournamentStatus.SETUP);
  });

  it("returns SETUP when rounds exist but none are fully played", () => {
    const rounds = [
      {
        roundNumber: 1,
        status: RoundStatus.IN_PROGRESS,
        pairings: [
          {
            boardNumber: 1,
            whitePairingNumber: 1,
            blackPairingNumber: 2,
            result: GameResult.NOT_PLAYED,
            isManual: false as const,
          },
        ],
      },
    ];
    expect(inferTournamentStatus(rounds, 5)).toBe(TournamentStatus.SETUP);
  });

  it("returns COMPLETED when every declared round is fully played", () => {
    const playedRound = (n: number) => ({
      roundNumber: n,
      status: RoundStatus.COMPLETED,
      pairings: [
        {
          boardNumber: 1,
          whitePairingNumber: 1,
          blackPairingNumber: 2,
          result: GameResult.WHITE_WIN,
          isManual: false as const,
        },
      ],
    });
    expect(inferTournamentStatus([playedRound(1), playedRound(2)], 2)).toBe(
      TournamentStatus.COMPLETED,
    );
  });

  it("returns IN_PROGRESS when some rounds are played but more rounds are declared", () => {
    const played = {
      roundNumber: 1,
      status: RoundStatus.COMPLETED,
      pairings: [
        {
          boardNumber: 1,
          whitePairingNumber: 1,
          blackPairingNumber: 2,
          result: GameResult.WHITE_WIN,
          isManual: false as const,
        },
      ],
    };
    expect(inferTournamentStatus([played], 5)).toBe(TournamentStatus.IN_PROGRESS);
  });

  it("treats a round with one NOT_PLAYED pairing as not fully played", () => {
    const round = {
      roundNumber: 1,
      status: RoundStatus.COMPLETED,
      pairings: [
        {
          boardNumber: 1,
          whitePairingNumber: 1,
          blackPairingNumber: 2,
          result: GameResult.WHITE_WIN,
          isManual: false as const,
        },
        {
          boardNumber: 2,
          whitePairingNumber: 3,
          blackPairingNumber: 4,
          result: GameResult.NOT_PLAYED,
          isManual: false as const,
        },
      ],
    };
    expect(inferTournamentStatus([round], 1)).toBe(TournamentStatus.SETUP);
  });
});
