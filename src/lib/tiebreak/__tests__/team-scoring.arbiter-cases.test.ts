import { describe, it, expect } from "vitest";
import { buildTeamContext } from "../team-context";
import {
  calculateTeamBuchholz,
  calculateTeamDirectEncounter,
  calculateTeamGamePoints,
  calculateTeamMatchPoints,
  calculateTeamSonnebornBerger,
} from "../team-tiebreaks";
import { teamTiebreakRegistry } from "../team-registry";
import { TEAM_TIEBREAK_TYPES } from "../types";
import type { TeamData, TeamRoundData, TeamTournamentSettings } from "../team-types";

/**
 * Team match points, board points and the team tiebreaks, hand-computed for
 * small events under every scoring system (`pairingsAccordingTo`):
 * - MATCH_POINTS_2_1_0: won match 2, drawn 1, lost 0
 * - GAME_POINTS_3_1_0:  won match 3, drawn 1, lost 0
 * - GAME_POINTS_1_HALF_0: a match is worth its board points
 * A bye: `matchPointsForBye` match points and `pointsForBye` × boards board points.
 */

type Scoring = TeamTournamentSettings["pairingsAccordingTo"];

const team = (id: string, startingRank: number): TeamData => ({ id, name: id, shortName: null, startingRank, averageRating: 0 });
const tp = (home: string, away: string | null, homeScore: number, awayScore: number) => ({
  homeTeamId: home,
  awayTeamId: away,
  homeScore,
  awayScore,
  boardPairings: [],
});
const settings = (pairingsAccordingTo: Scoring, extra: Partial<TeamTournamentSettings> = {}): TeamTournamentSettings => ({
  pairingsAccordingTo,
  sortingDisplay: "NATIONAL_RATING",
  pointsForBye: 1,
  matchPointsForBye: 2,
  boardCount: 4,
  ...extra,
});

// ── Event 1: single round robin, 4 teams, 4 boards, no byes ──────────────────
// R1: A-B 3-1,     C-D 2-2
// R2: A-C 2.5-1.5, B-D 0.5-3.5
// R3: A-D 1-3,     B-C 2-2
const RR4_TEAMS = [team("A", 1), team("B", 2), team("C", 3), team("D", 4)];
const RR4: TeamRoundData[] = [
  { roundNumber: 1, teamPairings: [tp("A", "B", 3, 1), tp("C", "D", 2, 2)] },
  { roundNumber: 2, teamPairings: [tp("A", "C", 2.5, 1.5), tp("B", "D", 0.5, 3.5)] },
  { roundNumber: 3, teamPairings: [tp("A", "D", 1, 3), tp("B", "C", 2, 2)] },
];

const EXPECTED_RR4: Record<Scoring, { mp: number[]; bp: number[]; buch: number[]; sb: number[] }> = {
  MATCH_POINTS_2_1_0: { mp: [4, 1, 2, 5], bp: [6.5, 3.5, 5.5, 8.5], buch: [8, 11, 10, 7], sb: [3, 1, 3, 6] },
  GAME_POINTS_3_1_0: { mp: [6, 1, 2, 7], bp: [6.5, 3.5, 5.5, 8.5], buch: [10, 15, 14, 9], sb: [3, 1, 4, 8] },
  GAME_POINTS_1_HALF_0: { mp: [6.5, 3.5, 5.5, 8.5], bp: [6.5, 3.5, 5.5, 8.5], buch: [17.5, 20.5, 18.5, 15.5], sb: [9, 2.75, 6, 12.75] },
};

