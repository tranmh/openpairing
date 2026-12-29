import { describe, expect, it } from "vitest";
import { decodeSwt, parseSwt, readText, RECORD_SIZE, HEADER_SIZE, CARD_SIZE } from "@/lib/parsers/swt";
import {
  buildSwtExport,
  buildSwtTeamExport,
  SwtExportNotSupportedError,
  type SwtPlayer,
  type SwtRound,
  type SwtTeamRound,
  type SwtTeamTournamentData,
  type SwtTournamentData,
} from "../swt-export";

const tournament = (over: Partial<SwtTournamentData> = {}): SwtTournamentData => ({
  name: "Test Open",
  type: "SWISS",
  location: "Musterstadt",
  federation: "GER",
  chiefArbiter: "A. Arbiter",
  deputyArbiter: null,
  dateFrom: new Date(Date.UTC(2026, 5, 14)),
  dateTo: new Date(Date.UTC(2026, 5, 15)),
  timeControl: "90 Min. plus 30 Sek.",
  rounds: 3,
  ...over,
});

const player = (n: number, over: Partial<SwtPlayer> = {}): SwtPlayer => ({
  id: `p${n}`,
  name: `Player ${n}`,
  startingRank: n,
  club: `Club ${n}`,
  ratingNational: 1500 + n,
  ratingInternational: 0,
  fideId: null,
  nationalId: null,
  pkz: null,
  birthDate: null,
  federation: "GER",
  sex: n % 2 ? "M" : "F",
  ...over,
});

function parseIndividual(bytes: Uint8Array) {
  const parsed = parseSwt(bytes);
  if (!parsed.ok || parsed.kind !== "individual") throw new Error("not an individual file");
  return parsed.input;
}

function parseTeam(bytes: Uint8Array) {
  const parsed = parseSwt(bytes);
  if (!parsed.ok || parsed.kind !== "team") throw new Error(parsed.ok ? "not a team file" : parsed.error.message);
  return parsed.input;
}

const codes = (notes: { code: string }[]) => notes.map((n) => n.code);

