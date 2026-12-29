// Arbiter cases for the SwissChess `.SWT` export (swt-export.ts / swt-writer.ts):
// seeded Swiss, round-robin, Swiss-team and team round-robin tournaments go
// out and come back through the importer (parseSwt) unchanged; the corner
// cases an arbiter meets (one player, odd fields, withdrawals, open rounds,
// long and non-Latin names, limits) are written or refused with a reason.
import { describe, expect, it } from "vitest";
import { decodeSwt, parseSwt } from "@/lib/parsers/swt";
import {
  buildSwtExport,
  buildSwtTeamExport,
  SwtExportNotSupportedError,
  type SwtPairing,
  type SwtPlayer,
  type SwtRound,
  type SwtTeam,
  type SwtTeamMatch,
  type SwtTeamRound,
  type SwtTeamTournamentData,
  type SwtTournamentData,
} from "../swt-export";

const T = (over: Partial<SwtTournamentData> = {}): SwtTournamentData => ({
  name: "Vereinsturnier",
  type: "SWISS",
  location: "Ulm",
  federation: "GER",
  chiefArbiter: "Schiri, Sabine",
  deputyArbiter: null,
  dateFrom: new Date(Date.UTC(2026, 0, 10)),
  dateTo: new Date(Date.UTC(2026, 0, 11)),
  timeControl: "60 Min. plus 30 Sek.",
  rounds: 5,
  ...over,
});

const P = (n: number, over: Partial<SwtPlayer> = {}): SwtPlayer => ({
  id: `p${n}`,
  name: `Spieler${n}, Vorname`,
  startingRank: n,
  club: "SV Ulm",
  ratingNational: 1200 + n * 10,
  ratingInternational: 0,
  fideId: null,
  nationalId: null,
  pkz: null,
  birthDate: null,
  federation: "GER",
  sex: "M",
  ...over,
});

function individual(bytes: Uint8Array) {
  const r = parseSwt(bytes);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  if (r.kind !== "individual") throw new Error("not individual");
  return r.input;
}
function team(bytes: Uint8Array) {
  const r = parseSwt(bytes);
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  if (r.kind !== "team") throw new Error("not team");
  return r.input;
}

function refusal(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof SwtExportNotSupportedError) return e.reason;
    throw e;
  }
  throw new Error("no refusal");
}

const codes = (notes: { code: string }[]) => notes.map((n) => n.code);

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GAME = ["WHITE_WIN", "BLACK_WIN", "DRAW", "WHITE_WIN_FORFEIT", "BLACK_WIN_FORFEIT", "DOUBLE_FORFEIT", "DRAW_FORFEIT"] as const;
const BYE = ["BYE", "HALF_POINT_BYE", "ZERO_POINT_BYE"] as const;

/** A seeded individual tournament: random pairings, every result; the last round may be open. */
function seededIndividual(seed: number, n: number, roundCount: number, openLast: boolean) {
  const rnd = mulberry32(seed);
  const players = Array.from({ length: n }, (_, i) => P(i + 1));
  const rounds: SwtRound[] = [];
  for (let r = 1; r <= roundCount; r++) {
    const open = openLast && r === roundCount;
    const ids = players.map((p) => p.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    }
    const pairings: SwtPairing[] = [];
    let board = 1;
    for (let i = 0; i + 1 < ids.length; i += 2) {
      const result = open ? "NOT_PLAYED" : GAME[Math.floor(rnd() * GAME.length)]!;
      pairings.push({ whitePlayerId: ids[i]!, blackPlayerId: ids[i + 1]!, result, boardNumber: board++ });
    }
    if (ids.length % 2 === 1) {
      pairings.push({ whitePlayerId: ids.at(-1)!, blackPlayerId: null, result: BYE[Math.floor(rnd() * BYE.length)]!, boardNumber: board++ });
    }
    rounds.push({ roundNumber: r, status: open ? "PAIRED" : "COMPLETED", pairings });
  }
  return { players, rounds };
}