describe.each(Object.keys(EXPECTED_RR4) as Scoring[])("4-team round robin, 4 boards — %s", (scoring) => {
  const ctx = buildTeamContext(RR4_TEAMS, RR4, settings(scoring));
  const exp = EXPECTED_RR4[scoring];
  const ids = ["A", "B", "C", "D"];

  it("match points", () => {
    expect(ids.map((id) => calculateTeamMatchPoints(ctx, id))).toEqual(exp.mp);
  });
  it("board points (do not depend on the scoring system)", () => {
    expect(ids.map((id) => calculateTeamGamePoints(ctx, id))).toEqual(exp.bp);
  });
  it("team Buchholz (sum of the opponents' match points)", () => {
    expect(ids.map((id) => calculateTeamBuchholz(ctx, id))).toEqual(exp.buch);
  });
  it("team Sonneborn-Berger (opponent's match points × 1 / ½ / 0)", () => {
    expect(ids.map((id) => calculateTeamSonnebornBerger(ctx, id))).toEqual(exp.sb);
  });
  it("complete round robin without byes: Buchholz = total match points − own", () => {
    const total = exp.mp.reduce((s, x) => s + x, 0);
    expect(ids.map((id) => calculateTeamBuchholz(ctx, id))).toEqual(exp.mp.map((x) => total - x));
  });
  it("board points sum to boards × matches (4 × 6 = 24)", () => {
    expect(exp.bp.reduce((s, x) => s + x, 0)).toBe(24);
  });
});

// Team direct encounter (FIDE C.07 art. 13.3 with art. 6): the value is the
// number of tied teams a team is ranked ahead of by the matches between them
// (match points first, board points when match points separate nobody).
describe("4-team round robin — direct encounter between two teams", () => {
  it.each([
    ["MATCH_POINTS_2_1_0", "A", "C", 1, 0], // A won 2.5-1.5
    ["GAME_POINTS_3_1_0", "A", "C", 1, 0],
    ["GAME_POINTS_1_HALF_0", "A", "C", 1, 0],
    ["MATCH_POINTS_2_1_0", "C", "D", 0, 0], // 2-2: equal match and board points
    ["GAME_POINTS_3_1_0", "B", "C", 0, 0],
  ] as [Scoring, string, string, number, number][])("%s: %s vs %s → %s : %s", (scoring, x, y, vx, vy) => {
    const ctx = buildTeamContext(RR4_TEAMS, RR4, settings(scoring));
    expect(calculateTeamDirectEncounter(ctx, x, { groupTeamIds: [x, y] })).toBe(vx);
    expect(calculateTeamDirectEncounter(ctx, y, { groupTeamIds: [x, y] })).toBe(vy);
  });

  it("a 3-team group is ranked too: A (4 MP among them) first, B and C (1 MP, 2-2 boards) stay tied", () => {
    // A-B 3-1, A-C 2.5-1.5, B-C 2-2 → MP A 4, B 1, C 1; B-C again: MP 1 : 1, boards 2 : 2.
    const ctx = buildTeamContext(RR4_TEAMS, RR4, settings("MATCH_POINTS_2_1_0"));
    const de = (id: string) => calculateTeamDirectEncounter(ctx, id, { groupTeamIds: ["A", "B", "C"] });
    expect([de("A"), de("B"), de("C")]).toEqual([2, 0, 0]);
  });

  it("the team itself is not counted as its own opponent when it is in the group", () => {
    const ctx = buildTeamContext(RR4_TEAMS, RR4, settings("MATCH_POINTS_2_1_0"));
    // D vs B: D beat B 3.5-0.5 → D ranked ahead of 1; the group includes D itself.
    expect(calculateTeamDirectEncounter(ctx, "D", { groupTeamIds: ["D", "B"] })).toBe(1);
    expect(calculateTeamDirectEncounter(ctx, "B", { groupTeamIds: ["D", "B"] })).toBe(0);
  });
});

// ── Event 2: three teams, single round robin, 2 boards: one bye per round ────
// R1: A-B 1.5-0.5, C bye
// R2: C-A 1-1,     B bye
// R3: B-C 2-0,     A bye
const RR3_TEAMS = [team("A", 1), team("B", 2), team("C", 3)];
const RR3: TeamRoundData[] = [
  { roundNumber: 1, teamPairings: [tp("A", "B", 1.5, 0.5), tp("C", null, 0, 0)] },
  { roundNumber: 2, teamPairings: [tp("C", "A", 1, 1), tp("B", null, 0, 0)] },
  { roundNumber: 3, teamPairings: [tp("B", "C", 2, 0), tp("A", null, 0, 0)] },
];

