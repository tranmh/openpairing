/**
 * Arbiter's view of board order (FIDE/DSB convention, board-order.ts doc):
 * real games before byes; the leading score group on top (highest score of
 * the pair); ties by the better starting rank; stable otherwise. The scores
 * that decide seating are what each player has actually earned so far —
 * every decided result counts, an open game counts nothing, a double forfeit
 * gives nobody a point.
 */
import { describe, it, expect } from "vitest";
import {
  cumulativeDisplayScores,
  cumulativeTeamDisplayScores,
  orderPairingsForDisplay,
  type DisplayScorePairing,
} from "../board-order";

type P = { w: string; b: string | null };

function order(pairs: P[], scores: Record<string, number>, ranks: Record<string, number>) {
  return orderPairingsForDisplay(pairs, {
    idsOf: (p) => (p.b ? [p.w, p.b] : [p.w]),
    scoreOf: (id) => scores[id] ?? 0,
    rankOf: (id) => ranks[id] ?? Number.MAX_SAFE_INTEGER,
    isBye: (p) => p.b === null,
  }).map((p) => `${p.w}-${p.b ?? "bye"}`);
}

const r = (...ids: string[]) => Object.fromEntries(ids.map((id, i) => [id, i + 1]));

describe("orderPairingsForDisplay", () => {
  it("round 1 (all on 0): boards follow the best starting rank of each pair", () => {
    const ranks = r("a", "b", "c", "d", "e", "f", "g", "h");
    const out = order(
      [
        { w: "d", b: "h" },
        { w: "e", b: "a" },
        { w: "c", b: "g" },
        { w: "f", b: "b" },
      ],
      {},
      ranks,
    );
    expect(out).toEqual(["e-a", "f-b", "c-g", "d-h"]);
  });

  it("the leading score group sits on board 1 even with weaker players", () => {
    const out = order(
      [
        { w: "a", b: "b" },
        { w: "g", b: "h" },
      ],
      { a: 1, b: 1, g: 2, h: 2 },
      r("a", "b", "c", "d", "e", "f", "g", "h"),
    );
    expect(out).toEqual(["g-h", "a-b"]);
  });

  it("a floated pair is seated by its higher score (max of the two)", () => {
    const out = order(
      [
        { w: "c", b: "d" }, // 1.5 vs 1.5
        { w: "e", b: "f" }, // 2 vs 1 (float down)
      ],
      { c: 1.5, d: 1.5, e: 2, f: 1 },
      r("c", "d", "e", "f"),
    );
    expect(out).toEqual(["e-f", "c-d"]);
  });

  it("the bye is always last, even for the tournament leader", () => {
    const out = order(
      [
        { w: "leader", b: null },
        { w: "x", b: "y" },
      ],
      { leader: 5, x: 0, y: 0 },
      r("leader", "x", "y"),
    );
    expect(out).toEqual(["x-y", "leader-bye"]);
  });

  it("several bye rows (PAB + requested byes) are ordered among themselves by score then rank", () => {
    const out = order(
      [
        { w: "low", b: null },
        { w: "x", b: "y" },
        { w: "high", b: null },
        { w: "mid", b: null },
      ],
      { low: 0, high: 2, mid: 2 },
      r("mid", "high", "low", "x", "y"),
    );
    expect(out).toEqual(["x-y", "mid-bye", "high-bye", "low-bye"]);
  });

  it("identical score and rank keys keep the engine's order (stable)", () => {
    const out = orderPairingsForDisplay([{ id: 1 }, { id: 2 }, { id: 3 }], {
      idsOf: () => ["same"],
      scoreOf: () => 1,
      rankOf: () => 1,
    });
    expect(out.map((p) => p.id)).toEqual([1, 2, 3]);
  });

  it("never adds, drops or changes a pairing — only re-orders", () => {
    const pairs: P[] = [
      { w: "a", b: "b" },
      { w: "c", b: null },
      { w: "d", b: "e" },
    ];
    const copy = JSON.parse(JSON.stringify(pairs));
    const out = orderPairingsForDisplay(pairs, {
      idsOf: (p) => (p.b ? [p.w, p.b] : [p.w]),
      scoreOf: () => 0,
      rankOf: (id) => id.charCodeAt(0),
      isBye: (p) => p.b === null,
    });
    expect(out).toHaveLength(3);
    expect(new Set(out)).toEqual(new Set(pairs));
    expect(pairs).toEqual(copy); // input not mutated
  });

  it("an empty round orders to an empty list", () => {
    expect(order([], {}, {})).toEqual([]);
  });

  it("without isBye, a bye row is sorted like a game", () => {
    const out = orderPairingsForDisplay(
      [
        { w: "x", b: "y" },
        { w: "z", b: null },
      ] as P[],
      {
        idsOf: (p) => (p.b ? [p.w, p.b] : [p.w]),
        scoreOf: (id) => (id === "z" ? 3 : 0),
        rankOf: () => 1,
      },
    );
    expect(out.map((p) => p.w)).toEqual(["z", "x"]);
  });

  it("a pair with an unknown player rank falls back to the known one", () => {
    const out = order(
      [
        { w: "late", b: "c" },
        { w: "a", b: "b" },
      ],
      {},
      { a: 1, b: 2, c: 3 },
    );
    expect(out).toEqual(["a-b", "late-c"]);
  });
});

