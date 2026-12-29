import { describe, test, expect, vi } from "vitest";

/**
 * The Endstand of a multi-stage tournament (docs/plans/multi-stage-pipeline.md
 * §Final combined ranking), checked against hand-built pipelines:
 *
 *  - how far an entrant got decides first: everybody who reached stage n+1 is
 *    placed above everybody eliminated at stage n, whatever the scores;
 *  - inside one exit stage: exit rank, then the Stichkampf place, then score,
 *    then the tiebreak chain — group thirds compete with group thirds;
 *  - two entrants share a place iff nothing in the tournament separated them,
 *    and the next place skips (1, 2, 2, 4);
 *  - a playoff's losers fold back into its parent stage right below the cut.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import { computeFinalRanking, type FinalRankingStage, type FinalRanking } from "../final-ranking";
import { StageError, type StageRanking, type StageRankingEntry } from "../types";

function row(id: string, rank: number, score: number, bh?: number, extra: Partial<StageRankingEntry> = {}): StageRankingEntry {
  return {
    playerId: id,
    rank,
    score,
    tiebreaks: bh === undefined ? [] : [{ type: "BUCHHOLZ", value: bh }],
    ...extra,
  };
}

function ko(order: Array<[string, number]>): StageRanking {
  return order.map(([id, rank]) => ({ playerId: id, rank, score: 0, tiebreaks: [] }));
}

function stage(over: Partial<FinalRankingStage> & Pick<FinalRankingStage, "id" | "index">): FinalRankingStage {
  return {
    name: over.id,
    pairingSystem: "SWISS",
    status: "COMPLETED",
    isPlayoff: false,
    parentStageId: null,
    ranking: [],
    ...over,
  };
}

const places = (fr: FinalRanking) => fr.entries.map((e) => [e.entrantId, e.rank] as const);

/** Swiss of 8 (p1..p8 by rank), the top 4 into a knockout. */
function swissOf8(): StageRanking {
  return Array.from({ length: 8 }, (_, i) => row(`p${i + 1}`, i + 1, 7 - i * 0.5, 30 - i));
}

// ─── Swiss → knockout ─────────────────────────────────────────────────────