describe("3-team round robin with a bye every round — bye settings", () => {
  it.each([
    // [scoring, matchPointsForBye, pointsForBye, MP A/B/C, BP A/B/C]
    ["MATCH_POINTS_2_1_0", 2, 1, [5, 4, 3], [4.5, 4.5, 3]],
    ["MATCH_POINTS_2_1_0", 1, 0.5, [4, 3, 2], [3.5, 3.5, 2]],
    ["MATCH_POINTS_2_1_0", 0, 0, [3, 2, 1], [2.5, 2.5, 1]],
    ["GAME_POINTS_3_1_0", 3, 1, [7, 6, 4], [4.5, 4.5, 3]],
    ["GAME_POINTS_3_1_0", 1, 0.5, [5, 4, 2], [3.5, 3.5, 2]],
    // 1-½-0: the bye is worth `matchPointsForBye` board points of the match (0..boards)
    ["GAME_POINTS_1_HALF_0", 2, 1, [4.5, 4.5, 3], [4.5, 4.5, 3]],
    ["GAME_POINTS_1_HALF_0", 1, 0.5, [3.5, 3.5, 2], [3.5, 3.5, 2]],
    // board points of a bye follow pointsForBye even when match points of a bye are 0
    ["GAME_POINTS_1_HALF_0", 0, 1, [2.5, 2.5, 1], [4.5, 4.5, 3]],
  ] as [Scoring, number, number, number[], number[]][])(
    "%s, bye = %s MP / %s per board",
    (scoring, matchPointsForBye, pointsForBye, mp, bp) => {
      const ctx = buildTeamContext(RR3_TEAMS, RR3, settings(scoring, { matchPointsForBye, pointsForBye, boardCount: 2 }));
      expect(["A", "B", "C"].map((t) => ctx.teamMatchPoints.get(t))).toEqual(mp);
      expect(["A", "B", "C"].map((t) => ctx.teamGamePoints.get(t))).toEqual(bp);
    },
  );

  it("the stored score of a bye row is ignored: the tournament's bye settings decide", () => {
    const rounds: TeamRoundData[] = [{ roundNumber: 1, teamPairings: [tp("A", null, 99, 7)] }];
    const ctx = buildTeamContext([team("A", 1)], rounds, settings("MATCH_POINTS_2_1_0", { boardCount: 6, pointsForBye: 0.5, matchPointsForBye: 1 }));
    expect(ctx.teamMatchPoints.get("A")).toBe(1);
    expect(ctx.teamGamePoints.get("A")).toBe(3);
  });

  // A round of a schedule (team round robin): pre-determined pairings, the
  // bye of the odd field adds nothing to either tiebreak (C.07 art. 15.2).
  const RR3_SCHEDULED = RR3.map((r) => ({ ...r, scheduled: true }));

  it("round robin (scheduled): Buchholz skips the bye (A: B 4 + C 3 = 7; B: 5 + 3 = 8; C: 5 + 4 = 9)", () => {
    const ctx = buildTeamContext(RR3_TEAMS, RR3_SCHEDULED, settings("MATCH_POINTS_2_1_0", { boardCount: 2 }));
    expect(["A", "B", "C"].map((t) => calculateTeamBuchholz(ctx, t))).toEqual([7, 8, 9]);
  });

  it("round robin (scheduled): Sonneborn-Berger skips the bye too (A 4 + 1.5, B 0 + 3, C 2.5 + 0)", () => {
    const ctx = buildTeamContext(RR3_TEAMS, RR3_SCHEDULED, settings("MATCH_POINTS_2_1_0", { boardCount: 2 }));
    expect(["A", "B", "C"].map((t) => calculateTeamSonnebornBerger(ctx, t))).toEqual([5.5, 3, 2.5]);
  });

  // The same rounds paired one at a time (Swiss): a full-point bye (2 MP) is
  // a match against a dummy with the team's own MP, at most draw (1 MP) × 3
  // rounds = 3 (art. 16.4.2), won (16.3.1) — the same in both tiebreaks (RISK-003).
  it("Swiss rounds: Buchholz counts the bye as a dummy min(own, 3) (A 4 + 3 + 3, B 5 + 3 + 3, C 5 + 4 + 3)", () => {
    const ctx = buildTeamContext(RR3_TEAMS, RR3, settings("MATCH_POINTS_2_1_0", { boardCount: 2 }));
    expect(["A", "B", "C"].map((t) => calculateTeamBuchholz(ctx, t))).toEqual([10, 11, 12]);
  });

  it("Swiss rounds: Sonneborn-Berger counts the bye as a won match against the dummy (A 4 + 1.5 + 3, B 0 + 3 + 3, C 2.5 + 0 + 3)", () => {
    const ctx = buildTeamContext(RR3_TEAMS, RR3, settings("MATCH_POINTS_2_1_0", { boardCount: 2 }));
    expect(["A", "B", "C"].map((t) => calculateTeamSonnebornBerger(ctx, t))).toEqual([8.5, 6, 5.5]);
  });

  it("the bye leaves no opponent record (Buchholz / direct encounter see only real matches)", () => {
    const ctx = buildTeamContext(RR3_TEAMS, RR3, settings("MATCH_POINTS_2_1_0", { boardCount: 2 }));
    expect(ctx.teamOpponents.get("A")?.map((o) => [o.opponentId, o.roundNumber])).toEqual([
      ["B", 1],
      ["C", 2],
    ]);
  });
});

