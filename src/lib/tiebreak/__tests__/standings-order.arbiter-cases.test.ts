import { vi } from "vitest";
import type { PairingsAccordingTo, TiebreakType } from "@/generated/prisma/client";
import { calculateStandings } from "../calculator";
import { db } from "@/lib/db";
import type { PairingData } from "../types";
import { T1_ROUNDS, bye, g, randomRoundRobin } from "./arbiter-tb-helpers";

/**
 * The standings table as the arbiter sees it: score, then the configured
 * tiebreaks in their priority order, shared ranks when everything is equal,
 * the starting rank only as the order inside a shared rank.
 */

vi.mock("@/lib/db", () => ({
  db: {
    tournament: { findUnique: vi.fn() },
    player: { findMany: vi.fn() },
    round: { findMany: vi.fn() },
    tiebreakConfig: { findMany: vi.fn() },
  },
}));

const mockedDb = vi.mocked(db, { partial: true, deep: true });

interface P {
  id: string;
  rating?: number;
  active?: boolean;
  pointsAdd?: number;
  rankCorrection?: number;
}

function setup(opts: {
  players: P[];
  rounds: PairingData[][];
  tiebreaks: TiebreakType[];
  scale?: PairingsAccordingTo;
  unratedHandling?: "ESTIMATE_REQUIRED" | "SORT_TO_END" | "BLANKET_DEFAULT";
  unratedDefaultRating?: number | null;
}) {
  mockedDb.tournament.findUnique.mockResolvedValue({
    type: "SWISS",
    rrMode: null,
    pairingsAccordingTo: opts.scale ?? "GAME_POINTS_1_HALF_0",
    sortingDisplay: "NATIONAL_RATING",
    pointsForBye: 1,
    dateFrom: new Date("2026-01-01"),
    unratedHandling: opts.unratedHandling ?? "ESTIMATE_REQUIRED",
    unratedDefaultRating: opts.unratedDefaultRating ?? null,
  } as never);
  mockedDb.player.findMany.mockResolvedValue(
    opts.players.map((p, i) => ({
      id: p.id,
      name: p.id,
      active: p.active ?? true,
      ratingNational: p.rating ?? 2200 - i * 50,
      ratingInternational: 0,
      ratingNationalAtStart: null,
      ratingInternationalAtStart: null,
      startingRank: i + 1,
      rankCorrection: p.rankCorrection ?? null,
      pointsAdd: p.pointsAdd ?? null,
      dwzIndex: null,
      kFactor: null,
      birthDate: null,
    })) as never,
  );
  mockedDb.round.findMany.mockResolvedValue(
    opts.rounds.map((pairings, i) => ({
      roundNumber: i + 1,
      status: "COMPLETED",
      pairingSystem: null,
      wamPhase: null,
      stage: null,
      pairings,
    })) as never,
  );
  mockedDb.tiebreakConfig.findMany.mockResolvedValue(
    opts.tiebreaks.map((tiebreakType, i) => ({
      id: `tb${i}`,
      tournamentId: "t1",
      tiebreakType,
      priority: i + 1,
      parameters: {},
    })) as never,
  );
}

const ids = (rows: { playerId: string }[]) => rows.map((r) => r.playerId);
const ranks = (rows: { rank: number }[]) => rows.map((r) => r.rank);
const tb = (row: { tiebreaks: { value: number }[] }) => row.tiebreaks.map((t) => t.value);

beforeEach(() => vi.clearAllMocks());

const T1P: P[] = [{ id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }];