describe("Swiss → knockout", () => {
  const koDone = ko([["p3", 1], ["p1", 2], ["p2", 3], ["p4", 3]]);

  test("a finished bracket takes places 1..4, the two semi-final losers share 3rd, the Swiss exits follow 5..8", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [
        stage({ id: "swiss", index: 0, ranking: swissOf8() }),
        stage({ id: "ko", index: 1, pairingSystem: "KNOCKOUT", ranking: koDone, roster: ["p1", "p2", "p3", "p4"] }),
      ],
    });
    expect(fr.status).toBe("FINAL");
    expect(fr.multiStage).toBe(true);
    expect(places(fr)).toEqual([
      ["p3", 1],
      ["p1", 2],
      ["p2", 3],
      ["p4", 3],
      ["p5", 5],
      ["p6", 6],
      ["p7", 7],
      ["p8", 8],
    ]);
  });

  test("the bracket winner from Swiss rank 3 is placed above the Swiss leader", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "swiss", index: 0, ranking: swissOf8() }), stage({ id: "ko", index: 1, ranking: koDone })],
    });
    const p1 = fr.entries.find((e) => e.entrantId === "p1")!;
    const p3 = fr.entries.find((e) => e.entrantId === "p3")!;
    expect(p3.rank).toBeLessThan(p1.rank);
    expect(p3.exitStageId).toBe("ko");
  });

  test("bracket in progress: the two finalists still playing lead and share 1st, the semi-final losers are 3rd", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [
        stage({ id: "swiss", index: 0, ranking: swissOf8() }),
        stage({
          id: "ko",
          index: 1,
          status: "ACTIVE",
          ranking: ko([["p2", 3], ["p4", 3]]),
          roster: ["p1", "p2", "p3", "p4"],
        }),
      ],
    });
    expect(fr.status).toBe("PARTIAL");
    expect(places(fr).slice(0, 4)).toEqual([
      ["p1", 1],
      ["p3", 1],
      ["p2", 3],
      ["p4", 3],
    ]);
    const p1 = fr.entries[0];
    expect(p1.stillCompeting).toBe(true);
    expect(p1.exitRank).toBeNull();
  });

  test("bracket seeded, not started: the four qualifiers share 1st in seed order, the Swiss exits 5..8", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [
        stage({ id: "swiss", index: 0, ranking: swissOf8() }),
        stage({ id: "ko", index: 1, status: "PENDING", roster: ["p4", "p1", "p3", "p2"] }),
      ],
    });
    expect(places(fr)).toEqual([
      ["p4", 1],
      ["p1", 1],
      ["p3", 1],
      ["p2", 1],
      ["p5", 5],
      ["p6", 6],
      ["p7", 7],
      ["p8", 8],
    ]);
  });

  test("Swiss not closed yet (empty bracket roster): the Swiss table alone, 1..8, PARTIAL", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [
        stage({ id: "swiss", index: 0, status: "ACTIVE", ranking: swissOf8() }),
        stage({ id: "ko", index: 1, status: "PENDING", roster: [] }),
      ],
    });
    expect(fr.status).toBe("PARTIAL");
    expect(fr.entries.map((e) => e.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(fr.entries.every((e) => e.exitStageId === "swiss")).toBe(true);
  });

  test("Swiss exits sharing rank 6 on equal score and Buchholz share 6th; the next is 8th", () => {
    const swiss = swissOf8();
    swiss[6] = { ...swiss[6], rank: 6, score: swiss[5].score, tiebreaks: swiss[5].tiebreaks };
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "swiss", index: 0, ranking: swiss }), stage({ id: "ko", index: 1, ranking: koDone })],
    });
    expect(places(fr).slice(4)).toEqual([
      ["p5", 5],
      ["p6", 6],
      ["p7", 6],
      ["p8", 8],
    ]);
  });

  test("a withdrawn Swiss player keeps the place the Swiss table gave him, flagged", () => {
    const swiss = swissOf8();
    swiss[5] = { ...swiss[5], withdrawn: true };
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "swiss", index: 0, ranking: swiss }), stage({ id: "ko", index: 1, ranking: koDone })],
    });
    const p6 = fr.entries.find((e) => e.entrantId === "p6")!;
    expect(p6.rank).toBe(6);
    expect(p6.withdrawn).toBe(true);
  });

  test("a withdrawn leader skipped by the cut ranks below every qualifier (5th), not 1st", () => {
    const swiss = swissOf8();
    swiss[0] = { ...swiss[0], withdrawn: true };
    const bracket = ko([["p2", 1], ["p3", 2], ["p4", 3], ["p5", 3]]);
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "swiss", index: 0, ranking: swiss }), stage({ id: "ko", index: 1, ranking: bracket })],
    });
    expect(fr.entries.find((e) => e.entrantId === "p1")?.rank).toBe(5);
  });

  test("the Endstand is FINAL only when the terminal stage is COMPLETED", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [
        stage({ id: "swiss", index: 0, status: "COMPLETED", ranking: swissOf8() }),
        stage({ id: "ko", index: 1, status: "ACTIVE", ranking: koDone }),
      ],
    });
    expect(fr.status).toBe("PARTIAL");
    expect(fr.terminalStageComplete).toBe(false);
    expect(fr.terminalStageId).toBe("ko");
  });

  test("stages handed over in any order are walked by index", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "ko", index: 1, ranking: koDone }), stage({ id: "swiss", index: 0, ranking: swissOf8() })],
    });
    expect(fr.stages.map((s) => s.id)).toEqual(["swiss", "ko"]);
    expect(fr.entries[0].entrantId).toBe("p3");
  });

  test("invariant: ranks are competition ranks (each is its position or its predecessor's)", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "swiss", index: 0, ranking: swissOf8() }), stage({ id: "ko", index: 1, ranking: koDone })],
    });
    fr.entries.forEach((entry, i) => {
      expect(entry.rank === i + 1 || entry.rank === fr.entries[i - 1]?.rank).toBe(true);
    });
    expect(new Set(fr.entries.map((e) => e.entrantId)).size).toBe(8);
  });
});

// ─── Group stage → knockout ───────────────────────────────────────────────

function grp(label: string, index: number, rows: Array<[string, number, number, number?]>): StageRanking {
  return rows.map(([id, rank, score, bh]) => row(id, rank, score, bh, { group: `g${label}`, groupIndex: index, groupLabel: label }));
}