// ── Event 3: everything drawn ────────────────────────────────────────────────
describe("every match drawn", () => {
  const teams = [team("A", 1), team("B", 2), team("C", 3), team("D", 4)];
  const rounds: TeamRoundData[] = [
    { roundNumber: 1, teamPairings: [tp("A", "B", 2, 2), tp("C", "D", 2, 2)] },
    { roundNumber: 2, teamPairings: [tp("A", "C", 2, 2), tp("B", "D", 2, 2)] },
    { roundNumber: 3, teamPairings: [tp("A", "D", 2, 2), tp("B", "C", 2, 2)] },
  ];

  it.each([
    ["MATCH_POINTS_2_1_0", 3, 9, 4.5],
    ["GAME_POINTS_3_1_0", 3, 9, 4.5],
    ["GAME_POINTS_1_HALF_0", 6, 18, 9],
  ] as [Scoring, number, number, number][])("%s: MP %s, Buchholz %s, SB %s for every team", (scoring, mp, buch, sb) => {
    const ctx = buildTeamContext(teams, rounds, settings(scoring));
    for (const id of ["A", "B", "C", "D"]) {
      expect(ctx.teamMatchPoints.get(id)).toBe(mp);
      expect(ctx.teamGamePoints.get(id)).toBe(6);
      expect(calculateTeamBuchholz(ctx, id)).toBe(buch);
      expect(calculateTeamSonnebornBerger(ctx, id)).toBe(sb);
    }
  });

  it("direct encounter of any two: 1 : 1 MP and 2 : 2 boards under 2-1-0 — the tie stands (0 : 0)", () => {
    const ctx = buildTeamContext(teams, rounds, settings("MATCH_POINTS_2_1_0"));
    expect(calculateTeamDirectEncounter(ctx, "A", { groupTeamIds: ["A", "D"] })).toBe(0);
    expect(calculateTeamDirectEncounter(ctx, "D", { groupTeamIds: ["A", "D"] })).toBe(0);
  });
});

