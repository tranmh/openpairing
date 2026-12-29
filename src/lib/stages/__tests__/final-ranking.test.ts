import { describe, test, expect, vi } from "vitest";

/**
 * Combined final ranking across a pipeline (Phase 10 of
 * docs/plans/multi-stage-pipeline.md §Final combined ranking).
 *
 * `computeFinalRanking` is pure, so every rule the module doc states is asserted
 * here against hand-written stage rankings:
 *
 *  1. segments — a later exit always outranks an earlier one, whatever the scores;
 *  2. cross-group elimination order and when two entrants SHARE a place;
 *  3. playoff folding — losers land right below the parent's cut, ordered by the
 *     Stichkampf;
 *
 * plus the single-stage passthrough, the PARTIAL/FINAL status and withdrawals.
 */

vi.mock("@/lib/db", () => ({ db: {} }));

import {
  computeFinalRanking,
  type FinalRankingStage,
} from "@/lib/stages/final-ranking";
import { StageError } from "@/lib/stages/types";
import type { StageRanking } from "@/lib/stages/types";
import type { TiebreakType } from "@/generated/prisma/client";

const BUCHHOLZ = "BUCHHOLZ" as TiebreakType;

function row(
  playerId: string,
  rank: number,
  score: number,
  over: Partial<StageRanking[number]> = {},
): StageRanking[number] {
  return {
    playerId,
    rank,
    score,
    tiebreaks: [{ type: BUCHHOLZ, value: score * 10 }],
    ...over,
  };
}

function stage(
  over: Partial<FinalRankingStage> & Pick<FinalRankingStage, "id" | "index">,
): FinalRankingStage {
  return {
    name: `Stage ${over.index}`,
    pairingSystem: "SWISS",
    status: "COMPLETED",
    isPlayoff: false,
    parentStageId: null,
    ranking: [],
    ...over,
  };
}

/** Ranks in final order, as `[entrantId, rank]` pairs. */
function places(entries: { entrantId: string; rank: number }[]) {
  return entries.map((entry) => [entry.entrantId, entry.rank] as const);
}

describe("computeFinalRanking — single stage", () => {
  test("is the stage's own ranking, rank column included", () => {
    const ranking = [row("p1", 1, 5), row("p2", 2, 4), row("p3", 2, 4), row("p4", 4, 1)];
    const result = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "s0", index: 0, ranking })],
    });

    expect(result.multiStage).toBe(false);
    expect(result.status).toBe("FINAL");
    expect(places(result.entries)).toEqual([
      ["p1", 1],
      ["p2", 2],
      ["p3", 2],
      ["p4", 4],
    ]);
    // Shared ranks are passed through verbatim, never renumbered.
    expect(result.entries.map((e) => e.exitStageId)).toEqual(["s0", "s0", "s0", "s0"]);
  });

  test("an unfinished single stage is PARTIAL but still ranked", () => {
    const result = computeFinalRanking({
      kind: "individual",
      stages: [stage({ id: "s0", index: 0, status: "ACTIVE", ranking: [row("p1", 1, 2)] })],
    });
    expect(result.status).toBe("PARTIAL");
    expect(result.terminalStageComplete).toBe(false);
    expect(result.entries).toHaveLength(1);
  });

  test("an empty pipeline is NO_STAGES, never a guessed ranking", () => {
    expect(() => computeFinalRanking({ kind: "individual", stages: [] })).toThrow(
      StageError,
    );
  });
});

