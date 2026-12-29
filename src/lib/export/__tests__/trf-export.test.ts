// src/lib/export/__tests__/trf-export.test.ts
import { describe, it, expect } from "vitest";
import { parse } from "@echecs/trf";
import {
  assignTrfRanks,
  buildTrfExport,
  TrfExportNotSupportedError,
  type TrfPlayer,
} from "../trf-export";

const tournament = {
  name: "City Open 2026",
  city: "Berlin",
  federation: "GER",
  chiefArbiter: "Dr. Werner",
  deputyArbiter: null,
  dateFrom: new Date("2026-03-15"),
  dateTo: new Date("2026-03-17"),
  timeControl: "90/40+30+30",
  rounds: 5,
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
      {
        whitePlayerId: "p1",
        blackPlayerId: "p2",
        result: "WHITE_WIN" as const,
      },
    ],
  },
];

describe("buildTrfExport", () => {
  it("generates TRF with real player names (normalized to Last,First)", () => {
    const trf = buildTrfExport(tournament, players, rounds);
    expect(trf).toContain("Carlsen,Magnus");
    expect(trf).toContain("Caruana,Fabiano");
  });

  it("includes FIDE IDs", () => {
    const trf = buildTrfExport(tournament, players, rounds);
    expect(trf).toContain("1503014");
    expect(trf).toContain("2020009");
  });

  it("includes tournament metadata", () => {
    const trf = buildTrfExport(tournament, players, rounds);
    expect(trf).toContain("City Open 2026");
  });

  it("encodes round results correctly", () => {
    const trf = buildTrfExport(tournament, players, rounds);
    // Player 1 played white vs player 2 (pairing number 2), won
    expect(trf).toMatch(/2\s+w\s+1/); // p1 beat p2 as white
    expect(trf).toMatch(/1\s+b\s+0/); // p2 lost to p1 as black
  });

  it("appends XXR records for #-prefixed remarks", () => {
    const tournamentWithRemarks = {
      ...tournament,
      remarks: "# This is a public note\nInternal note\n# Another public line",
    };
    const trf = buildTrfExport(tournamentWithRemarks, players, rounds);
    expect(trf).toContain("XXR # This is a public note");
    expect(trf).toContain("XXR # Another public line");
    expect(trf).not.toContain("XXR Internal note");
  });

  it("does not append XXR # records when remarks is null", () => {
    const trf = buildTrfExport(tournament, players, rounds);
    expect(trf).not.toContain("XXR #");
  });

  describe("FIDE event code", () => {
    it("emits the FIDE event code in the header when set", () => {
      const trf = buildTrfExport(
        { ...tournament, fideEventCode: "123456" },
        players,
        rounds,
      );
      const lines = trf.split("\n");
      const codeLine = lines.find((l) => l.startsWith("### FIDE Event Code:"));
      expect(codeLine).toBeDefined();
      expect(codeLine).toContain("123456");
    });

    it("omits the FIDE event code line when null", () => {
      const trf = buildTrfExport(
        { ...tournament, fideEventCode: null },
        players,
        rounds,
      );
      expect(trf).not.toContain("FIDE Event Code");
    });

    it("omits the FIDE event code line when undefined", () => {
      const trf = buildTrfExport(tournament, players, rounds);
      expect(trf).not.toContain("FIDE Event Code");
    });

    it("omits the FIDE event code line when blank/whitespace", () => {
      const trf = buildTrfExport(
        { ...tournament, fideEventCode: "   " },
        players,
        rounds,
      );
      expect(trf).not.toContain("FIDE Event Code");
    });

    it("never injects extra TRF lines from a code containing newlines", () => {
      const trf = buildTrfExport(
        { ...tournament, fideEventCode: "123456\nXXR injected fake line" },
        players,
        rounds,
      );
      const headerLines = trf
        .split("\n")
        .filter((l) => l.startsWith("### FIDE Event Code:"));
      // Exactly one header line, and the injected payload must not appear on
      // its own line (newlines collapsed to spaces).
      expect(headerLines).toHaveLength(1);
      expect(headerLines[0]).toContain("123456");
      expect(headerLines[0]).toContain("XXR injected fake line");
      expect(trf).not.toContain("\nXXR injected fake line");
    });
  });

  describe("guard rails for unsupported types", () => {
    it.each([
      "SWISS_TEAM",
      "RR_TEAM",
      "WAM",
      "KNOCKOUT",
      "KNOCKOUT_TEAM",
    ])("throws TrfExportNotSupportedError for %s", (type) => {
      expect(() =>
        buildTrfExport({ ...tournament, type }, players, rounds),
      ).toThrow(TrfExportNotSupportedError);
    });

    it("accepts SWISS explicitly", () => {
      expect(() =>
        buildTrfExport({ ...tournament, type: "SWISS" }, players, rounds),
      ).not.toThrow();
    });

    it("accepts ROUND_ROBIN (the ÖSB rates round-robin events too)", () => {
      expect(() =>
        buildTrfExport({ ...tournament, type: "ROUND_ROBIN" }, players, rounds),
      ).not.toThrow();
    });

    it("accepts undefined type for backwards compatibility", () => {
      expect(() => buildTrfExport(tournament, players, rounds)).not.toThrow();
    });

    it("emits the 092 Round-Robin type description for ROUND_ROBIN", () => {
      const trf = buildTrfExport(
        { ...tournament, type: "ROUND_ROBIN" },
        players,
        rounds,
      );
      expect(trf).toMatch(/^092 Individual: Round-Robin$/m);
    });

    it("emits the 092 Swiss-System type description for SWISS", () => {
      const trf = buildTrfExport(
        { ...tournament, type: "SWISS" },
        players,
        rounds,
      );
      expect(trf).toMatch(/^092 Individual: Swiss-System$/m);
    });
  });

  // Regression: the generated 001 player records must obey the exact column
  // positions of the FIDE TRF16 spec (C.04 Annex-2), matching real swisschess
  // output. `toContain` alone misses column drift, so assert byte offsets.
  describe("FIDE TRF16 column layout (spec compliance)", () => {
    const playerLines = (trf: string) =>
      trf.split("\n").filter((l) => l.startsWith("001"));

    it("right-justifies the FIDE number in columns 58-68 with a blank at 69", () => {
      const lines = playerLines(buildTrfExport(tournament, players, rounds));
      // p1 fideId "1503014" (7 chars) right-justified in the 11-wide field.
      expect(lines[0]!.slice(57, 68)).toBe("    1503014");
      expect(lines[0]![68]).toBe(" "); // column 69 separator
      // p2 fideId "2020009"
      expect(lines[1]!.slice(57, 68)).toBe("    2020009");
    });

    it("places the birth date in columns 70-79 with a blank separator at 80", () => {
      const lines = playerLines(buildTrfExport(tournament, players, rounds));
      expect(lines[0]!.slice(69, 79)).toBe("1990/11/30");
      expect(lines[0]![79]).toBe(" "); // column 80 separator before points
    });

    it("keeps points in columns 81-84 and rank in 86-89", () => {
      const lines = playerLines(buildTrfExport(tournament, players, rounds));
      // p1 beat p2 -> 1.0 points, rank 1
      expect(lines[0]!.slice(80, 84)).toBe(" 1.0");
      expect(lines[0]!.slice(85, 89)).toBe("   1");
    });

    it("blanks the FIDE-number/birth-date columns when those fields are absent", () => {
      const noIds = players.map((p) => ({ ...p, fideId: null, birthDate: null }));
      const lines = playerLines(buildTrfExport(tournament, noIds, rounds));
      expect(lines[0]!.slice(57, 68)).toBe(" ".repeat(11));
      expect(lines[0]!.slice(69, 79)).toBe(" ".repeat(10));
    });

    it("emits header lines 072 (rated players), 082 (teams=0) and 092 (type)", () => {
      const trf = buildTrfExport(tournament, players, rounds);
      expect(trf).toMatch(/^072 2$/m); // both players are rated
      expect(trf).toMatch(/^082 0$/m); // individual tournament -> 0 teams
      expect(trf).toMatch(/^092 .+$/m); // a tournament-type description
    });

    it("counts only rated players in 072", () => {
      const mixed = [
        players[0]!,
        { ...players[1]!, ratingInternational: 0 },
      ];
      const trf = buildTrfExport(tournament, mixed, rounds);
      expect(trf).toMatch(/^072 1$/m);
    });

    // Guards that the spec-correct columns we now emit are still readable by
    // the @echecs/trf parser for the fields whose reader offsets agree with the
    // spec (id, rating, federation, name). NOTE: the library's parser reads the
    // birth date from cols 71-80 instead of the spec's 70-79, so it cannot
    // round-trip a spec-compliant birth date — that is a separate, pre-existing
    // import-side library bug, independent of this export.
    it("emits a 005 producer-identification line and a 132 round-dates line, matching swisschess's header set", () => {
      const trf = buildTrfExport(tournament, players, rounds);
      const lines = trf.split("\n");
      // 005: producer/software identification (swisschess emits 005 lines too).
      expect(lines.some((l) => /^005 .*OpenPairing/.test(l))).toBe(true);
      // 132: one YY/MM/DD date per round, placed under each round column (92+).
      const line132 = lines.find((l) => l.startsWith("132"));
      expect(line132).toBeDefined();
      // round 1 date sits in the first round column (cols 92-99), YY/MM/DD.
      expect(line132!.slice(91, 99)).toBe("26/03/15");
    });

    it("emits one 132 date column per round", () => {
      const trf = buildTrfExport({ ...tournament, rounds: 3 }, players, rounds);
      const line132 = trf.split("\n").find((l) => l.startsWith("132"))!;
      expect(line132.slice(91, 99)).toBe("26/03/15"); // R1
      expect(line132.slice(101, 109)).toBe("26/03/15"); // R2
      expect(line132.slice(111, 119)).toBe("26/03/15"); // R3
    });

    it("round-trips id/rating/federation/name back through the parser", () => {
      const trf = buildTrfExport(tournament, players, rounds);
      const parsed = parse(trf);
      const p1 = parsed?.players.find((p) => p.pairingNumber === 1);
      expect(p1?.fideId).toBe("1503014");
      expect(p1?.rating).toBe(2830);
      expect(p1?.federation).toBe("NOR");
      expect(p1?.name).toBe("Carlsen,Magnus");
    });
  });

  // Round-robin is a first-class supported type (the ÖSB rates RR club
  // championships). The existing guard-rail tests reuse the 2-player Swiss
  // fixture; these exercise a real all-play-all crosstable end to end.
  describe("round-robin tournaments", () => {
    const rrTournament = { ...tournament, type: "ROUND_ROBIN", rounds: 3 };
    const rrPlayers = [
      { ...players[0]!, id: "r1", startingRank: 1 },
      { ...players[1]!, id: "r2", startingRank: 2 },
      {
        id: "r3",
        name: "Nepomniachtchi, Ian",
        startingRank: 3,
        title: "GM" as const,
        ratingInternational: 2789,
        fideId: "4168119",
        birthDate: new Date("1990-07-14"),
        federation: "FID",
        sex: "m",
      },
      {
        id: "r4",
        name: "Ding, Liren",
        startingRank: 4,
        title: "GM" as const,
        ratingInternational: 2780,
        fideId: "8603677",
        birthDate: new Date("1992-10-24"),
        federation: "CHN",
        sex: "m",
      },
    ];
    // Single round-robin, 4 players, 3 rounds: every player meets every other
    // exactly once (Berger schedule).
    const rrRounds = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "r1", blackPlayerId: "r4", result: "WHITE_WIN" as const },
          { whitePlayerId: "r2", blackPlayerId: "r3", result: "DRAW" as const },
        ],
      },
      {
        roundNumber: 2,
        pairings: [
          { whitePlayerId: "r4", blackPlayerId: "r2", result: "BLACK_WIN" as const },
          { whitePlayerId: "r3", blackPlayerId: "r1", result: "DRAW" as const },
        ],
      },
      {
        roundNumber: 3,
        pairings: [
          { whitePlayerId: "r1", blackPlayerId: "r2", result: "DRAW" as const },
          { whitePlayerId: "r3", blackPlayerId: "r4", result: "WHITE_WIN" as const },
        ],
      },
    ];

    it("round-trips a full 4-player single round-robin through the parser", () => {
      const trf = buildTrfExport(rrTournament, rrPlayers, rrRounds);
      const parsed = parse(trf);
      expect(parsed?.tournamentType).toBe("Individual: Round-Robin");
      expect(parsed?.players).toHaveLength(4);
      // Every player played all 3 rounds (no byes in an even-count RR).
      for (const p of parsed!.players) {
        expect(p.results.filter((r) => r.opponentId !== null)).toHaveLength(3);
      }
    });

    it("computes per-player points from the crosstable", () => {
      const trf = buildTrfExport(rrTournament, rrPlayers, rrRounds);
      const lines = trf.split("\n").filter((l) => l.startsWith("001"));
      // r1: win + draw + draw = 2.0; r2: draw + win + draw = 2.0;
      // r3: draw + draw + win = 2.0; r4: loss + loss + loss = 0.0
      const points = (rank: number) =>
        lines.find((l) => Number(l.slice(4, 8).trim()) === rank)!.slice(80, 84);
      expect(points(1)).toBe(" 2.0");
      expect(points(2)).toBe(" 2.0");
      expect(points(3)).toBe(" 2.0");
      expect(points(4)).toBe(" 0.0");
    });

    it("records the correct opponents and colors for each pairing", () => {
      const trf = buildTrfExport(rrTournament, rrPlayers, rrRounds);
      const parsed = parse(trf);
      const r1 = parsed!.players.find((p) => p.pairingNumber === 1)!;
      // R1: r1 (white) beat r4 (pairing 4); R2: drew r3 (3) as black;
      // R3: drew r2 (2) as white.
      expect(r1.results).toEqual([
        expect.objectContaining({ round: 1, opponentId: 4, color: "w", result: "1" }),
        expect.objectContaining({ round: 2, opponentId: 3, color: "b", result: "=" }),
        expect.objectContaining({ round: 3, opponentId: 2, color: "w", result: "=" }),
      ]);
    });

    it("represents the sit-out bye in an odd-count round-robin", () => {
      // 3 players, single RR: each round one player sits out. Round 1 here
      // pairs r1-r2 and gives r3 a full-point bye.
      const oddPlayers = rrPlayers.slice(0, 3);
      const oddRounds = [
        {
          roundNumber: 1,
          pairings: [
            { whitePlayerId: "r1", blackPlayerId: "r2", result: "WHITE_WIN" as const },
            { whitePlayerId: "r3", blackPlayerId: null, result: "BYE" as const },
          ],
        },
      ];
      const trf = buildTrfExport(
        { ...rrTournament, rounds: 1 },
        oddPlayers,
        oddRounds,
      );
      const parsed = parse(trf);
      const r3 = parsed!.players.find((p) => p.pairingNumber === 3)!;
      // The sit-out of an odd round robin is the round's one unrequested
      // full-point bye: TRF16 "U" (pairing-allocated bye), opponent 0000, no colour.
      expect(r3.results[0]).toEqual(
        expect.objectContaining({ opponentId: null, color: "-", result: "U" }),
      );
    });
  });

  it("handles byes correctly", () => {
    const roundsWithBye = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "BYE" as const },
          { whitePlayerId: "p2", blackPlayerId: null, result: "HALF_POINT_BYE" as const },
        ],
      },
    ];
    const trf = buildTrfExport(tournament, players, roundsWithBye);
    // Split into lines and find player lines (001 prefix for TRF player records)
    const lines = trf.split("\n");
    const playerLines = lines.filter((l) => l.startsWith("001"));
    expect(playerLines).toHaveLength(2);
    // Player 1 (the round's only unrequested full-point bye): TRF16 "U"
    // Player 2 (half-point bye): result should contain bye code "H"
    // In TRF format, the result code is in the last column of the round result section
    expect(playerLines[0]).toMatch(/0000 - U\s*$/);
    expect(playerLines[1]).toContain("H");
  });

  it("handles a zero-point bye (result code Z, not the unpaired-round fallback)", () => {
    const roundsWithBye = [
      {
        roundNumber: 1,
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: null, result: "ZERO_POINT_BYE" as const },
        ],
      },
    ];
    const trf = buildTrfExport(tournament, players, roundsWithBye);
    const parsed = parse(trf);
    const p1 = parsed!.players.find((p) => p.pairingNumber === 1)!;
    expect(p1.results[0]).toEqual(
      expect.objectContaining({ opponentId: null, color: "-", result: "Z" }),
    );
    expect(p1.points).toBe(0);
  });

  // Cross-references Batch 03's RISK-004 (the *engine* pairing flow loses
  // forfeit-ness when collapsing GameResult to a bare score) and Batch 12's
  // RISK-019/020 (the *importer* mis-decodes 'F' byes and symmetric '-'
  // pairs). This exporter is the one link in the forfeit chain that was
  // previously verified correct only by narrative in those risk write-ups —
  // it had ZERO direct forfeit-with-opponent tests of its own. Pinning it
  // here closes that gap and guards against regression.
  describe("forfeits with a real opponent (not a bye)", () => {
    const forfeitRounds = (
      result: "WHITE_WIN_FORFEIT" | "BLACK_WIN_FORFEIT" | "DOUBLE_FORFEIT" | "DRAW_FORFEIT",
    ) => [
      {
        roundNumber: 1,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result }],
      },
    ];

    it("encodes WHITE_WIN_FORFEIT as '+' for white and '-' for black, 1.0/0.0 points", () => {
      const trf = buildTrfExport(tournament, players, forfeitRounds("WHITE_WIN_FORFEIT"));
      const parsed = parse(trf);
      const p1 = parsed!.players.find((p) => p.pairingNumber === 1)!;
      const p2 = parsed!.players.find((p) => p.pairingNumber === 2)!;
      expect(p1.results[0]).toEqual(
        expect.objectContaining({ opponentId: 2, color: "w", result: "+" }),
      );
      expect(p2.results[0]).toEqual(
        expect.objectContaining({ opponentId: 1, color: "b", result: "-" }),
      );
      expect(p1.points).toBe(1);
      expect(p2.points).toBe(0);
    });

    it("encodes BLACK_WIN_FORFEIT as '-' for white and '+' for black, 0.0/1.0 points", () => {
      const trf = buildTrfExport(tournament, players, forfeitRounds("BLACK_WIN_FORFEIT"));
      const parsed = parse(trf);
      const p1 = parsed!.players.find((p) => p.pairingNumber === 1)!;
      const p2 = parsed!.players.find((p) => p.pairingNumber === 2)!;
      expect(p1.results[0]).toEqual(
        expect.objectContaining({ opponentId: 2, color: "w", result: "-" }),
      );
      expect(p2.results[0]).toEqual(
        expect.objectContaining({ opponentId: 1, color: "b", result: "+" }),
      );
      expect(p1.points).toBe(0);
      expect(p2.points).toBe(1);
    });

    it("encodes DOUBLE_FORFEIT as '-' for BOTH sides, 0.0/0.0 points (TRF16-correct, per RISK-020)", () => {
      const trf = buildTrfExport(tournament, players, forfeitRounds("DOUBLE_FORFEIT"));
      const parsed = parse(trf);
      const p1 = parsed!.players.find((p) => p.pairingNumber === 1)!;
      const p2 = parsed!.players.find((p) => p.pairingNumber === 2)!;
      expect(p1.results[0]).toEqual(
        expect.objectContaining({ opponentId: 2, color: "w", result: "-" }),
      );
      expect(p2.results[0]).toEqual(
        expect.objectContaining({ opponentId: 1, color: "b", result: "-" }),
      );
      expect(p1.points).toBe(0);
      expect(p2.points).toBe(0);
    });

    it("encodes DRAW_FORFEIT (kampfloses Remis) as 'D' (draw, not rated) for BOTH sides, 0.5/0.5 points", () => {
      const trf = buildTrfExport(tournament, players, forfeitRounds("DRAW_FORFEIT"));
      const parsed = parse(trf);
      const p1 = parsed!.players.find((p) => p.pairingNumber === 1)!;
      const p2 = parsed!.players.find((p) => p.pairingNumber === 2)!;
      expect(p1.results[0]).toEqual(
        expect.objectContaining({ opponentId: 2, color: "w", result: "D" }),
      );
      expect(p2.results[0]).toEqual(
        expect.objectContaining({ opponentId: 1, color: "b", result: "D" }),
      );
      expect(p1.points).toBe(0.5);
      expect(p2.points).toBe(0.5);
    });
  });

  it("emits the unpaired-round fallback (opponent 0000, code Z) for a player entirely absent from a round's pairings", () => {
    // Distinct from a bye pairing: this player has NO pairing row at all in
    // round 2 (e.g. an odd round count glitch or a not-yet-generated round).
    const roundsWithGap = [
      {
        roundNumber: 1,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN" as const }],
      },
      {
        roundNumber: 2,
        pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW" as const }],
      },
    ];
    // p1/p2 both appear in every round here, so use a 3rd player who sits out round 2 entirely.
    const threePlayers = [
      ...players,
      {
        id: "p3",
        name: "Nakamura, Hikaru",
        startingRank: 3,
        title: "GM" as const,
        ratingInternational: 2780,
        fideId: "2016192",
        birthDate: new Date("1987-12-09"),
        federation: "USA",
        sex: "m",
      },
    ];
    const roundsWithAbsentee = [
      ...roundsWithGap,
      // Round 3 has no pairing at all for p3.
    ];
    const trf = buildTrfExport(tournament, threePlayers, roundsWithAbsentee);
    const parsed = parse(trf);
    const p3 = parsed!.players.find((p) => p.pairingNumber === 3)!;
    // p3 never appears in any pairing across both rounds -> both rounds fall back.
    expect(p3.results).toEqual([
      expect.objectContaining({ round: 1, opponentId: null, color: "-", result: "Z" }),
      expect.objectContaining({ round: 2, opponentId: null, color: "-", result: "Z" }),
    ]);
    expect(p3.points).toBe(0);
  });

  describe("edge cases", () => {
    it("does not throw for zero players and zero rounds", () => {
      expect(() => buildTrfExport(tournament, [], [])).not.toThrow();
      const trf = buildTrfExport(tournament, [], []);
      expect(trf.split("\n").filter((l) => l.startsWith("001"))).toHaveLength(0);
    });

    it("does not throw for a single player with no rounds played yet", () => {
      const trf = buildTrfExport(tournament, [players[0]!], []);
      const parsed = parse(trf);
      expect(parsed!.players).toHaveLength(1);
      expect(parsed!.players[0]!.points).toBe(0);
    });
  });

  // FIDE Rating Server conformance: the six complaints raised by an arbiter.
  describe("FIDE Rating Server conformance", () => {
    const playerLines = (trf: string) =>
      trf.split("\n").filter((l) => l.startsWith("001"));

    const mkPlayer = (over: Partial<TrfPlayer> = {}): TrfPlayer => ({
      id: "x1",
      name: "Doe, John",
      startingRank: 1,
      title: null,
      ratingInternational: 2000,
      fideId: "1234567",
      birthDate: new Date("1990-05-20"),
      federation: "GER",
      sex: "m",
      ...over,
    });
    const noRounds: typeof rounds = [];

    describe("complaint 1: umlauts must be folded to ASCII", () => {
      it("transliterates German umlauts/ß in player names", () => {
        const trf = buildTrfExport(
          tournament,
          [mkPlayer({ name: "Müller, Jörg" }), mkPlayer({ id: "x2", name: "Weiß, Sören" })],
          noRounds,
        );
        expect(trf).toContain("Mueller,Joerg");
        expect(trf).toContain("Weiss,Soeren");
      });

      it("transliterates the city (022) like swisschess does", () => {
        const trf = buildTrfExport(
          { ...tournament, city: "Göppingen" },
          [mkPlayer()],
          noRounds,
        );
        expect(trf).toMatch(/^022 Goeppingen$/m);
      });

      it("strips non-German diacritics", () => {
        const trf = buildTrfExport(tournament, [mkPlayer({ name: "Évry, José" })], noRounds);
        expect(trf).toContain("Evry,Jose");
      });

      it("produces an output that is pure ASCII", () => {
        const trf = buildTrfExport(
          { ...tournament, name: "Schöner Pokal", city: "Köln", chiefArbiter: "Jörg Müller" },
          [mkPlayer({ name: "Çağlar, Łukasz" })],
          noRounds,
        );
        expect(trf).toMatch(/^[\x00-\x7F]*$/);
      });
    });

    describe("complaint 2: gender column (col 10) must be populated", () => {
      it("maps stored M/F to FIDE lowercase m/w", () => {
        const trf = buildTrfExport(
          tournament,
          [mkPlayer({ sex: "M" }), mkPlayer({ id: "x2", sex: "F" })],
          noRounds,
        );
        const lines = playerLines(trf);
        expect(lines[0]![9]).toBe("m");
        expect(lines[1]![9]).toBe("w");
      });

      it("leaves the column blank for the diverse code D and unknown values", () => {
        const trf = buildTrfExport(
          tournament,
          [mkPlayer({ sex: "D" }), mkPlayer({ id: "x2", sex: null })],
          noRounds,
        );
        const lines = playerLines(trf);
        expect(lines[0]![9]).toBe(" ");
        expect(lines[1]![9]).toBe(" ");
      });

      it("still accepts already-lowercase m/w", () => {
        const trf = buildTrfExport(tournament, [mkPlayer({ sex: "w" })], noRounds);
        expect(playerLines(trf)[0]![9]).toBe("w");
      });
    });

    describe("complaint 3: consistent Last,First name spelling", () => {
      it.each(["Smith,John", "Smith, John", "Smith ,  John"])(
        "normalizes %s to Smith,John",
        (input) => {
          const trf = buildTrfExport(tournament, [mkPlayer({ name: input })], noRounds);
          expect(trf).toContain("Smith,John");
          expect(trf).not.toContain("Smith, John");
        },
      );

      it("leaves comma-less names untouched (cannot guess the split)", () => {
        const trf = buildTrfExport(tournament, [mkPlayer({ name: "Magnus Carlsen" })], noRounds);
        expect(trf).toContain("Magnus Carlsen");
      });
    });

    describe("complaint 4: ratings below 1400 must be blank", () => {
      it("blanks the rating field for a sub-1400 rating", () => {
        const trf = buildTrfExport(tournament, [mkPlayer({ ratingInternational: 1399 })], noRounds);
        expect(playerLines(trf)[0]!.slice(48, 52)).toBe("    ");
      });

      it("emits a rating of exactly 1400", () => {
        const trf = buildTrfExport(tournament, [mkPlayer({ ratingInternational: 1400 })], noRounds);
        expect(playerLines(trf)[0]!.slice(48, 52)).toBe("1400");
      });

      it("excludes sub-1400 players from the 072 rated-player count", () => {
        const trf = buildTrfExport(
          tournament,
          [mkPlayer({ ratingInternational: 1500 }), mkPlayer({ id: "x2", ratingInternational: 900 })],
          noRounds,
        );
        expect(trf).toMatch(/^072 1$/m);
      });
    });

    describe("complaint 5: year-only birth dates must not be padded to /01/01", () => {
      it("emits YYYY/  /  when the stored date is Jan 1 (year-only import)", () => {
        const trf = buildTrfExport(
          tournament,
          [mkPlayer({ birthDate: new Date("2004-01-01") })],
          noRounds,
        );
        expect(playerLines(trf)[0]!.slice(69, 79)).toBe("2004/  /  ");
      });

      it("emits the full date for a real (non-Jan-1) birth date", () => {
        const trf = buildTrfExport(
          tournament,
          [mkPlayer({ birthDate: new Date("1990-11-30") })],
          noRounds,
        );
        expect(playerLines(trf)[0]!.slice(69, 79)).toBe("1990/11/30");
      });
    });

    describe("complaint 6: federation (032) must be a valid 3-letter code", () => {
      it("omits a stray non-code value like 'C'", () => {
        const trf = buildTrfExport({ ...tournament, federation: "C" }, [mkPlayer()], noRounds);
        expect(trf).not.toMatch(/^032/m);
      });

      it("omits a full country name", () => {
        const trf = buildTrfExport({ ...tournament, federation: "Germany" }, [mkPlayer()], noRounds);
        expect(trf).not.toMatch(/^032/m);
      });

      it("uppercases a valid lowercase code", () => {
        const trf = buildTrfExport({ ...tournament, federation: "ger" }, [mkPlayer()], noRounds);
        expect(trf).toMatch(/^032 GER$/m);
      });

      it("drops an invalid player federation from cols 54-56", () => {
        const trf = buildTrfExport(tournament, [mkPlayer({ federation: "C" })], noRounds);
        expect(playerLines(trf)[0]!.slice(53, 56)).toBe("   ");
      });
    });

    it("round-trips the lowercase sex code back through the parser", () => {
      const trf = buildTrfExport(
        tournament,
        [mkPlayer({ sex: "M" }), mkPlayer({ id: "x2", sex: "F" })],
        noRounds,
      );
      const parsed = parse(trf);
      expect(parsed?.players.find((p) => p.pairingNumber === 1)?.sex).toBe("m");
      expect(parsed?.players.find((p) => p.pairingNumber === 2)?.sex).toBe("w");
    });
  });
});