// ── Short teams, odd boards, fractional scores ───────────────────────────────
describe("short teams and odd board counts", () => {
  it("a short team losing two boards by forfeit still wins the match 3-2 on 5 boards (3-1-0 → 3)", () => {
    const ctx = buildTeamContext([team("A", 1), team("B", 2)], [{ roundNumber: 1, teamPairings: [tp("A", "B", 3, 2)] }], settings("GAME_POINTS_3_1_0", { boardCount: 5 }));
    expect(ctx.teamMatchPoints.get("A")).toBe(3);
    expect(ctx.teamMatchPoints.get("B")).toBe(0);
  });

  it("a match decided by half a point (2.5-1.5) is a win, not a draw", () => {
    const ctx = buildTeamContext([team("A", 1), team("B", 2)], [{ roundNumber: 1, teamPairings: [tp("A", "B", 1.5, 2.5)] }], settings("MATCH_POINTS_2_1_0"));
    expect([ctx.teamMatchPoints.get("A"), ctx.teamMatchPoints.get("B")]).toEqual([0, 2]);
  });

  it("6 boards, 3-3: a draw in every scoring system", () => {
    for (const [scoring, draw] of [["MATCH_POINTS_2_1_0", 1], ["GAME_POINTS_3_1_0", 1], ["GAME_POINTS_1_HALF_0", 3]] as [Scoring, number][]) {
      const ctx = buildTeamContext([team("A", 1), team("B", 2)], [{ roundNumber: 1, teamPairings: [tp("A", "B", 3, 3)] }], settings(scoring, { boardCount: 6 }));
      expect(ctx.teamMatchPoints.get("A")).toBe(draw);
      expect(ctx.teamMatchPoints.get("B")).toBe(draw);
    }
  });

  it("a 1-board team event (boardCount 1): match points follow the single game", () => {
    const ctx = buildTeamContext(
      [team("A", 1), team("B", 2)],
      [
        { roundNumber: 1, teamPairings: [tp("A", "B", 1, 0)] },
        { roundNumber: 2, teamPairings: [tp("B", "A", 0.5, 0.5)] },
      ],
      settings("MATCH_POINTS_2_1_0", { boardCount: 1 }),
    );
    expect([ctx.teamMatchPoints.get("A"), ctx.teamMatchPoints.get("B")]).toEqual([3, 1]);
    expect([ctx.teamGamePoints.get("A"), ctx.teamGamePoints.get("B")]).toEqual([1.5, 0.5]);
  });

  it("a match with no board point for anyone (0-0, every board a double forfeit) is lost by both teams under 2-1-0", () => {
    const ctx = buildTeamContext([team("A", 1), team("B", 2)], [{ roundNumber: 1, teamPairings: [tp("A", "B", 0, 0)] }], settings("MATCH_POINTS_2_1_0"));
    expect(ctx.teamMatchPoints.get("A")).toBe(0);
    expect(ctx.teamMatchPoints.get("B")).toBe(0);
  });
});

describe("double round robin (home and away)", () => {
  // A-B 3-1, B-A 2.5-1.5 → each won one. Art. 6.1.2: a pair that met twice adds
  // the average: MP 1 : 1, so board points decide (13.3.1): 2.25 : 1.75 → A ahead.
  const ctx = (s: Scoring) =>
    buildTeamContext(
      [team("A", 1), team("B", 2)],
      [
        { roundNumber: 1, teamPairings: [tp("A", "B", 3, 1)] },
        { roundNumber: 2, teamPairings: [tp("B", "A", 2.5, 1.5)] },
      ],
      settings(s),
    );

  it("2-1-0: both 2 MP, Buchholz 4 each; direct encounter: MP level, board points put A ahead", () => {
    const c = ctx("MATCH_POINTS_2_1_0");
    expect([c.teamMatchPoints.get("A"), c.teamMatchPoints.get("B")]).toEqual([2, 2]);
    expect([calculateTeamBuchholz(c, "A"), calculateTeamBuchholz(c, "B")]).toEqual([4, 4]);
    expect(calculateTeamDirectEncounter(c, "A", { groupTeamIds: ["A", "B"] })).toBe(1);
    expect(calculateTeamDirectEncounter(c, "B", { groupTeamIds: ["A", "B"] })).toBe(0);
  });

  it("1-½-0: the board points (average 2.25 : 1.75) put A ahead", () => {
    const c = ctx("GAME_POINTS_1_HALF_0");
    expect(calculateTeamDirectEncounter(c, "A", { groupTeamIds: ["A", "B"] })).toBe(1);
    expect(calculateTeamDirectEncounter(c, "B", { groupTeamIds: ["A", "B"] })).toBe(0);
  });

  it("Sonneborn-Berger counts each meeting: A = 2 (beat B with 2 MP) + 0", () => {
    const c = ctx("MATCH_POINTS_2_1_0");
    expect(calculateTeamSonnebornBerger(c, "A")).toBe(2);
    expect(calculateTeamSonnebornBerger(c, "B")).toBe(2);
  });
});