describe("computeFinalRanking — golden 3-stage pipeline", () => {
  /**
   * Swiss qualifier (8 players, top 4 advance) → knockout (4 players) →
   * placement bracket for the two knockout losers' places. The fixture is the
   * canonical shape the plan describes and pins every ordering rule at once.
   */
  const swiss: StageRanking = [
    row("q1", 1, 5),
    row("q2", 2, 4.5),
    row("q3", 3, 4),
    row("q4", 4, 3.5),
    row("q5", 5, 3),
    row("q6", 6, 2.5),
    row("q7", 7, 2),
    row("q8", 8, 1),
  ];
  // A decided 4-player knockout: winner, finalist, two semi-final losers sharing 3.
  const ko: StageRanking = [
    { playerId: "q4", rank: 1, score: 0, tiebreaks: [] },
    { playerId: "q1", rank: 2, score: 0, tiebreaks: [] },
    { playerId: "q2", rank: 3, score: 0, tiebreaks: [] },
    { playerId: "q3", rank: 3, score: 0, tiebreaks: [] },
  ];

  const pipeline: FinalRankingStage[] = [
    { ...stage({ id: "s0", index: 0, name: "Vorrunde", ranking: swiss }) },
    {
      ...stage({
        id: "s1",
        index: 1,
        name: "Endrunde",
        pairingSystem: "KNOCKOUT",
        ranking: ko,
        roster: ["q1", "q2", "q3", "q4"],
      }),
    },
  ];

  test("terminal stage takes places 1..4, the cut takes 5..8 in exit order", () => {
    const result = computeFinalRanking({ kind: "individual", stages: pipeline });

    expect(result.status).toBe("FINAL");
    expect(result.multiStage).toBe(true);
    expect(places(result.entries)).toEqual([
      // The bracket decides the top — note q4 (the WORST qualifier) wins it.
      ["q4", 1],
      ["q1", 2],
      ["q2", 3],
      ["q3", 3],
      // Everybody cut at the qualifier ranks below every advancer, in Swiss order.
      ["q5", 5],
      ["q6", 6],
      ["q7", 7],
      ["q8", 8],
    ]);
  });

  test("a score in the qualifier never outranks reaching the next stage", () => {
    const result = computeFinalRanking({ kind: "individual", stages: pipeline });
    const q3 = result.entries.find((e) => e.entrantId === "q3")!;
    const q5 = result.entries.find((e) => e.entrantId === "q5")!;
    expect(q3.rank).toBeLessThan(q5.rank);
    expect(q3.exitStageName).toBe("Endrunde");
    expect(q5.exitStageName).toBe("Vorrunde");
    expect(q5.exitRank).toBe(5);
  });

  test("an unfinished terminal stage is PARTIAL and still-competing entrants lead", () => {
    const running: FinalRankingStage[] = [
      pipeline[0],
      {
        ...pipeline[1],
        status: "ACTIVE",
        // Mid-bracket: only the two semi-final losers are ranked so far.
        ranking: [
          { playerId: "q2", rank: 3, score: 0, tiebreaks: [] },
          { playerId: "q3", rank: 3, score: 0, tiebreaks: [] },
        ],
      },
    ];
    const result = computeFinalRanking({ kind: "individual", stages: running });
    expect(result.status).toBe("PARTIAL");
    // q1/q4 are on the bracket roster but unranked — they are still playing, so they
    // must not be sorted into the qualifier's eliminated block. Nothing has placed
    // them yet, so they SHARE the leading place: the roster seed decides the row
    // order but must not invent a result.
    expect(places(result.entries).slice(0, 4)).toEqual([
      ["q1", 1],
      ["q4", 1],
      ["q2", 3],
      ["q3", 3],
    ]);
    expect(
      result.entries.filter((e) => e.stillCompeting).map((e) => e.entrantId),
    ).toEqual(["q1", "q4"]);
  });

  test("a third stage pushes the second stage's exits down", () => {
    const threeStage: FinalRankingStage[] = [
      pipeline[0],
      {
        ...pipeline[1],
        // Now only the two semi-final winners advance to a final mini-stage.
        ranking: [
          { playerId: "q1", rank: 1, score: 0, tiebreaks: [] },
          { playerId: "q4", rank: 1, score: 0, tiebreaks: [] },
          { playerId: "q2", rank: 3, score: 0, tiebreaks: [] },
          { playerId: "q3", rank: 3, score: 0, tiebreaks: [] },
        ],
      },
      stage({
        id: "s2",
        index: 2,
        name: "Finale",
        pairingSystem: "KNOCKOUT",
        roster: ["q1", "q4"],
        ranking: [
          { playerId: "q4", rank: 1, score: 0, tiebreaks: [] },
          { playerId: "q1", rank: 2, score: 0, tiebreaks: [] },
        ],
      }),
    ];
    const result = computeFinalRanking({ kind: "individual", stages: threeStage });
    expect(places(result.entries)).toEqual([
      ["q4", 1],
      ["q1", 2],
      ["q2", 3],
      ["q3", 3],
      ["q5", 5],
      ["q6", 6],
      ["q7", 7],
      ["q8", 8],
    ]);
    expect(result.entries[2].exitStageName).toBe("Endrunde");
  });
});