describe("buildTrfExport — withdrawn players", () => {
  // 7-round Swiss, 3 rounds played. p4 withdrew (deactivated) after round 3:
  // their games are rated games and MUST stay in the file, for them and for
  // every opponent they met.
  const swiss = { ...tournament, rounds: 7 };
  const mk = (id: string, rank: number, extra: Partial<TrfPlayer> = {}): TrfPlayer => ({
    id,
    name: `Player${rank}, Test`,
    startingRank: rank,
    title: null,
    ratingInternational: 2000 + rank * 10,
    fideId: `10000${rank}`,
    birthDate: null,
    federation: "GER",
    sex: "M",
    ...extra,
  });
  const field = [
    mk("p1", 1, { active: true }),
    mk("p2", 2, { active: true }),
    mk("p3", 3, { active: true }),
    mk("p4", 4, { active: false }),
  ];
  const played = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "p1", blackPlayerId: "p4", result: "WHITE_WIN" },
        { whitePlayerId: "p2", blackPlayerId: "p3", result: "DRAW" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        { whitePlayerId: "p4", blackPlayerId: "p2", result: "WHITE_WIN" },
        { whitePlayerId: "p3", blackPlayerId: "p1", result: "DRAW" },
      ],
    },
    {
      roundNumber: 3,
      pairings: [
        { whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW" },
        { whitePlayerId: "p1", blackPlayerId: "p2", result: "BLACK_WIN" },
      ],
    },
  ];

  it("keeps the withdrawn player's line with all three played games", () => {
    const parsed = parse(buildTrfExport(swiss, field, played));
    expect(parsed?.players).toHaveLength(4);
    const withdrawn = parsed!.players.find((p) => p.pairingNumber === 4)!;
    expect(withdrawn.name).toBe("Player4,Test");
    expect(withdrawn.results.filter((r) => r.opponentId !== null)).toEqual([
      expect.objectContaining({ round: 1, opponentId: 1, color: "b", result: "0" }),
      expect.objectContaining({ round: 2, opponentId: 2, color: "w", result: "1" }),
      expect.objectContaining({ round: 3, opponentId: 3, color: "b", result: "=" }),
    ]);
    expect(withdrawn.points).toBe(1.5);
  });

  it("opponents' games against the withdrawn player keep their opponent number", () => {
    const parsed = parse(buildTrfExport(swiss, field, played));
    const byNumber = (n: number) => parsed!.players.find((p) => p.pairingNumber === n)!;
    expect(byNumber(1).results[0]).toEqual(
      expect.objectContaining({ round: 1, opponentId: 4, color: "w", result: "1" }),
    );
    expect(byNumber(2).results[1]).toEqual(
      expect.objectContaining({ round: 2, opponentId: 4, color: "b", result: "0" }),
    );
    expect(byNumber(3).results[2]).toEqual(
      expect.objectContaining({ round: 3, opponentId: 4, color: "w", result: "=" }),
    );
  });

  it("counts the withdrawn player in the 062/072 header counts", () => {
    const trf = buildTrfExport(swiss, field, played);
    expect(trf).toMatch(/^062 4$/m);
    expect(trf).toMatch(/^072 4$/m);
  });

  it("drops an inactive player who was never paired, keeping pairing numbers dense", () => {
    const withGhost = [...field, mk("ghost", 5, { active: false })];
    const trf = buildTrfExport(swiss, withGhost, played);
    const parsed = parse(trf);
    expect(parsed?.players.map((p) => p.pairingNumber)).toEqual([1, 2, 3, 4]);
    expect(trf).not.toContain("Player5,Test");
    expect(trf).toMatch(/^062 4$/m);
    expect(trf).toMatch(/^072 4$/m);
  });
});