describe("cumulativeDisplayScores", () => {
  const round = (...ps: DisplayScorePairing[]) => ({ pairings: ps });
  const g = (w: string | null, b: string | null, result: string | null): DisplayScorePairing => ({
    whitePlayerId: w,
    blackPlayerId: b,
    result,
  });

  it("three rounds add up per player (win, draw, loss)", () => {
    const s = cumulativeDisplayScores([
      round(g("a", "b", "WHITE_WIN"), g("c", "d", "DRAW")),
      round(g("d", "a", "DRAW"), g("b", "c", "BLACK_WIN")),
      round(g("a", "c", "BLACK_WIN"), g("b", "d", "WHITE_WIN")),
    ]);
    expect(Object.fromEntries(s)).toEqual({ a: 1.5, b: 1, c: 2.5, d: 1 });
  });

  it("an entered result counts even while the round is not COMPLETED yet", () => {
    const s = cumulativeDisplayScores([round(g("a", "b", "WHITE_WIN"), g("c", "d", "NOT_PLAYED"))]);
    expect(s.get("a")).toBe(1);
    expect(s.has("c")).toBe(false);
    expect(s.has("d")).toBe(false);
  });

  it("a null or empty result is undecided and credits nobody", () => {
    const s = cumulativeDisplayScores([round(g("a", "b", null), g("c", "d", ""))]);
    expect(s.size).toBe(0);
  });

  it("a full-point bye credits 1, a half-point bye ½, to the player alone", () => {
    const s = cumulativeDisplayScores([round(g("a", null, "BYE")), round(g("a", null, "HALF_POINT_BYE"))]);
    expect(s.get("a")).toBe(1.5);
    expect(s.size).toBe(1);
  });

  it("double forfeit: neither player gains a point, so the next round seats them at their real score", () => {
    const s = cumulativeDisplayScores([
      round(g("a", "b", "DOUBLE_FORFEIT"), g("c", "d", "WHITE_WIN")),
    ]);
    expect(s.get("a")).toBe(0);
    expect(s.get("b")).toBe(0);
    // round 2: b (0) vs d (0) must not be seated above c (1) vs a (0)
    const out = order(
      [
        { w: "b", b: "d" },
        { w: "c", b: "a" },
      ],
      Object.fromEntries(s),
      r("a", "b", "c", "d"),
    );
    expect(out).toEqual(["c-a", "b-d"]);
  });

  it("the total credited never exceeds one point per decided board", () => {
    const results = [
      "WHITE_WIN",
      "BLACK_WIN",
      "DRAW",
      "WHITE_WIN_FORFEIT",
      "BLACK_WIN_FORFEIT",
      "DOUBLE_FORFEIT",
      "DRAW_FORFEIT",
    ];
    for (const res of results) {
      const s = cumulativeDisplayScores([round(g("a", "b", res))]);
      expect((s.get("a") ?? 0) + (s.get("b") ?? 0)).toBeLessThanOrEqual(1);
    }
  });

  it("a game with a missing white id still credits black", () => {
    const s = cumulativeDisplayScores([round(g(null, "b", "BLACK_WIN"))]);
    expect(Object.fromEntries(s)).toEqual({ b: 1 });
  });
});

describe("cumulativeTeamDisplayScores — match points for team board order", () => {
  it("win 1, draw ½, loss 0 for both sides", () => {
    const s = cumulativeTeamDisplayScores(
      [
        {
          teamPairings: [
            { homeTeamId: "A", awayTeamId: "B", homeScore: 3, awayScore: 1 },
            { homeTeamId: "C", awayTeamId: "D", homeScore: 2, awayScore: 2 },
          ],
        },
      ],
      ["A", "B", "C", "D"],
    );
    expect(Object.fromEntries(s)).toEqual({ A: 1, B: 0, C: 0.5, D: 0.5 });
  });

  it("a match without any board point is not decided yet: nobody scores", () => {
    const s = cumulativeTeamDisplayScores(
      [{ teamPairings: [{ homeTeamId: "A", awayTeamId: "B", homeScore: 0, awayScore: 0 }] }],
      ["A", "B"],
    );
    expect(Object.fromEntries(s)).toEqual({ A: 0, B: 0 });
  });

  it("a bye counts 1 whether the team sits on the home or the away side", () => {
    const s = cumulativeTeamDisplayScores(
      [
        { teamPairings: [{ homeTeamId: "A", awayTeamId: null, homeScore: 0, awayScore: 0 }] },
        { teamPairings: [{ homeTeamId: null, awayTeamId: "B", homeScore: 0, awayScore: 0 }] },
      ],
      ["A", "B"],
    );
    expect(Object.fromEntries(s)).toEqual({ A: 1, B: 1 });
  });

  it("every listed team starts at 0, a team not listed is not added", () => {
    const s = cumulativeTeamDisplayScores(
      [{ teamPairings: [{ homeTeamId: "A", awayTeamId: "X", homeScore: 2.5, awayScore: 1.5 }] }],
      ["A", "B"],
    );
    expect(Object.fromEntries(s)).toEqual({ A: 1, B: 0 });
  });

  it("a half-board-point win (e.g. 2½–1½ after a forfeit) is a match win", () => {
    const s = cumulativeTeamDisplayScores(
      [{ teamPairings: [{ homeTeamId: "A", awayTeamId: "B", homeScore: 1.5, awayScore: 2.5 }] }],
      ["A", "B"],
    );
    expect(Object.fromEntries(s)).toEqual({ A: 0, B: 1 });
  });
});