describe("degenerate fields", () => {
  it("one team, zero rounds: everything 0", () => {
    const ctx = buildTeamContext([team("A", 1)], [], settings("MATCH_POINTS_2_1_0"));
    for (const fn of [calculateTeamMatchPoints, calculateTeamGamePoints, calculateTeamBuchholz, calculateTeamSonnebornBerger]) {
      expect(fn(ctx, "A")).toBe(0);
    }
  });

  it("one team, only byes (Swiss rounds): each bye a won match vs a dummy min(own 6, 1 × 3 rounds) = 3", () => {
    const rounds: TeamRoundData[] = [1, 2, 3].map((n) => ({ roundNumber: n, teamPairings: [tp("A", null, 0, 0)] }));
    const ctx = buildTeamContext([team("A", 1)], rounds, settings("MATCH_POINTS_2_1_0", { boardCount: 3 }));
    expect(ctx.teamMatchPoints.get("A")).toBe(6);
    expect(ctx.teamGamePoints.get("A")).toBe(9);
    expect(calculateTeamBuchholz(ctx, "A")).toBe(9);
    expect(calculateTeamSonnebornBerger(ctx, "A")).toBe(9);
  });

  it("a team not paired in a round (late entry): a zero-point bye — a lost match vs the dummy, no match points", () => {
    const rounds: TeamRoundData[] = [
      { roundNumber: 1, teamPairings: [tp("A", "B", 3, 1)] },
      { roundNumber: 2, teamPairings: [tp("A", "C", 2, 2), tp("B", null, 0, 0)] },
    ];
    const ctx = buildTeamContext([team("A", 1), team("B", 2), team("C", 3)], rounds, settings("MATCH_POINTS_2_1_0"));
    expect(ctx.teamMatchPoints.get("C")).toBe(1);
    // C: R1 not paired → zero-point bye (C.07 16.1.1), lost: dummy × 0; R2 draw with A (3 MP) → 1.5.
    expect(calculateTeamSonnebornBerger(ctx, "C")).toBe(1.5);
    // Buchholz: R1 dummy min(own 1, 1 × 2 rounds) = 1 + A's 3.
    expect(calculateTeamBuchholz(ctx, "C")).toBe(4);
  });

  it("direct encounter without params, or with an empty group → 0", () => {
    const ctx = buildTeamContext(RR4_TEAMS, RR4, settings("MATCH_POINTS_2_1_0"));
    expect(calculateTeamDirectEncounter(ctx, "A")).toBe(0);
    expect(calculateTeamDirectEncounter(ctx, "A", { groupTeamIds: [] })).toBe(0);
  });
});

describe("the team registry", () => {
  it("registers exactly the team tiebreak types the settings offer", () => {
    expect(Object.keys(teamTiebreakRegistry).sort()).toEqual([...TEAM_TIEBREAK_TYPES].sort());
  });
});