describe("buildSwtExport (individual)", () => {
  it("writes the tournament and the player data the importer reads back", () => {
    const players = [
      player(1, { nationalId: "C0327-1234", pkz: "10012345", fideId: "4600001", birthDate: new Date(Date.UTC(2015, 0, 1)), ratingInternational: 1650 }),
      player(2, { birthDate: new Date(Date.UTC(2016, 4, 7)) }),
    ];
    const { bytes, notes } = buildSwtExport(tournament(), players, []);
    const input = parseIndividual(bytes);
    expect(input.tournament).toMatchObject({
      name: "Test Open",
      type: "SWISS",
      rounds: 3,
      location: "Musterstadt",
      federation: "GER",
      chiefArbiter: "A. Arbiter",
      timeControl: "90 Min. plus 30 Sek.",
      dateFrom: "2026-06-14",
      dateTo: "2026-06-15",
    });
    expect(input.players[0]).toMatchObject({
      name: "Player 1",
      club: "Club 1",
      ratingNational: 1501,
      ratingInternational: 1650,
      nationalId: "C0327-1234",
      pkz: "10012345",
      fideId: "4600001",
      birthDate: "2015-01-01",
      sex: "M",
    });
    expect(input.players[1]).toMatchObject({ birthDate: "2016-05-07", sex: "F" });
    expect(codes(notes)).toEqual(["UNPROVEN_FIELDS"]);
  });

  it("round robin: sets the round-robin flag", () => {
    const { bytes } = buildSwtExport(tournament({ type: "ROUND_ROBIN" }), [player(1), player(2)], []);
    expect(decodeSwt(bytes).roundRobin).toBe(true);
    expect(parseIndividual(bytes).tournament.type).toBe("ROUND_ROBIN");
  });

  it("writes every result kind, byes, an absent player and an open round", () => {
    const players = [1, 2, 3, 4, 5, 6, 7].map((n) => player(n));
    const rounds: SwtRound[] = [
      {
        roundNumber: 1,
        status: "COMPLETED",
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN", boardNumber: 1 },
          { whitePlayerId: "p3", blackPlayerId: "p4", result: "DRAW", boardNumber: 2 },
          { whitePlayerId: "p5", blackPlayerId: "p6", result: "BLACK_WIN", boardNumber: 3 },
          { whitePlayerId: "p7", blackPlayerId: null, result: "BYE", boardNumber: 4 },
        ],
      },
      {
        roundNumber: 2,
        status: "COMPLETED",
        pairings: [
          { whitePlayerId: "p2", blackPlayerId: "p1", result: "WHITE_WIN_FORFEIT", boardNumber: 1 },
          { whitePlayerId: "p4", blackPlayerId: "p3", result: "BLACK_WIN_FORFEIT", boardNumber: 2 },
          { whitePlayerId: "p6", blackPlayerId: "p7", result: "DOUBLE_FORFEIT", boardNumber: 3 },
          { whitePlayerId: "p5", blackPlayerId: null, result: "HALF_POINT_BYE", boardNumber: 4 },
        ],
      },
      {
        roundNumber: 3,
        status: "PAIRED",
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p3", result: "NOT_PLAYED", boardNumber: 1 },
          { whitePlayerId: "p2", blackPlayerId: "p4", result: "DRAW", boardNumber: 2 },
          { whitePlayerId: "p5", blackPlayerId: "p7", result: "DRAW_FORFEIT", boardNumber: 3 },
          { whitePlayerId: "p6", blackPlayerId: null, result: "ZERO_POINT_BYE", boardNumber: 4 },
        ],
      },
    ];
    const { bytes, notes } = buildSwtExport(tournament(), players, rounds);
    const input = parseIndividual(bytes);
    const results = input.rounds.map((r) =>
      r.pairings.map((p) => [p.whitePairingNumber, p.blackPairingNumber, p.result, p.boardNumber]),
    );
    expect(results).toEqual(
      rounds.map((r) => r.pairings.map((p) => [+p.whitePlayerId.slice(1), p.blackPlayerId ? +p.blackPlayerId.slice(1) : null, p.result, p.boardNumber])),
    );
    expect(input.rounds.map((r) => r.status)).toEqual(["COMPLETED", "COMPLETED", "IN_PROGRESS"]);
    expect(input.inferredStatus).toBe("IN_PROGRESS");
    const file = decodeSwt(bytes);
    expect(file.roundsPlayed).toBe(2);
    expect(file.roundsPaired).toBe(3);
    // The bye entry is appended and not imported as a player.
    expect(file.entries.at(-1)?.name).toBe("spielfrei");
    // The dummy's card holds a loss for every bye value (as SwissChess writes it).
    expect(file.entries.at(-1)!.cards.map((c) => c.result)).toEqual([1, 1, 1]);
    expect(input.players).toHaveLength(7);
    expect(codes(notes)).toEqual(["UNPROVEN_FIELDS"]);
  });

  it("leaves a player without a pairing absent and marks withdrawn players", () => {
    const players = [player(1), player(2), player(3, { active: false })];
    const rounds: SwtRound[] = [
      { roundNumber: 1, status: "COMPLETED", pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW", boardNumber: 1 }] },
    ];
    const { bytes } = buildSwtExport(tournament(), players, rounds);
    const input = parseIndividual(bytes);
    expect(input.players[2].active).toBe(false);
    expect(input.players[0].active).toBeUndefined();
    expect(input.rounds[0].pairings).toHaveLength(1);
    expect(decodeSwt(bytes).entries[2].cards[0].colour).toBe(0);
  });

  it("renumbers rounds by their order and raises the planned rounds to the exported ones", () => {
    const rounds: SwtRound[] = [
      { roundNumber: 7, status: "COMPLETED", pairings: [{ whitePlayerId: "p2", blackPlayerId: "p1", result: "DRAW", boardNumber: 1 }] },
      { roundNumber: 3, status: "COMPLETED", pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN", boardNumber: 1 }] },
    ];
    const { bytes } = buildSwtExport(tournament({ rounds: 1 }), [player(1), player(2)], rounds);
    const input = parseIndividual(bytes);
    expect(input.tournament.rounds).toBe(2);
    expect(input.rounds.map((r) => r.pairings[0].result)).toEqual(["WHITE_WIN", "DRAW"]);
  });

  it("writes the caches SwissChess keeps: rank on the card, Buchholz and rank in the record", () => {
    const rounds: SwtRound[] = [
      { roundNumber: 1, status: "COMPLETED", pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "WHITE_WIN", boardNumber: 1 }] },
    ];
    const { bytes } = buildSwtExport(tournament({ rounds: 1 }), [player(1), player(2)], rounds);
    const card = (entry: number) => HEADER_SIZE + entry * CARD_SIZE;
    // Card @0 = −rank after the round; @17 = float mark (0x10 / 0x20 only with different scores before).
    expect(bytes[card(0)] | (bytes[card(0) + 1] << 8)).toBe(0x10000 - 1);
    expect(bytes[card(1)] | (bytes[card(1) + 1] << 8)).toBe(0x10000 - 2);
    const rec = (entry: number) => HEADER_SIZE + 2 * CARD_SIZE + entry * RECORD_SIZE;
    expect(bytes[rec(0) + 221]).toBe(1);
    expect(bytes[rec(1) + 221]).toBe(2);
    expect(bytes[rec(0) + 292]).toBe(2); // points × 2
    expect(bytes[rec(1) + 296]).toBe(2); // Buchholz × 2 = the winner's points
  });

  it("folds and cuts texts, and reports both", () => {
    const { bytes, notes } = buildSwtExport(
      tournament({ name: "Turnier ".repeat(12) }),
      [player(1, { name: "Łukasz Ńowak" }), player(2)],
      [],
    );
    const file = decodeSwt(bytes);
    expect(file.entries[0].name).toBe("Lukasz Nowak");
    expect(file.header.title.length).toBeLessThanOrEqual(62);
    expect(codes(notes)).toEqual(expect.arrayContaining(["TEXT_TRUNCATED", "TEXT_FOLDED"]));
  });

  it("notes data it cannot hold: sex D, a long member number, a non-DSB national id, titles", () => {
    const { bytes, notes } = buildSwtExport(
      tournament(),
      [player(1, { sex: "D" }), player(2, { nationalId: "C0327-12345" }), player(3, { nationalId: "ABC" }), player(4, { title: "FM" })],
      [],
    );
    expect(notes.filter((n) => n.code === "NOT_REPRESENTABLE")).toHaveLength(4);
    const input = parseIndividual(bytes);
    expect(input.players[0].sex).toBeUndefined();
    expect(input.players[1].nationalId).toBeUndefined();
  });

  it("notes several byes in one round as an inferred encoding", () => {
    const rounds: SwtRound[] = [
      {
        roundNumber: 1,
        status: "COMPLETED",
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW", boardNumber: 1 },
          { whitePlayerId: "p3", blackPlayerId: null, result: "BYE", boardNumber: 2 },
          { whitePlayerId: "p4", blackPlayerId: null, result: "HALF_POINT_BYE", boardNumber: 3 },
        ],
      },
    ];
    const { bytes, notes } = buildSwtExport(tournament(), [1, 2, 3, 4].map((n) => player(n)), rounds);
    expect(codes(notes)).toContain("INFERRED_ENCODING");
    expect(parseIndividual(bytes).rounds[0].pairings.map((p) => p.result)).toEqual(["DRAW", "BYE", "HALF_POINT_BYE"]);
  });

  it("refuses other types, unknown players and too many rounds", () => {
    const refusal = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        expect(e).toBeInstanceOf(SwtExportNotSupportedError);
        expect((e as SwtExportNotSupportedError).code).toBe("SWT_EXPORT_NOT_SUPPORTED");
        return (e as SwtExportNotSupportedError).reason;
      }
      throw new Error("no refusal");
    };
    expect(refusal(() => buildSwtExport(tournament({ type: "KNOCKOUT" }), [player(1)], []))).toBe("TYPE");
    expect(refusal(() => buildSwtExport(tournament({ type: "WAM" }), [player(1)], []))).toBe("TYPE");
    expect(refusal(() => buildSwtExport(tournament({ type: "SWISS_TEAM" }), [player(1)], []))).toBe("TYPE");
    expect(
      refusal(() =>
        buildSwtExport(tournament(), [player(1)], [
          { roundNumber: 1, status: "PAIRED", pairings: [{ whitePlayerId: "p1", blackPlayerId: "x", result: "DRAW", boardNumber: 1 }] },
        ]),
      ),
    ).toBe("UNKNOWN_PARTICIPANT");
    expect(refusal(() => buildSwtExport(tournament({ rounds: 120 }), [player(1)], []))).toBe("TOO_MANY_ROUNDS");
  });
});