describe("computeFinalRanking — cross-group elimination order", () => {
  /** Two groups of three; the group winners advance to a knockout. */
  function grouped(): FinalRankingStage[] {
    const mk = (
      id: string,
      rank: number,
      score: number,
      groupIndex: number,
      groupLabel: string,
      buchholz: number,
    ) => ({
      playerId: id,
      rank,
      score,
      tiebreaks: [{ type: BUCHHOLZ, value: buchholz }],
      group: `g${groupIndex}`,
      groupIndex,
      groupLabel,
      groupRank: rank,
    });
    return [
      stage({
        id: "s0",
        index: 0,
        name: "Gruppen",
        pairingSystem: "ROUND_ROBIN",
        ranking: [
          mk("a1", 1, 2, 0, "Gruppe A", 4),
          mk("a2", 2, 1, 0, "Gruppe A", 3),
          mk("a3", 3, 0, 0, "Gruppe A", 2),
          mk("b1", 1, 2, 1, "Gruppe B", 4),
          mk("b2", 2, 1, 1, "Gruppe B", 5),
          mk("b3", 3, 0, 1, "Gruppe B", 1),
        ],
      }),
      stage({
        id: "s1",
        index: 1,
        name: "Endrunde",
        pairingSystem: "KNOCKOUT",
        roster: ["a1", "b1"],
        ranking: [
          { playerId: "a1", rank: 1, score: 0, tiebreaks: [] },
          { playerId: "b1", rank: 2, score: 0, tiebreaks: [] },
        ],
      }),
    ];
  }

  test("group seconds are compared with each other, never with a group first", () => {
    const result = computeFinalRanking({ kind: "individual", stages: grouped() });
    expect(places(result.entries)).toEqual([
      ["a1", 1],
      ["b1", 2],
      // Both seconds before both thirds — the group RANK dominates, and b2's higher
      // Buchholz separates the two seconds.
      ["b2", 3],
      ["a2", 4],
      ["a3", 5],
      ["b3", 6],
    ]);
  });

  test("indistinguishable entrants of different groups SHARE a place", () => {
    const stages = grouped();
    // Make both group seconds identical on score AND every tiebreak: nothing in the
    // tournament separates them, so the group letter must not invent an order.
    stages[0].ranking = stages[0].ranking.map((entry) =>
      entry.playerId === "b2"
        ? { ...entry, tiebreaks: [{ type: BUCHHOLZ, value: 3 }] }
        : entry,
    );
    const result = computeFinalRanking({ kind: "individual", stages });
    const a2 = result.entries.find((e) => e.entrantId === "a2")!;
    const b2 = result.entries.find((e) => e.entrantId === "b2")!;
    expect(a2.rank).toBe(3);
    expect(b2.rank).toBe(3);
    // The next place skips, competition-ranking style.
    expect(result.entries.find((e) => e.entrantId === "a3")!.rank).toBe(5);
    // Row order is still deterministic (group index, then id).
    expect(result.entries.map((e) => e.entrantId)).toEqual([
      "a1",
      "b1",
      "a2",
      "b2",
      "a3",
      "b3",
    ]);
  });

  test("uneven groups: a group's third still ranks with the other thirds", () => {
    const stages = grouped();
    stages[0].ranking = [
      ...stages[0].ranking,
      {
        playerId: "b4",
        rank: 4,
        score: 0,
        tiebreaks: [{ type: BUCHHOLZ, value: 0 }],
        group: "g1",
        groupIndex: 1,
        groupLabel: "Gruppe B",
        groupRank: 4,
      },
    ];
    const result = computeFinalRanking({ kind: "individual", stages });
    expect(result.entries.at(-1)!.entrantId).toBe("b4");
    expect(result.entries.at(-1)!.rank).toBe(7);
  });
});