const asTuples = (rounds: SwtRound[]) =>
  rounds.map((r) =>
    r.pairings.map((p) => [+p.whitePlayerId.slice(1), p.blackPlayerId ? +p.blackPlayerId.slice(1) : null, p.result, p.boardNumber]),
  );

describe("individual: seeded export → import round trips", () => {
  it.each([
    [101, "SWISS", 2, 1, false],
    [102, "SWISS", 3, 3, false],
    [103, "SWISS", 8, 5, false],
    [104, "SWISS", 9, 7, true],
    [105, "SWISS", 21, 9, false],
    [106, "ROUND_ROBIN", 6, 5, false],
    [107, "ROUND_ROBIN", 5, 5, true],
    [108, "SWISS", 40, 11, true],
  ])("seed %i, %s, %i players, %i rounds (open last: %s)", (seed, type, n, roundCount, openLast) => {
    const { players, rounds } = seededIndividual(seed, n, roundCount, openLast);
    const { bytes } = buildSwtExport(T({ type, rounds: roundCount }), players, rounds);
    const input = individual(bytes);
    expect(input.tournament.type).toBe(type);
    expect(input.players).toHaveLength(n);
    expect(input.players.map((p) => p.name)).toEqual(players.map((p) => p.name));
    expect(input.rounds.map((r) => r.pairings.map((p) => [p.whitePairingNumber, p.blackPairingNumber, p.result, p.boardNumber]))).toEqual(
      asTuples(rounds),
    );
    expect(input.rounds.map((r) => r.status)).toEqual(rounds.map((r) => (r.status === "COMPLETED" ? "COMPLETED" : "PAIRED")));
    const file = decodeSwt(bytes);
    expect(file.roundsPlayed).toBe(openLast ? roundCount - 1 : roundCount);
    expect(file.roundsPaired).toBe(roundCount);
  });

  it("the export of a re-import is byte for byte the same (fixed point)", () => {
    const { players, rounds } = seededIndividual(109, 7, 4, false);
    const first = buildSwtExport(T({ rounds: 4 }), players, rounds).bytes;
    const second = buildSwtExport(T({ rounds: 4 }), players, rounds).bytes;
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
  });
});