// ==================================================================== team

const teamTournament = (over: Partial<SwtTeamTournamentData> = {}): SwtTeamTournamentData => ({
  ...tournament({ type: "SWISS_TEAM", rounds: 2 }),
  boardCount: 2,
  ...over,
});

/** Teams A (p1-p3, p3 a reserve), B (p4-p6), C (p7-p8), D (p9-p10). */
function teamSetup() {
  const players = Array.from({ length: 10 }, (_, i) => player(i + 1));
  const teams = [
    { id: "A", name: "Team A", startingRank: 1, members: ["p1", "p2", "p3"] },
    { id: "B", name: "Team B", startingRank: 2, members: ["p4", "p5", "p6"] },
    { id: "C", name: "Team C", startingRank: 3, members: ["p7", "p8"] },
    { id: "D", name: "Team D", startingRank: 4, members: ["p9", "p10"] },
  ];
  return { players, teams };
}

describe("buildSwtTeamExport", () => {
  it("writes teams, rosters, matches and board colours the importer reads back", () => {
    const { players, teams } = teamSetup();
    const rounds: SwtTeamRound[] = [
      {
        roundNumber: 1,
        status: "COMPLETED",
        matches: [
          {
            homeTeamId: "A",
            awayTeamId: "B",
            boards: [
              { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4", result: "WHITE_WIN", whiteIsHome: true },
              { boardNumber: 2, whitePlayerId: "p5", blackPlayerId: "p2", result: "DRAW", whiteIsHome: false },
            ],
          },
          {
            homeTeamId: "C",
            awayTeamId: "D",
            boards: [
              { boardNumber: 1, whitePlayerId: "p7", blackPlayerId: "p9", result: "BLACK_WIN_FORFEIT", whiteIsHome: true },
              { boardNumber: 2, whitePlayerId: "p10", blackPlayerId: "p8", result: "BLACK_WIN", whiteIsHome: false },
            ],
          },
        ],
      },
    ];
    const { bytes, notes } = buildSwtTeamExport(teamTournament(), players, teams, rounds);
    const input = parseTeam(bytes);
    expect(input.tournament).toMatchObject({ type: "SWISS_TEAM", boardCount: 2 });
    expect(input.teams.map((t) => [t.name, t.members])).toEqual([
      ["Team A", [1, 2, 3]],
      ["Team B", [4, 5, 6]],
      ["Team C", [7, 8]],
      ["Team D", [9, 10]],
    ]);
    const m = input.rounds[0].matches;
    expect(m.map((x) => [x.homeTeam, x.awayTeam])).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(m[0].boards.map((b) => [b.boardNumber, b.whitePairingNumber, b.blackPairingNumber, b.result, b.whiteIsHome])).toEqual([
      [1, 1, 4, "WHITE_WIN", true],
      [2, 5, 2, "DRAW", false],
    ]);
    expect(m[1].boards.map((b) => b.result)).toEqual(["BLACK_WIN_FORFEIT", "BLACK_WIN"]);
    // The reserve has no card colour but a line-up place after the boards.
    const reserve = decodeSwt(bytes).entries[2].cards[0];
    expect(reserve.colour).toBe(0);
    expect(reserve.lineup).toBe(3);
    expect(codes(notes)).toContain("INFERRED_ENCODING"); // the forfeited board
  });

  it("writes a team bye, a short team and an open round in the importer's inferred encodings", () => {
    const { players, teams } = teamSetup();
    const rounds: SwtTeamRound[] = [
      {
        roundNumber: 1,
        status: "PAIRED",
        matches: [
          {
            homeTeamId: "A",
            awayTeamId: "B",
            boards: [
              { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p4", result: "NOT_PLAYED", whiteIsHome: true },
              { boardNumber: 2, whitePlayerId: "p5", blackPlayerId: null, result: "WHITE_WIN_FORFEIT", whiteIsHome: false },
            ],
          },
          { homeTeamId: "C", awayTeamId: null, boards: [] },
        ],
      },
    ];
    const { bytes, notes } = buildSwtTeamExport(teamTournament({ rounds: 1 }), players, teams, rounds);
    const input = parseTeam(bytes);
    const [match, bye] = input.rounds[0].matches;
    expect(match.boards.map((b) => [b.boardNumber, b.whitePairingNumber, b.blackPairingNumber, b.result, b.whiteIsHome])).toEqual([
      [1, 1, 4, "NOT_PLAYED", true],
      [2, 5, null, "WHITE_WIN_FORFEIT", false],
    ]);
    expect(bye).toMatchObject({ homeTeam: 3, awayTeam: null });
    expect(input.rounds[0].status).toBe("PAIRED"); // no game result yet
    const inferred = notes.find((n) => n.code === "INFERRED_ENCODING");
    expect(Object.keys((inferred?.context as { rounds: object }).rounds)).toEqual(
      expect.arrayContaining(["team bye", "short team (board won by forfeit)", "open round (no result yet)"]),
    );
  });

  it("keeps the players' starting order even when a team's members are not contiguous", () => {
    const { players, teams } = teamSetup();
    const late = player(11, { startingRank: 11 });
    const { bytes } = buildSwtTeamExport(
      teamTournament(),
      [...players, late],
      [{ ...teams[0], members: ["p1", "p2", "p3", "p11"] }, ...teams.slice(1)],
      [],
    );
    const file = decodeSwt(bytes);
    expect(file.entries.at(-1)?.team).toEqual({ number: 1, position: 4 });
    expect(parseTeam(bytes).teams[0].members).toEqual([1, 2, 3, 11]);
  });

  it("refuses other types, bad board counts and unknown teams", () => {
    const { players, teams } = teamSetup();
    expect(() => buildSwtTeamExport(teamTournament({ type: "KNOCKOUT_TEAM" }), players, teams, [])).toThrow(SwtExportNotSupportedError);
    expect(() => buildSwtTeamExport(teamTournament({ boardCount: 0 }), players, teams, [])).toThrow(/boards/);
    expect(() =>
      buildSwtTeamExport(teamTournament(), players, teams, [
        { roundNumber: 1, status: "PAIRED", matches: [{ homeTeamId: "A", awayTeamId: "Z", boards: [] }] },
      ]),
    ).toThrow(SwtExportNotSupportedError);
    expect(() =>
      buildSwtTeamExport(teamTournament(), players, teams, [
        {
          roundNumber: 1,
          status: "PAIRED",
          matches: [
            { homeTeamId: "A", awayTeamId: "B", boards: [{ boardNumber: 3, whitePlayerId: "p1", blackPlayerId: "p4", result: "DRAW", whiteIsHome: true }] },
          ],
        },
      ]),
    ).toThrow(/board 3/);
  });

  it("notes players in no team", () => {
    const { players, teams } = teamSetup();
    const { notes } = buildSwtTeamExport(teamTournament(), [...players, player(99)], teams, []);
    expect(notes.find((n) => n.code === "NOT_REPRESENTABLE")?.context).toEqual({ count: 1 });
  });

  it("header text slots hold no stale bytes after the NUL", () => {
    const { bytes } = buildSwtExport(tournament({ name: "A" }), [player(1)], []);
    expect(readText(bytes, 245, 63)).toBe("A");
    expect([...bytes.subarray(246, 308)].every((b) => b === 0)).toBe(true);
  });
});