describe("computeFinalRanking — playoff folding", () => {
  /**
   * Swiss with a three-way tie at the cut (`tieAtCut: "PLAYOFF"`): two of the three
   * advance, so the Stichkampf's loser must land directly below the cut — ahead of
   * everybody the Swiss ranked lower — and the playoff decides only the order
   * inside that shared Swiss rank.
   */
  const stages: FinalRankingStage[] = [
    stage({
      id: "s0",
      index: 0,
      name: "Vorrunde",
      ranking: [
        row("p1", 1, 5),
        row("p2", 2, 4),
        // Three-way tie at rank 3, two seats available.
        { playerId: "p3", rank: 3, score: 3, tiebreaks: [{ type: BUCHHOLZ, value: 30 }] },
        { playerId: "p4", rank: 3, score: 3, tiebreaks: [{ type: BUCHHOLZ, value: 30 }] },
        { playerId: "p5", rank: 3, score: 3, tiebreaks: [{ type: BUCHHOLZ, value: 30 }] },
        row("p6", 6, 1),
      ],
    }),
    stage({
      id: "sp",
      index: 1,
      name: "Stichkampf",
      pairingSystem: "ROUND_ROBIN",
      isPlayoff: true,
      parentStageId: "s0",
      roster: ["p3", "p4", "p5"],
      ranking: [
        { playerId: "p5", rank: 1, score: 2, tiebreaks: [] },
        { playerId: "p3", rank: 2, score: 1, tiebreaks: [] },
        { playerId: "p4", rank: 3, score: 0, tiebreaks: [] },
      ],
    }),
    stage({
      id: "s1",
      index: 2,
      name: "Endrunde",
      pairingSystem: "KNOCKOUT",
      roster: ["p1", "p2", "p5", "p3"],
      ranking: [
        { playerId: "p2", rank: 1, score: 0, tiebreaks: [] },
        { playerId: "p1", rank: 2, score: 0, tiebreaks: [] },
        { playerId: "p5", rank: 3, score: 0, tiebreaks: [] },
        { playerId: "p3", rank: 3, score: 0, tiebreaks: [] },
      ],
    }),
  ];

  test("the playoff loser ranks below the cut, above the rest of its parent stage", () => {
    const result = computeFinalRanking({ kind: "individual", stages });
    expect(places(result.entries)).toEqual([
      ["p2", 1],
      ["p1", 2],
      // Both playoff WINNERS reached the bracket and share its rank-3 elimination
      // depth; the Stichkampf is spent and no longer separates them.
      ["p3", 3],
      ["p5", 3],
      // p4 lost the Stichkampf: it belongs to the qualifier's segment but ahead of
      // p6, because it shared the cut rank.
      ["p4", 5],
      ["p6", 6],
    ]);
  });

  test("the playoff is not its own segment", () => {
    const result = computeFinalRanking({ kind: "individual", stages });
    const p4 = result.entries.find((e) => e.entrantId === "p4")!;
    // Its LAST stage is the Stichkampf (that is where it played), but its segment —
    // and therefore its place — is the parent stage's cut.
    expect(p4.exitStageName).toBe("Stichkampf");
    expect(p4.playoffRank).toBe(3);
    expect(p4.boundaryStageIndex).toBe(0);
    expect(p4.boundaryRank).toBe(3);
  });

  test("two playoff losers are ordered by the Stichkampf, not by the parent tie", () => {
    const twoOut: FinalRankingStage[] = [
      stages[0],
      { ...stages[1], roster: ["p3", "p4", "p5"] },
      {
        ...stages[2],
        roster: ["p1", "p2", "p5"],
        ranking: [
          { playerId: "p2", rank: 1, score: 0, tiebreaks: [] },
          { playerId: "p1", rank: 2, score: 0, tiebreaks: [] },
          { playerId: "p5", rank: 3, score: 0, tiebreaks: [] },
        ],
      },
    ];
    const result = computeFinalRanking({ kind: "individual", stages: twoOut });
    // p3 (2nd in the Stichkampf) ahead of p4 (3rd), both ahead of p6.
    expect(places(result.entries)).toEqual([
      ["p2", 1],
      ["p1", 2],
      ["p5", 3],
      ["p3", 4],
      ["p4", 5],
      ["p6", 6],
    ]);
  });
});