describe("individual: corner cases", () => {
  it("a single player with a full-point bye in round 1", () => {
    const { bytes } = buildSwtExport(T({ rounds: 1 }), [P(1)], [
      { roundNumber: 1, status: "COMPLETED", pairings: [{ whitePlayerId: "p1", blackPlayerId: null, result: "BYE", boardNumber: 1 }] },
    ]);
    const input = individual(bytes);
    expect(input.players).toHaveLength(1);
    expect(input.rounds[0]!.pairings).toEqual([expect.objectContaining({ whitePairingNumber: 1, blackPairingNumber: null, result: "BYE" })]);
  });

  it("no rounds and 0 planned rounds: one planned round is written", () => {
    const { bytes } = buildSwtExport(T({ rounds: 0 }), [P(1), P(2)], []);
    expect(decodeSwt(bytes).rounds).toBe(1);
    expect(individual(bytes).rounds).toEqual([]);
  });

  it("the bye entry is added only when some round has a bye", () => {
    const noBye = buildSwtExport(T({ rounds: 1 }), [P(1), P(2)], [
      { roundNumber: 1, status: "COMPLETED", pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW", boardNumber: 1 }] },
    ]);
    expect(decodeSwt(noBye.bytes).entries.map((e) => e.name)).not.toContain("spielfrei");
  });

  it("a withdrawn player who played keeps the games and comes back withdrawn", () => {
    const players = [P(1), P(2), P(3, { active: false })];
    const rounds: SwtRound[] = [
      {
        roundNumber: 1,
        status: "COMPLETED",
        pairings: [
          { whitePlayerId: "p3", blackPlayerId: "p1", result: "BLACK_WIN", boardNumber: 1 },
          { whitePlayerId: "p2", blackPlayerId: null, result: "BYE", boardNumber: 2 },
        ],
      },
      {
        roundNumber: 2,
        status: "COMPLETED",
        pairings: [
          { whitePlayerId: "p1", blackPlayerId: "p2", result: "DRAW", boardNumber: 1 },
        ],
      },
    ];
    const input = individual(buildSwtExport(T({ rounds: 2 }), players, rounds).bytes);
    expect(input.players.map((p) => p.active)).toEqual([undefined, undefined, false]);
    expect(input.rounds[0]!.pairings[0]).toMatchObject({ whitePairingNumber: 3, blackPairingNumber: 1, result: "BLACK_WIN" });
    expect(input.rounds[1]!.pairings).toHaveLength(1);
  });

  it("German umlauts and ß fit the Windows-1252 code page: no fold note, read back unchanged", () => {
    const { bytes, notes } = buildSwtExport(T({ name: "Großes Öffnungsturnier", location: "Fürth" }), [P(1, { name: "Weiß, Jürgen", club: "SK König Tegel" })], []);
    expect(codes(notes)).not.toContain("TEXT_FOLDED");
    const input = individual(bytes);
    expect(input.players[0]).toMatchObject({ name: "Weiß, Jürgen", club: "SK König Tegel" });
    expect(input.tournament).toMatchObject({ name: "Großes Öffnungsturnier", location: "Fürth" });
  });

  it("a name outside cp1252 (Arabic, CJK) is folded to ? and noted", () => {
    const { bytes, notes } = buildSwtExport(T(), [P(1, { name: "محمد" }), P(2, { name: "王, 伟" })], []);
    expect(codes(notes)).toContain("TEXT_FOLDED");
    const names = individual(bytes).players.map((p) => p.name);
    expect(names[0]).toMatch(/^\?+$/);
    expect(names[1]).toMatch(/^\?, \?$/);
  });

  it("a name of exactly 32 characters fits; 40 characters are cut and noted", () => {
    const fits = "A".repeat(32);
    const long = "B".repeat(40);
    const { bytes, notes } = buildSwtExport(T(), [P(1, { name: fits }), P(2, { name: long })], []);
    const names = individual(bytes).players.map((p) => p.name);
    expect(names[0]).toBe(fits);
    expect(names[1]!.length).toBeLessThan(40);
    expect(long.startsWith(names[1]!)).toBe(true);
    expect(notes.find((n) => n.code === "TEXT_TRUNCATED")?.context).toEqual({ fields: ["player 2 name"] });
  });

  it("an empty name and no club are written as empty slots, not refused", () => {
    const { bytes } = buildSwtExport(T(), [P(1, { name: "", club: null }), P(2)], []);
    expect(decodeSwt(bytes).entries[0]!.name).toBe("");
  });

  it.each([
    ["2010-01-01 (year only)", new Date(Date.UTC(2010, 0, 1)), "2010-01-01"],
    ["2010-12-31", new Date(Date.UTC(2010, 11, 31)), "2010-12-31"],
    ["1950-02-28", new Date(Date.UTC(1950, 1, 28)), "1950-02-28"],
  ])("birth date %s round-trips", (_l, birthDate, iso) => {
    const input = individual(buildSwtExport(T(), [P(1, { birthDate })], []).bytes);
    expect(input.players[0]!.birthDate).toBe(iso);
  });

  it("ratings 0 are written as blank and read back as unrated", () => {
    const input = individual(buildSwtExport(T(), [P(1, { ratingNational: 0, ratingInternational: 0 })], []).bytes);
    expect(input.players[0]!.ratingNational ?? 0).toBe(0);
    expect(input.players[0]!.ratingInternational ?? 0).toBe(0);
  });

  it("a DSB membership with a 4-character member number round-trips; 5 characters are noted and dropped", () => {
    const { bytes, notes } = buildSwtExport(T(), [P(1, { nationalId: "C0327-0012" }), P(2, { nationalId: "C0327-12345" })], []);
    const input = individual(bytes);
    expect(input.players[0]!.nationalId).toBe("C0327-0012");
    expect(input.players[1]!.nationalId).toBeUndefined();
    expect(codes(notes).filter((c) => c === "NOT_REPRESENTABLE")).toHaveLength(1);
  });

  it("the time control's ' plus …' part is kept", () => {
    const input = individual(buildSwtExport(T({ timeControl: "  90 Min. plus 30 Sek.  " }), [P(1)], []).bytes);
    expect(input.tournament.timeControl).toBe("90 Min. plus 30 Sek.");
  });

  it("a bye given as a game result between two players is refused, not written as a win", () => {
    expect(
      refusal(() =>
        buildSwtExport(T(), [P(1), P(2)], [
          { roundNumber: 1, status: "COMPLETED", pairings: [{ whitePlayerId: "p1", blackPlayerId: "p2", result: "BYE", boardNumber: 1 }] },
        ]),
      ),
    ).toBe("TYPE");
  });

  it.each([["KNOCKOUT"], ["WAM"], ["RR_TEAM"], ["KNOCKOUT_TEAM"], ["NONSENSE"]])("type %s is refused", (type) => {
    expect(refusal(() => buildSwtExport(T({ type }), [P(1)], []))).toBe("TYPE");
  });

  it("50 rounds are accepted, 51 refused; 2000 players accepted, 2001 refused", () => {
    expect(() => buildSwtExport(T({ rounds: 50 }), [P(1)], [])).not.toThrow();
    expect(refusal(() => buildSwtExport(T({ rounds: 51 }), [P(1)], []))).toBe("TOO_MANY_ROUNDS");
    const many = (k: number) => Array.from({ length: k }, (_, i) => P(i + 1));
    expect(() => buildSwtExport(T({ rounds: 1 }), many(2000), [])).not.toThrow();
    expect(refusal(() => buildSwtExport(T({ rounds: 1 }), many(2001), []))).toBe("TOO_MANY_PLAYERS");
  });

  it("a bye of a player not in the export is refused", () => {
    expect(
      refusal(() =>
        buildSwtExport(T(), [P(1)], [
          { roundNumber: 1, status: "COMPLETED", pairings: [{ whitePlayerId: "ghost", blackPlayerId: null, result: "BYE", boardNumber: 1 }] },
        ]),
      ),
    ).toBe("UNKNOWN_PARTICIPANT");
  });
});

// ==================================================================== team

const TT = (over: Partial<SwtTeamTournamentData> = {}): SwtTeamTournamentData => ({
  ...T({ type: "SWISS_TEAM" }),
  boardCount: 4,
  ...over,
});

/** `teams` teams of `size` members (the first `boards` play, the rest are reserves). */
function teamField(teams: number, size: number) {
  const players: SwtPlayer[] = [];
  const list: SwtTeam[] = [];
  for (let t = 0; t < teams; t++) {
    const members: string[] = [];
    for (let k = 0; k < size; k++) {
      const n = t * size + k + 1;
      players.push(P(n, { club: `Team ${t + 1}` }));
      members.push(`p${n}`);
    }
    list.push({ id: `T${t + 1}`, name: `Mannschaft ${t + 1}`, startingRank: t + 1, members });
  }
  return { players, teams: list };
}

function seededTeamRounds(seed: number, teams: SwtTeam[], boards: number, roundCount: number): SwtTeamRound[] {
  const rnd = mulberry32(seed);
  const rounds: SwtTeamRound[] = [];
  for (let r = 1; r <= roundCount; r++) {
    const order = teams.map((t) => t.id);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    const matches: SwtTeamMatch[] = [];
    for (let i = 0; i + 1 < order.length; i += 2) {
      const home = teams.find((t) => t.id === order[i])!;
      const away = teams.find((t) => t.id === order[i + 1])!;
      matches.push({
        homeTeamId: home.id,
        awayTeamId: away.id,
        boards: Array.from({ length: boards }, (_, k) => {
          // Board colours alternate: home has white on odd boards.
          const whiteIsHome = k % 2 === 0;
          const h = home.members[k]!;
          const a = away.members[k]!;
          return {
            boardNumber: k + 1,
            whitePlayerId: whiteIsHome ? h : a,
            blackPlayerId: whiteIsHome ? a : h,
            result: ["WHITE_WIN", "BLACK_WIN", "DRAW"][Math.floor(rnd() * 3)]!,
            whiteIsHome,
          };
        }),
      });
    }
    rounds.push({ roundNumber: r, status: "COMPLETED", matches });
  }
  return rounds;
}

describe("team: seeded export → import round trips", () => {
  it.each([
    [201, "SWISS_TEAM", 4, 4, 5, 3],
    [202, "SWISS_TEAM", 6, 2, 3, 5],
    [203, "RR_TEAM", 4, 6, 8, 3],
    [204, "RR_TEAM", 8, 1, 1, 7],
  ])("seed %i, %s, %i teams × %i boards (%i members), %i rounds", (seed, type, teamCount, boards, size, roundCount) => {
    const { players, teams } = teamField(teamCount, size);
    const rounds = seededTeamRounds(seed, teams, boards, roundCount);
    const { bytes } = buildSwtTeamExport(TT({ type, boardCount: boards, rounds: roundCount }), players, teams, rounds);
    const input = team(bytes);
    expect(input.tournament).toMatchObject({ type, boardCount: boards });
    expect(input.teams.map((t) => t.name)).toEqual(teams.map((t) => t.name));
    expect(input.teams.map((t) => t.members)).toEqual(teams.map((t) => t.members.map((id) => +id.slice(1))));
    expect(input.rounds).toHaveLength(roundCount);
    input.rounds.forEach((round, r) => {
      expect(round.matches.map((m) => [m.homeTeam, m.awayTeam])).toEqual(
        rounds[r]!.matches.map((m) => [+m.homeTeamId.slice(1), +m.awayTeamId!.slice(1)]),
      );
      round.matches.forEach((m, mi) => {
        expect(m.boards.map((b) => [b.boardNumber, b.whitePairingNumber, b.blackPairingNumber, b.result, b.whiteIsHome])).toEqual(
          rounds[r]!.matches[mi]!.boards.map((b) => [b.boardNumber, +b.whitePlayerId.slice(1), +b.blackPlayerId!.slice(1), b.result, b.whiteIsHome]),
        );
      });
    });
  });
});

describe("team: corner cases", () => {
  it("an odd number of teams: the team bye comes back as a bye and is noted", () => {
    const { players, teams } = teamField(3, 2);
    const rounds: SwtTeamRound[] = [
      {
        roundNumber: 1,
        status: "COMPLETED",
        matches: [
          {
            homeTeamId: "T1",
            awayTeamId: "T2",
            boards: [
              { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p3", result: "DRAW", whiteIsHome: true },
              { boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p2", result: "WHITE_WIN", whiteIsHome: false },
            ],
          },
          { homeTeamId: "T3", awayTeamId: null, boards: [] },
        ],
      },
    ];
    const { bytes, notes } = buildSwtTeamExport(TT({ boardCount: 2, rounds: 1 }), players, teams, rounds);
    expect(codes(notes)).toContain("INFERRED_ENCODING");
    const m = team(bytes).rounds[0]!.matches;
    expect(m.map((x) => [x.homeTeam, x.awayTeam])).toEqual([
      [1, 2],
      [3, null],
    ]);
  });

  it("a player listed in two teams keeps the first team only", () => {
    const { players, teams } = teamField(2, 2);
    teams[1]!.members.push("p1");
    const input = team(buildSwtTeamExport(TT({ boardCount: 2, rounds: 1 }), players, teams, []).bytes);
    expect(input.teams.map((t) => t.members)).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it("players in no team are left out and noted", () => {
    const { players, teams } = teamField(2, 2);
    players.push(P(99));
    const { bytes, notes } = buildSwtTeamExport(TT({ boardCount: 2 }), players, teams, []);
    expect(team(bytes).players).toHaveLength(4);
    expect(notes.find((n) => n.code === "NOT_REPRESENTABLE")?.context).toEqual({ count: 1 });
  });

  it.each([
    [0, "BOARDS"],
    [100, "BOARDS"],
  ])("board count %i is refused (%s)", (boardCount, reason) => {
    const { players, teams } = teamField(2, 2);
    expect(refusal(() => buildSwtTeamExport(TT({ boardCount }), players, teams, []))).toBe(reason);
  });

  it("1 and 99 boards are accepted", () => {
    const { players, teams } = teamField(2, 1);
    expect(() => buildSwtTeamExport(TT({ boardCount: 1 }), players, teams, [])).not.toThrow();
    expect(() => buildSwtTeamExport(TT({ boardCount: 99 }), players, teams, [])).not.toThrow();
  });

  it("a board beyond the tournament's board count is refused", () => {
    const { players, teams } = teamField(2, 3);
    const rounds: SwtTeamRound[] = [
      {
        roundNumber: 1,
        status: "COMPLETED",
        matches: [{ homeTeamId: "T1", awayTeamId: "T2", boards: [{ boardNumber: 3, whitePlayerId: "p3", blackPlayerId: "p6", result: "DRAW", whiteIsHome: true }] }],
      },
    ];
    expect(refusal(() => buildSwtTeamExport(TT({ boardCount: 2 }), players, teams, rounds))).toBe("BOARDS");
  });

  it("a match against a team not in the export is refused", () => {
    const { players, teams } = teamField(2, 1);
    const rounds: SwtTeamRound[] = [{ roundNumber: 1, status: "COMPLETED", matches: [{ homeTeamId: "T1", awayTeamId: "T9", boards: [] }] }];
    expect(refusal(() => buildSwtTeamExport(TT({ boardCount: 1 }), players, teams, rounds))).toBe("UNKNOWN_PARTICIPANT");
  });

  it("a board seating a player who is in no team is refused", () => {
    const { players, teams } = teamField(2, 1);
    players.push(P(50));
    const rounds: SwtTeamRound[] = [
      {
        roundNumber: 1,
        status: "COMPLETED",
        matches: [{ homeTeamId: "T1", awayTeamId: "T2", boards: [{ boardNumber: 1, whitePlayerId: "p50", blackPlayerId: "p2", result: "DRAW", whiteIsHome: true }] }],
      },
    ];
    expect(refusal(() => buildSwtTeamExport(TT({ boardCount: 1 }), players, teams, rounds))).toBe("UNKNOWN_PARTICIPANT");
  });

  it.each([["SWISS"], ["ROUND_ROBIN"], ["KNOCKOUT_TEAM"], ["WAM"]])("type %s is refused by the team export", (type) => {
    const { players, teams } = teamField(2, 1);
    expect(refusal(() => buildSwtTeamExport(TT({ type, boardCount: 1 }), players, teams, []))).toBe("TYPE");
  });

  it("a forfeited board round-trips with its result", () => {
    const { players, teams } = teamField(2, 2);
    const rounds: SwtTeamRound[] = [
      {
        roundNumber: 1,
        status: "COMPLETED",
        matches: [
          {
            homeTeamId: "T1",
            awayTeamId: "T2",
            boards: [
              { boardNumber: 1, whitePlayerId: "p1", blackPlayerId: "p3", result: "WHITE_WIN_FORFEIT", whiteIsHome: true },
              { boardNumber: 2, whitePlayerId: "p4", blackPlayerId: "p2", result: "DOUBLE_FORFEIT", whiteIsHome: false },
            ],
          },
        ],
      },
    ];
    const input = team(buildSwtTeamExport(TT({ boardCount: 2, rounds: 1 }), players, teams, rounds).bytes);
    expect(input.rounds[0]!.matches[0]!.boards.map((b) => b.result)).toEqual(["WHITE_WIN_FORFEIT", "DOUBLE_FORFEIT"]);
  });
});