describe("T1 — B and C tie on 1.5 points", () => {
  it("no tiebreaks: B and C share rank 2, the next rank is 4", async () => {
    setup({ players: T1P, rounds: T1_ROUNDS, tiebreaks: [] });
    const { rows, tiebreakColumns } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["A", "B", "C", "D"]);
    expect(ranks(rows)).toEqual([1, 2, 2, 4]);
    expect(tiebreakColumns).toEqual([]);
  });

  it("Buchholz alone does not split them (4.5 each)", async () => {
    setup({ players: T1P, rounds: T1_ROUNDS, tiebreaks: ["BUCHHOLZ"] });
    const { rows } = await calculateStandings("t1");
    expect(ranks(rows)).toEqual([1, 2, 2, 4]);
    expect(rows.map(tb)).toEqual([[3.5], [4.5], [4.5], [5.5]]);
  });

  it("Buchholz, then Sonneborn-Berger: C (SB 2.25) goes before B (1.25)", async () => {
    setup({ players: T1P, rounds: T1_ROUNDS, tiebreaks: ["BUCHHOLZ", "SONNEBORN_BERGER"] });
    const { rows, tiebreakColumns } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["A", "C", "B", "D"]);
    expect(ranks(rows)).toEqual([1, 2, 3, 4]);
    expect(tiebreakColumns.map((c) => c.abbreviation)).toEqual(["Buc", "SB"]);
    expect(tb(rows[1])).toEqual([4.5, 2.25]);
  });

  it("direct encounter first: their draw leaves them level, Sonneborn-Berger decides", async () => {
    setup({ players: T1P, rounds: T1_ROUNDS, tiebreaks: ["DIRECT_ENCOUNTER", "SONNEBORN_BERGER"] });
    const { rows } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["A", "C", "B", "D"]);
    // C.07 art. 6.2: B and C drew → ½ : ½, nobody ranked ahead → 0 for both.
    expect(rows.find((r) => r.playerId === "B")!.tiebreaks[0].value).toBe(0);
    expect(rows.find((r) => r.playerId === "C")!.tiebreaks[0].value).toBe(0);
    expect(rows.find((r) => r.playerId === "A")!.tiebreaks[0].value).toBe(0); // alone on 2.5
  });

  it("progressive score: C (3) before B (2.5)", async () => {
    setup({ players: T1P, rounds: T1_ROUNDS, tiebreaks: ["PROGRESSIVE_SCORE"] });
    const { rows } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["A", "C", "B", "D"]);
  });

  it("number of wins: B (1 win) before C (0 wins)", async () => {
    setup({ players: T1P, rounds: T1_ROUNDS, tiebreaks: ["GREATER_NUMBER_OF_VICTORIES"] });
    const { rows } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["A", "B", "C", "D"]);
    expect(ranks(rows)).toEqual([1, 2, 3, 4]);
  });

  it("games with black: C (2) before B (1)", async () => {
    setup({ players: T1P, rounds: T1_ROUNDS, tiebreaks: ["MOST_GAMES_AS_BLACK"] });
    const { rows } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["A", "C", "B", "D"]);
  });

  it("the POINTS column repeats the score and splits nothing", async () => {
    setup({ players: T1P, rounds: T1_ROUNDS, tiebreaks: ["POINTS"] });
    const { rows } = await calculateStandings("t1");
    expect(rows.map(tb)).toEqual([[2.5], [1.5], [1.5], [0.5]]);
    expect(ranks(rows)).toEqual([1, 2, 2, 4]);
  });

  it("a tiebreak type the registry does not know is skipped without a column", async () => {
    setup({ players: T1P, rounds: T1_ROUNDS, tiebreaks: ["FIDE_FINE", "BUCHHOLZ"] });
    const { rows, tiebreakColumns } = await calculateStandings("t1");
    expect(tiebreakColumns.map((c) => c.type)).toEqual(["BUCHHOLZ"]);
    expect(rows[0].tiebreaks).toHaveLength(1);
  });
});

/*
 * S — six players, two rounds:
 *   R1: X-W 1-0, Y-M1 ½, S-M2 1-0     R2: S-X 1-0, M2-Y ½, M1-W ½
 * S 2; X, Y, M1 1; W, M2 0.5.
 * Buchholz X 2.5, Y 1.5, M1 1.5, W 2, M2 3. SB X 0.5, Y 0.75, M1 0.75, W 0.5, M2 0.5.
 */