describe("group stage → final", () => {
  test("group seconds are placed by score with each other, then the thirds share a place when nothing separates them", () => {
    const groups = [
      ...grp("A", 0, [["a1", 1, 2], ["a2", 2, 1.5, 4], ["a3", 3, 0.5, 2]]),
      ...grp("B", 1, [["b1", 1, 2], ["b2", 2, 2, 4], ["b3", 3, 0.5, 2]]),
    ];
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [
        stage({ id: "rr", index: 0, pairingSystem: "ROUND_ROBIN", ranking: groups }),
        stage({ id: "final", index: 1, pairingSystem: "KNOCKOUT", ranking: ko([["b1", 1], ["a1", 2]]) }),
      ],
    });
    expect(places(fr)).toEqual([
      ["b1", 1],
      ["a1", 2],
      ["b2", 3],
      ["a2", 4],
      ["a3", 5],
      ["b3", 5],
    ]);
  });

  test("equal score between group seconds: the higher Buchholz is placed first", () => {
    const groups = [
      ...grp("A", 0, [["a1", 1, 2], ["a2", 2, 1, 3]]),
      ...grp("B", 1, [["b1", 1, 2], ["b2", 2, 1, 5]]),
    ];
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "rr", index: 0, ranking: groups }), stage({ id: "f", index: 1, ranking: ko([["a1", 1], ["b1", 2]]) })],
    });
    expect(places(fr).slice(2)).toEqual([
      ["b2", 3],
      ["a2", 4],
    ]);
  });

  test("uneven groups: the 4th of the four-player group is last, below both thirds", () => {
    const groups = [
      ...grp("A", 0, [["a1", 1, 3], ["a2", 2, 2], ["a3", 3, 1], ["a4", 4, 0]]),
      ...grp("B", 1, [["b1", 1, 2], ["b2", 2, 1], ["b3", 3, 0]]),
    ];
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "rr", index: 0, ranking: groups }), stage({ id: "f", index: 1, ranking: ko([["a1", 1], ["b1", 2]]) })],
    });
    expect(fr.entries.at(-1)).toMatchObject({ entrantId: "a4", rank: 7 });
    expect(fr.entries.slice(4, 6).map((e) => e.entrantId).sort()).toEqual(["a3", "b3"]);
  });

  test("fully indistinguishable thirds are listed in group order but share the place", () => {
    const groups = [
      ...grp("B", 1, [["b1", 1, 2], ["b3", 2, 0]]),
      ...grp("A", 0, [["a1", 1, 2], ["a3", 2, 0]]),
    ];
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "rr", index: 0, ranking: groups }), stage({ id: "f", index: 1, ranking: ko([["a1", 1], ["b1", 2]]) })],
    });
    expect(places(fr).slice(2)).toEqual([
      ["a3", 3],
      ["b3", 3],
    ]);
    expect(fr.entries[2].groupLabel).toBe("A");
  });

  test("tiebreak chains of different length never count as a tie", () => {
    const groups = [
      ...grp("A", 0, [["a1", 1, 2], ["a2", 2, 1, 3]]),
      ...grp("B", 1, [["b1", 1, 2], ["b2", 2, 1]]),
    ];
    groups[3] = { ...groups[3], tiebreaks: [{ type: "BUCHHOLZ", value: 3 }, { type: "SONNEBORN_BERGER", value: 1 }] };
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "rr", index: 0, ranking: groups }), stage({ id: "f", index: 1, ranking: ko([["a1", 1], ["b1", 2]]) })],
    });
    const ranks = fr.entries.slice(2).map((e) => e.rank);
    expect(ranks).toEqual([3, 4]);
  });
});

// ─── Three stages ─────────────────────────────────────────────────────────

describe("Swiss → round robin → final", () => {
  test("a later exit always ranks higher: final 1-2, round-robin 3-4, Swiss 5-8", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [
        stage({ id: "swiss", index: 0, ranking: swissOf8() }),
        stage({ id: "rr", index: 1, pairingSystem: "ROUND_ROBIN", ranking: [row("p4", 1, 3), row("p2", 2, 2), row("p1", 3, 1), row("p3", 4, 0)] }),
        stage({ id: "final", index: 2, pairingSystem: "KNOCKOUT", ranking: ko([["p2", 1], ["p4", 2]]) }),
      ],
    });
    expect(places(fr)).toEqual([
      ["p2", 1],
      ["p4", 2],
      ["p1", 3],
      ["p3", 4],
      ["p5", 5],
      ["p6", 6],
      ["p7", 7],
      ["p8", 8],
    ]);
    expect(fr.entries[2]).toMatchObject({ exitStageId: "rr", exitRank: 3, boundaryStageIndex: 1 });
  });
});

// ─── Playoff folding ──────────────────────────────────────────────────────