describe("computeFinalRanking — withdrawals and teams", () => {
  test("a withdrawn entrant keeps its exit-stage place, flagged", () => {
    const result = computeFinalRanking({
      kind: "individual",
      stages: [
        stage({
          id: "s0",
          index: 0,
          ranking: [
            row("p1", 1, 5),
            row("p2", 2, 4, { withdrawn: true }),
            row("p3", 3, 3),
            row("p4", 4, 2),
          ],
        }),
        stage({
          id: "s1",
          index: 1,
          pairingSystem: "KNOCKOUT",
          roster: ["p1", "p3"],
          ranking: [
            { playerId: "p1", rank: 1, score: 0, tiebreaks: [] },
            { playerId: "p3", rank: 2, score: 0, tiebreaks: [] },
          ],
        }),
      ],
    });
    // p2 withdrew and therefore never advanced, but it is still 3rd overall — its
    // place in the qualifier's table, not the bottom of the list.
    expect(places(result.entries)).toEqual([
      ["p1", 1],
      ["p3", 2],
      ["p2", 3],
      ["p4", 4],
    ]);
    expect(result.entries.find((e) => e.entrantId === "p2")!.withdrawn).toBe(true);
  });

  test("team pipelines resolve entrants by teamId", () => {
    const teamRow = (teamId: string, rank: number, score: number) => ({
      teamId,
      rank,
      score,
      tiebreaks: [],
    });
    const result = computeFinalRanking({
      kind: "team",
      stages: [
        stage({
          id: "s0",
          index: 0,
          pairingSystem: "SWISS_TEAM",
          ranking: [teamRow("t1", 1, 6), teamRow("t2", 2, 4), teamRow("t3", 3, 2)],
        }),
        stage({
          id: "s1",
          index: 1,
          pairingSystem: "KNOCKOUT_TEAM",
          roster: ["t1", "t2"],
          ranking: [teamRow("t2", 1, 0), teamRow("t1", 2, 0)],
        }),
      ],
    });
    expect(places(result.entries)).toEqual([
      ["t2", 1],
      ["t1", 2],
      ["t3", 3],
    ]);
    expect(result.entries[0].teamId).toBe("t2");
    expect(result.entries[0].playerId).toBeUndefined();
    expect(result.kind).toBe("team");
  });

  test("a stage nobody could rank contributes nobody, and the rest still ranks", () => {
    const result = computeFinalRanking({
      kind: "individual",
      stages: [
        stage({ id: "s0", index: 0, ranking: [row("p1", 1, 3), row("p2", 2, 1)] }),
        // Empty ranking + empty roster: the transition never ran.
        stage({ id: "s1", index: 1, status: "PENDING", pairingSystem: "KNOCKOUT" }),
      ],
    });
    expect(result.status).toBe("PARTIAL");
    expect(places(result.entries)).toEqual([
      ["p1", 1],
      ["p2", 2],
    ]);
  });
});