const S_PLAYERS: P[] = [{ id: "S" }, { id: "X" }, { id: "Y" }, { id: "M1" }, { id: "W" }, { id: "M2" }];
const S_ROUNDS = [
  [g("X", "W", "1-0"), g("Y", "M1", "="), g("S", "M2", "1-0")],
  [g("S", "X", "1-0"), g("M2", "Y", "="), g("M1", "W", "=")],
];

describe("the priority of the tiebreaks decides (S)", () => {
  it("Buchholz first: X (2.5) is 2nd; Y and M1 share 3rd", async () => {
    setup({ players: S_PLAYERS, rounds: S_ROUNDS, tiebreaks: ["BUCHHOLZ", "SONNEBORN_BERGER"] });
    const { rows } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["S", "X", "Y", "M1", "M2", "W"]);
    expect(ranks(rows)).toEqual([1, 2, 3, 3, 5, 6]);
  });

  it("Sonneborn-Berger first: Y and M1 share 2nd, X drops to 4th", async () => {
    setup({ players: S_PLAYERS, rounds: S_ROUNDS, tiebreaks: ["SONNEBORN_BERGER", "BUCHHOLZ"] });
    const { rows } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["S", "Y", "M1", "X", "M2", "W"]);
    expect(ranks(rows)).toEqual([1, 2, 2, 4, 5, 6]);
  });

  it("Buchholz, then direct encounter: the group is only the pair still tied (Y, M1 drew)", async () => {
    setup({ players: S_PLAYERS, rounds: S_ROUNDS, tiebreaks: ["BUCHHOLZ", "DIRECT_ENCOUNTER"] });
    const { rows } = await calculateStandings("t1");
    const de = Object.fromEntries(rows.map((r) => [r.playerId, r.tiebreaks[1].value]));
    // Y and M1 drew (½ : ½): direct encounter ranks neither ahead → 0 each.
    expect(de).toMatchObject({ X: 0, Y: 0, M1: 0, S: 0 });
    expect(ranks(rows)).toEqual([1, 2, 3, 3, 5, 6]);
  });

  it("starting rank orders a shared rank but never splits it", async () => {
    setup({ players: S_PLAYERS, rounds: S_ROUNDS, tiebreaks: ["BUCHHOLZ", "SONNEBORN_BERGER"] });
    const { rows } = await calculateStandings("t1");
    const y = rows.findIndex((r) => r.playerId === "Y");
    const m1 = rows.findIndex((r) => r.playerId === "M1");
    expect(y).toBeLessThan(m1);
    expect(rows[y].rank).toBe(rows[m1].rank);
  });
});

describe("direct encounter against Buchholz (points added by the arbiter)", () => {
  // R1: P-Q 1-0, A-B 1-0; R2: A-P 1-0, Q-B 1-0; B starts with 3 added points.
  // P 1, Q 1 (P beat Q); Buchholz P 3 (Q 1 + A 2), Q 4 (P 1 + B 3).
  const players: P[] = [{ id: "P" }, { id: "Q" }, { id: "A" }, { id: "B", pointsAdd: 3 }];
  const rounds = [
    [g("P", "Q", "1-0"), g("A", "B", "1-0")],
    [g("A", "P", "1-0"), g("Q", "B", "1-0")],
  ];

  it("direct encounter first: P, who beat Q, is ahead", async () => {
    setup({ players, rounds, tiebreaks: ["DIRECT_ENCOUNTER", "BUCHHOLZ"] });
    const { rows } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["B", "A", "P", "Q"]);
    expect(ranks(rows)).toEqual([1, 2, 3, 4]);
  });

  it("Buchholz first: Q is ahead, direct encounter no longer matters", async () => {
    setup({ players, rounds, tiebreaks: ["BUCHHOLZ", "DIRECT_ENCOUNTER"] });
    const { rows } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["B", "A", "Q", "P"]);
    // P and Q are no longer tied when direct encounter is computed → each alone, 0
    expect(rows[2].tiebreaks[1].value).toBe(0);
    expect(rows[3].tiebreaks[1].value).toBe(0);
  });
});