// ── Seeded invariants over random team round robins ──────────────────────────
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Berger-ish single round robin of n teams (n even, with a dummy when odd), `boards` boards, random half-point results. */
function randomRR(n: number, boards: number, seed: number) {
  const rnd = mulberry32(seed);
  const ids = Array.from({ length: n }, (_, i) => `T${i + 1}`);
  const ring: (string | null)[] = n % 2 === 0 ? [...ids] : [...ids, null];
  const m = ring.length;
  const rounds: TeamRoundData[] = [];
  for (let r = 0; r < m - 1; r++) {
    const pairs: TeamRoundData["teamPairings"] = [];
    for (let i = 0; i < m / 2; i++) {
      const x = ring[i];
      const y = ring[m - 1 - i];
      if (x === null && y === null) continue;
      if (x === null || y === null) {
        pairs.push(tp((x ?? y) as string, null, 0, 0));
        continue;
      }
      let hs = 0;
      for (let bd = 0; bd < boards; bd++) hs += [0, 0.5, 1][Math.floor(rnd() * 3)];
      pairs.push(tp(x, y, hs, boards - hs));
    }
    rounds.push({ roundNumber: r + 1, teamPairings: pairs });
    ring.splice(1, 0, ring.pop() as string | null);
  }
  return { teams: ids.map((id, i) => team(id, i + 1)), rounds };
}

describe.each([
  [4, 4, 11],
  [5, 2, 12],
  [6, 6, 13],
  [7, 3, 14],
  [8, 4, 15],
])("seeded random round robin: %s teams, %s boards (seed %s)", (n, boards, seed) => {
  const { teams, rounds } = randomRR(n, boards, seed);
  const s = settings("MATCH_POINTS_2_1_0", { boardCount: boards, matchPointsForBye: 2, pointsForBye: 1 });
  const ctx = buildTeamContext(teams, rounds, s);
  const matches = rounds.flatMap((r) => r.teamPairings.filter((p) => p.awayTeamId !== null));
  const byes = rounds.flatMap((r) => r.teamPairings.filter((p) => p.awayTeamId === null));

  it("every team meets every other team exactly once", () => {
    for (const t of teams) {
      const opps = (ctx.teamOpponents.get(t.id) ?? []).map((o) => o.opponentId);
      expect(new Set(opps).size).toBe(opps.length);
      expect(opps.length).toBe(n - 1);
    }
  });

  it("match points sum to 2 per match + the byes' match points", () => {
    const total = [...ctx.teamMatchPoints.values()].reduce((a, x) => a + x, 0);
    expect(total).toBe(2 * matches.length + 2 * byes.length);
  });

  it("board points sum to boards × (matches + byes)", () => {
    const total = [...ctx.teamGamePoints.values()].reduce((a, x) => a + x, 0);
    expect(total).toBeCloseTo(boards * (matches.length + byes.length), 9);
  });

  it("Sonneborn-Berger never exceeds Buchholz + the byes' virtual draws", () => {
    for (const t of teams) {
      const own = ctx.teamMatchPoints.get(t.id) ?? 0;
      const byeCount = byes.filter((p) => p.homeTeamId === t.id).length;
      expect(calculateTeamSonnebornBerger(ctx, t.id)).toBeLessThanOrEqual(calculateTeamBuchholz(ctx, t.id) + 0.5 * own * byeCount + 1e-9);
    }
  });

  it("each team's direct encounter with each other team: the match winner 1, the loser 0, a drawn match 0 : 0", () => {
    for (let i = 0; i < teams.length; i++) {
      for (let j = i + 1; j < teams.length; j++) {
        const g = [teams[i].id, teams[j].id];
        const match = matches.find(
          (p) => (p.homeTeamId === g[0] && p.awayTeamId === g[1]) || (p.homeTeamId === g[1] && p.awayTeamId === g[0]),
        )!;
        const own = (id: string) => (match.homeTeamId === id ? match.homeScore : match.awayScore);
        const expected = (id: string, other: string) => (own(id) > own(other) ? 1 : 0);
        expect(calculateTeamDirectEncounter(ctx, g[0], { groupTeamIds: g })).toBe(expected(g[0], g[1]));
        expect(calculateTeamDirectEncounter(ctx, g[1], { groupTeamIds: g })).toBe(expected(g[1], g[0]));
      }
    }
  });
});