describe("a Stichkampf at the cut", () => {
  /**
   * Swiss of 6: p3, p4, p5 share rank 3 for two seats; the round-robin
   * playoff ranks p4, p3, p5; p1, p2, p4, p3 play the knockout.
   */
  function pipeline(): FinalRankingStage[] {
    const swiss = [row("p1", 1, 5), row("p2", 2, 4), row("p3", 3, 3), row("p4", 3, 3), row("p5", 3, 3), row("p6", 6, 1)];
    return [
      stage({ id: "swiss", index: 0, ranking: swiss }),
      stage({
        id: "po",
        index: 1,
        pairingSystem: "ROUND_ROBIN",
        isPlayoff: true,
        parentStageId: "swiss",
        ranking: [row("p4", 1, 2), row("p3", 2, 1), row("p5", 3, 0)],
      }),
      stage({ id: "ko", index: 2, pairingSystem: "KNOCKOUT", ranking: ko([["p1", 1], ["p4", 2], ["p2", 3], ["p3", 3]]) }),
    ];
  }

  test("the playoff loser lands right below the bracket and above the rest of the Swiss", () => {
    const fr = computeFinalRanking({ kind: "individual", stages: pipeline() });
    expect(places(fr)).toEqual([
      ["p1", 1],
      ["p4", 2],
      ["p2", 3],
      ["p3", 3],
      ["p5", 5],
      ["p6", 6],
    ]);
  });

  test("the loser's entry names the playoff as exit stage and the Swiss as boundary, with its playoff place", () => {
    const fr = computeFinalRanking({ kind: "individual", stages: pipeline() });
    expect(fr.entries.find((e) => e.entrantId === "p5")).toMatchObject({
      exitStageId: "po",
      exitRank: 3,
      boundaryStageIndex: 0,
      boundaryRank: 3,
      playoffRank: 3,
      score: 3,
    });
  });

  test("two playoff losers are ordered by the Stichkampf, and do not share the place", () => {
    const stages = pipeline();
    stages[0].ranking.push(row("p7", 3, 3));
    stages[1].ranking.push(row("p7", 4, 0));
    const fr = computeFinalRanking({ kind: "individual", stages });
    expect(places(fr).slice(4, 6)).toEqual([
      ["p5", 5],
      ["p7", 6],
    ]);
  });

  test("a playoff whose parent is gone is its own segment, so its entrants still appear", () => {
    const stages = pipeline();
    stages[1] = { ...stages[1], parentStageId: "deleted" };
    const fr = computeFinalRanking({ kind: "individual", stages });
    expect(fr.entries.map((e) => e.entrantId).sort()).toEqual(["p1", "p2", "p3", "p4", "p5", "p6"]);
    expect(fr.entries.find((e) => e.entrantId === "p5")?.boundaryStageIndex).toBe(1);
  });
});

// ─── Single stage and teams ───────────────────────────────────────────────

describe("single stage and team pipelines", () => {
  test("a classic tournament's Endstand is its own table, shared ranks included", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "s", index: 0, ranking: [row("a", 1, 3), row("b", 2, 2), row("c", 2, 2), row("d", 4, 0)] })],
    });
    expect(fr.multiStage).toBe(false);
    expect(places(fr)).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 2],
      ["d", 4],
    ]);
  });

  test("a single stage row of the wrong kind is skipped, not crashed on", () => {
    const fr = computeFinalRanking({
      kind: "team",
      stages: [stage({ id: "s", index: 0, ranking: [{ teamId: "t1", rank: 1, score: 4, tiebreaks: [] }, row("stray", 2, 0)] })],
    });
    expect(fr.entries.map((e) => e.entrantId)).toEqual(["t1"]);
    expect(fr.entries[0].teamId).toBe("t1");
  });

  test("team Swiss → team knockout ranks teams by teamId", () => {
    const teams = (rows: Array<[string, number, number]>): StageRanking => rows.map(([id, rank, score]) => ({ teamId: id, rank, score, tiebreaks: [] }));
    const fr = computeFinalRanking({
      kind: "team",
      stages: [
        stage({ id: "sw", index: 0, pairingSystem: "SWISS_TEAM", ranking: teams([["t1", 1, 8], ["t2", 2, 6], ["t3", 3, 4], ["t4", 4, 2]]) }),
        stage({ id: "ko", index: 1, pairingSystem: "KNOCKOUT_TEAM", ranking: teams([["t2", 1, 0], ["t1", 2, 0]]) }),
      ],
    });
    expect(places(fr)).toEqual([
      ["t2", 1],
      ["t1", 2],
      ["t3", 3],
      ["t4", 4],
    ]);
    expect(fr.entries.every((e) => e.teamId === e.entrantId && e.playerId === undefined)).toBe(true);
  });

  test("an empty pipeline is NO_STAGES", () => {
    expect(() => computeFinalRanking({ kind: "individual", stages: [] })).toThrow(StageError);
  });

  test("a stage no one could rank contributes no entrant, the rest still ranks", () => {
    const fr = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "swiss", index: 0, ranking: swissOf8() }), stage({ id: "ko", index: 1, status: "PENDING" })],
    });
    expect(fr.entries).toHaveLength(8);
  });
});