describe("everybody tied", () => {
  const draws = [
    [g("A", "B", "="), g("C", "D", "=")],
    [g("A", "C", "="), g("B", "D", "=")],
    [g("D", "A", "="), g("B", "C", "=")],
  ];

  it.each<[TiebreakType[]]>([
    [[]],
    [["BUCHHOLZ", "SONNEBORN_BERGER"]],
    [["DIRECT_ENCOUNTER", "PROGRESSIVE_SCORE", "KOYA"]],
    [["BUCHHOLZ_CUT1", "GREATER_NUMBER_OF_VICTORIES"]],
  ])("all draws with %j: everybody is 1st, in starting-rank order", async (tiebreaks) => {
    setup({ players: T1P, rounds: draws, tiebreaks });
    const { rows } = await calculateStandings("t1");
    expect(ranks(rows)).toEqual([1, 1, 1, 1]);
    expect(ids(rows)).toEqual(["A", "B", "C", "D"]);
  });

  it("before round 1: everybody 1st on 0", async () => {
    setup({ players: T1P, rounds: [], tiebreaks: ["BUCHHOLZ"] });
    const { rows } = await calculateStandings("t1");
    expect(ranks(rows)).toEqual([1, 1, 1, 1]);
    expect(rows.every((r) => r.score === 0)).toBe(true);
  });

  it("a three-way cycle with direct encounter stays a shared rank", async () => {
    const rounds = [
      [g("A", "B", "1-0"), bye("C")],
      [g("B", "C", "1-0"), bye("A")],
      [g("C", "A", "1-0"), bye("B")],
    ];
    setup({ players: [{ id: "A" }, { id: "B" }, { id: "C" }], rounds, tiebreaks: ["DIRECT_ENCOUNTER", "BUCHHOLZ"] });
    const { rows } = await calculateStandings("t1");
    expect(rows.map((r) => r.score)).toEqual([2, 2, 2]);
    expect(ranks(rows)).toEqual([1, 1, 1]);
  });
});

describe("rating-based tiebreaks with unrated players (FIDE C.07 Art. 10)", () => {
  const players: P[] = [{ id: "A", rating: 2000 }, { id: "B", rating: 1800 }, { id: "U", rating: 0 }];
  const rounds = [[g("A", "B", "1-0"), bye("U")], [g("U", "A", "0-1"), bye("B")]];
  const RATED: TiebreakType[] = ["PERFORMANCE", "RATING_SUM_OPPONENTS", "RATING_AVG_OPPONENTS", "AVG_RECURSIVE_PERFORMANCE"];

  it.each(["ESTIMATE_REQUIRED", "SORT_TO_END"] as const)("%s: every rating-based column is dropped, the others stay", async (unratedHandling) => {
    setup({ players, rounds, tiebreaks: [...RATED, "SONNEBORN_BERGER"], unratedHandling });
    const res = await calculateStandings("t1");
    expect(res.droppedTiebreaks).toEqual(RATED);
    expect(res.tiebreakColumns.map((c) => c.type)).toEqual(["SONNEBORN_BERGER"]);
    expect(res.rows.every((r) => r.tiebreaks.length === 1)).toBe(true);
  });

  it("BLANKET_DEFAULT keeps them and rates U at the default", async () => {
    setup({ players, rounds, tiebreaks: ["RATING_SUM_OPPONENTS"], unratedHandling: "BLANKET_DEFAULT", unratedDefaultRating: 1500 });
    const res = await calculateStandings("t1");
    expect(res.droppedTiebreaks).toBeUndefined();
    expect(res.rows.find((r) => r.playerId === "A")!.tiebreaks[0].value).toBe(3300); // B 1800 + U 1500
  });

  it("a fully rated field drops nothing", async () => {
    setup({ players: [{ id: "A", rating: 2000 }, { id: "B", rating: 1800 }], rounds: [[g("A", "B", "=")]], tiebreaks: ["PERFORMANCE"] });
    const res = await calculateStandings("t1");
    expect(res.droppedTiebreaks).toBeUndefined();
    // both on ½: B (performance 2000 against A) goes before A (1800)
    expect(res.rows.map((r) => [r.playerId, r.tiebreaks[0].value])).toEqual([["B", 2000], ["A", 1800]]);
  });
});