// ── A16: a team match one team did not come to (FIDE C.07 art. 15 / 16) ──────
describe("a team match not come to (A16)", () => {
  // 2 boards, 2-1-0. R1: A-B 1.5-0.5 (played); C-D 2-0, D did not come (both
  // boards won by forfeit by C's seated players). R2: A-C 1-1, B-D 2-0 (played).
  // MP: A 3, B 2, C 3, D 0.
  const forfeitWin = (board: number, white: string, black: string, whiteIsHome: boolean) => ({
    boardNumber: board,
    whitePlayerId: white,
    blackPlayerId: black,
    result: "WHITE_WIN_FORFEIT" as const,
    whiteIsHome,
  });
  const playedBoard = (board: number, white: string, black: string) => ({
    boardNumber: board,
    whitePlayerId: white,
    blackPlayerId: black,
    result: "DRAW" as const,
    whiteIsHome: true,
  });
  const rounds = (scheduled: boolean): TeamRoundData[] => [
    {
      roundNumber: 1,
      scheduled,
      teamPairings: [
        { ...tp("A", "B", 1.5, 0.5), boardPairings: [playedBoard(1, "a1", "b1")] },
        { ...tp("C", "D", 2, 0), boardPairings: [forfeitWin(1, "c1", "d1", true), forfeitWin(2, "c2", "d2", true)] },
      ],
    },
    {
      roundNumber: 2,
      scheduled,
      teamPairings: [
        { ...tp("A", "C", 1, 1), boardPairings: [playedBoard(1, "a1", "c1")] },
        { ...tp("B", "D", 2, 0), boardPairings: [playedBoard(1, "b1", "d1")] },
      ],
    },
  ];
  const teams = [team("A", 1), team("B", 2), team("C", 3), team("D", 4)];
  const s = settings("MATCH_POINTS_2_1_0", { boardCount: 2 });

  it("match points: the forfeit counts in the score", () => {
    const ctx = buildTeamContext(teams, rounds(false), s);
    expect(["A", "B", "C", "D"].map((t) => ctx.teamMatchPoints.get(t))).toEqual([3, 2, 3, 0]);
  });

  it("Swiss: D's forfeit loss is a dummy with D's own MP, capped by C's (16.4.1): min(0, 3) + B 2 = 2, not C 3 + B 2", () => {
    const ctx = buildTeamContext(teams, rounds(false), s);
    expect(calculateTeamBuchholz(ctx, "D")).toBe(2);
    // C's forfeit win: dummy min(own 3, D's 0) = 0 + A 3.
    expect(calculateTeamBuchholz(ctx, "C")).toBe(3);
    // Sonneborn-Berger the same way: C won vs the dummy (0 × 1) + drew A (3 × ½).
    expect(calculateTeamSonnebornBerger(ctx, "C")).toBe(1.5);
  });

  it("round robin (scheduled, 15.2): the forfeited match counts as a match — D: C 3 + B 2", () => {
    const ctx = buildTeamContext(teams, rounds(true), s);
    expect(calculateTeamBuchholz(ctx, "D")).toBe(5);
    expect(calculateTeamBuchholz(ctx, "C")).toBe(0 + 3);
  });

  it("direct encounter (Swiss): the forfeited match is no encounter (6.1.1) — C and D not separated", () => {
    const ctx = buildTeamContext(teams, rounds(false), s);
    expect(calculateTeamDirectEncounter(ctx, "C", { groupTeamIds: ["C", "D"] })).toBe(0);
    // In a round robin it is (15.2): C ranked ahead.
    const rr = buildTeamContext(teams, rounds(true), s);
    expect(calculateTeamDirectEncounter(rr, "C", { groupTeamIds: ["C", "D"] })).toBe(1);
  });
});