describe("buildTrfExport — the rank column holds the place, not the start number (FINDING-02)", () => {
  // 3 players, 2 rounds: p3 wins both games (2.0), p2 a bye and a loss (1.0),
  // p1 a loss and a half-point bye (0.5).
  const mk = (id: string, startingRank: number): TrfPlayer => ({
    id,
    name: `Player${startingRank}, Test`,
    startingRank,
    title: null,
    ratingInternational: 2000,
    fideId: null,
    birthDate: null,
    federation: "GER",
    sex: "M",
  });
  const field = [mk("p1", 1), mk("p2", 2), mk("p3", 3)];
  const played = [
    {
      roundNumber: 1,
      pairings: [
        { whitePlayerId: "p3", blackPlayerId: "p1", result: "WHITE_WIN" },
        { whitePlayerId: "p2", blackPlayerId: null, result: "BYE" },
      ],
    },
    {
      roundNumber: 2,
      pairings: [
        { whitePlayerId: "p2", blackPlayerId: "p3", result: "BLACK_WIN" },
        { whitePlayerId: "p1", blackPlayerId: null, result: "HALF_POINT_BYE" },
      ],
    },
  ];
  const twoRounds = { ...tournament, rounds: 2 };
  /** Rank column (86-89) by starting number (5-8). */
  const ranks = (trf: string) =>
    Object.fromEntries(
      trf
        .split("\n")
        .filter((l) => l.startsWith("001"))
        .map((l) => [Number(l.slice(4, 8)), Number(l.slice(85, 89))]),
    );

  it("writes the place the standings give (they decide, not the points)", () => {
    // Whatever the standings say wins, e.g. an unplayed point not counted.
    const standings = new Map([["p3", 1], ["p1", 2], ["p2", 3]]);
    expect(ranks(buildTrfExport(twoRounds, field, played, standings))).toEqual({ 1: 2, 2: 3, 3: 1 });
  });

  it("without standings, ranks by points, then by start number", () => {
    expect(ranks(buildTrfExport(twoRounds, field, played))).toEqual({ 1: 3, 2: 2, 3: 1 });
    const level = [{ roundNumber: 1, pairings: [{ whitePlayerId: "p2", blackPlayerId: "p3", result: "DRAW" }] }];
    expect(ranks(buildTrfExport({ ...tournament, rounds: 1 }, field.slice(1), level))).toEqual({ 1: 1, 2: 2 });
  });

  it("a player the standings do not list comes after the listed ones", () => {
    const standings = new Map([["p1", 1], ["p3", 2]]);
    expect(ranks(buildTrfExport(twoRounds, field, played, standings))).toEqual({ 1: 1, 2: 3, 3: 2 });
  });

  it("parses back with the ranks (round trip)", () => {
    const parsed = parse(buildTrfExport(twoRounds, field, played));
    expect(parsed!.players.map((p) => [p.pairingNumber, p.rank])).toEqual([[1, 3], [2, 2], [3, 1]]);
  });
});

describe("assignTrfRanks", () => {
  it("keeps the shared ranks of the standings", () => {
    const ranks = assignTrfRanks(
      [
        { id: "a", pairingNumber: 1, points: 1 },
        { id: "b", pairingNumber: 2, points: 1 },
      ],
      new Map([["a", 1], ["b", 1]]),
    );
    expect([...ranks]).toEqual([[1, 1], [2, 1]]);
  });
});