describe("withdrawn players, manual correction, scales", () => {
  it("a withdrawn player stays in the table, flagged, ranked by his points", async () => {
    setup({
      players: [{ id: "A" }, { id: "B" }, { id: "C", active: false }, { id: "D" }],
      rounds: [[g("A", "B", "1-0"), g("C", "D", "1-0")], [g("A", "D", "=")]],
      tiebreaks: ["BUCHHOLZ"],
    });
    const { rows } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["A", "C", "D", "B"]);
    expect(rows[1].withdrawn).toBe(true);
    expect(rows[0].withdrawn).toBeUndefined();
    // B was not paired in R2 → virtual opponent with B's own 0
    expect(rows[3].tiebreaks[0].value).toBe(1.5);
  });

  it("the manual correction column puts the higher value first", async () => {
    setup({
      players: [{ id: "A" }, { id: "B", rankCorrection: 1 }],
      rounds: [[g("A", "B", "=")]],
      tiebreaks: ["MANUALLY_INPUT"],
    });
    const { rows } = await calculateStandings("t1");
    expect(ids(rows)).toEqual(["B", "A"]);
    expect(ranks(rows)).toEqual([1, 2]);
  });

  it("3/1/0: two wins and a loss (6) beat three draws (3) though 1/½/0 would tie them", async () => {
    // A: win, win, loss; C: three draws
    const rounds = [
      [g("A", "B", "1-0"), g("C", "D", "=")],
      [g("A", "D", "1-0"), g("C", "B", "=")],
      [g("E", "A", "1-0"), g("C", "F", "=")],
    ];
    const players: P[] = ["A", "B", "C", "D", "E", "F"].map((id) => ({ id }));
    setup({ players, rounds, tiebreaks: [], scale: "GAME_POINTS_3_1_0" });
    const { rows } = await calculateStandings("t1");
    expect(rows.find((r) => r.playerId === "A")!.score).toBe(6);
    expect(rows.find((r) => r.playerId === "C")!.score).toBe(3);
    expect(rows[0].playerId).toBe("A");
  });

  it("Koya through the table under 2/1/0 uses 50 % of the maximum", async () => {
    // R1: A-B 1-0, C-D 1-0; R2: A-C 1-0, B-D ½ → A 4, B 1, C 2, D 1; 50 % = 2
    setup({
      players: T1P,
      rounds: [
        [g("A", "B", "1-0"), g("C", "D", "1-0")],
        [g("A", "C", "1-0"), g("B", "D", "=")],
      ],
      tiebreaks: ["KOYA"],
      scale: "MATCH_POINTS_2_1_0",
    });
    const { rows } = await calculateStandings("t1");
    const koya = Object.fromEntries(rows.map((r) => [r.playerId, r.tiebreaks[0].value]));
    expect(koya).toEqual({ A: 2, B: 0, C: 0, D: 0 });
  });
});

describe("table invariants over seeded round robins", () => {
  it.each([11, 12, 13, 14, 15, 16])("seed %d: sorted by score then tiebreaks; competition ranks", async (seed) => {
    const { ids: pids, rounds } = randomRoundRobin(8, seed);
    setup({ players: pids.map((id) => ({ id })), rounds, tiebreaks: ["SONNEBORN_BERGER", "GREATER_NUMBER_OF_VICTORIES"] });
    const { rows } = await calculateStandings("t1");
    expect(rows).toHaveLength(8);
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1];
      const b = rows[i];
      const keyA = [a.score, ...tb(a)];
      const keyB = [b.score, ...tb(b)];
      const cmp = keyA.findIndex((v, k) => v !== keyB[k]);
      if (cmp === -1) {
        expect(b.rank).toBe(a.rank);
        expect(a.startingRank).toBeLessThan(b.startingRank);
      } else {
        expect(keyA[cmp]).toBeGreaterThan(keyB[cmp]);
        expect(b.rank).toBe(i + 1);
      }
    }
    expect(rows[0].rank).toBe(1);
  });
});
