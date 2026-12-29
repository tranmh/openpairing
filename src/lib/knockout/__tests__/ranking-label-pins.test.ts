import { describe, it, expect } from "vitest";
import { calculateDoubleElimRanking, calculateKoRanking } from "../ranking";
import { buildKoRoundLabel } from "../round-label";
import type { KoRoundResultInput } from "../types";

const idTranslator = (key: string, params?: Record<string, unknown>): string => {
  if (params && Object.keys(params).length > 0) {
    return `${key}:${JSON.stringify(params)}`;
  }
  return key;
};

// ─── Double-elim ranking shared-rank arithmetic ─────────────────────
//
// calculateDoubleElimRanking's group walk (currentRank += countAtRank on
// each new elimination round) was only asserted relationally (later <
// earlier); an off-by-one in the rank-jump arithmetic would have
// survived. Pin the exact ranks for uneven group sizes.

describe("calculateDoubleElimRanking — exact shared ranks", () => {
  it("three elimination waves of sizes 4/2/1 → ranks 3, 4, 4, 6×4", () => {
    const loserRounds: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["a", "b", "c", "d"] },
      { roundIndex: 1, losers: ["e", "f"] },
      { roundIndex: 2, losers: ["g"] },
    ];
    const ranking = calculateDoubleElimRanking([], loserRounds, "w", "l");
    const byId = new Map(ranking.map((r) => [r.playerId, r.rank]));
    expect(byId.get("w")).toBe(1);
    expect(byId.get("l")).toBe(2);
    expect(byId.get("g")).toBe(3);
    expect(byId.get("e")).toBe(4);
    expect(byId.get("f")).toBe(4);
    for (const p of ["a", "b", "c", "d"]) expect(byId.get(p)).toBe(6);
    expect(ranking).toHaveLength(9);
  });

  it("winnerRoundResults are ignored — WB losses are not definitive eliminations", () => {
    // Design pin: only loser-bracket losses (plus the GF pair) rank a
    // player. A WB loser still alive in the LB must not appear yet.
    const winnerRounds: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["still-alive-in-lb"] },
    ];
    const loserRounds: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["gone"] },
    ];
    const ranking = calculateDoubleElimRanking(
      winnerRounds,
      loserRounds,
      null,
      null,
    );
    expect(ranking.map((r) => r.playerId)).toEqual(["gone"]);
  });
});

// ─── Single-elim ranking: 32-player rank ladder ─────────────────────

describe("calculateKoRanking — 32-player rank ladder", () => {
  it("assigns 2, 3, 5, 9, 17 down the bracket", () => {
    const mk = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: mk("r32-", 16) },
      { roundIndex: 1, losers: mk("r16-", 8) },
      { roundIndex: 2, losers: mk("qf-", 4) },
      { roundIndex: 3, losers: mk("sf-", 2) },
      { roundIndex: 4, losers: ["fin"] },
    ];
    const ranking = calculateKoRanking(roundResults, "champ");
    const rankOf = (id: string) =>
      ranking.find((r) => r.playerId === id)?.rank;
    expect(rankOf("champ")).toBe(1);
    expect(rankOf("fin")).toBe(2);
    expect(rankOf("sf-1")).toBe(3);
    expect(rankOf("qf-1")).toBe(5);
    expect(rankOf("r16-1")).toBe(9);
    expect(rankOf("r32-1")).toBe(17);
    expect(ranking).toHaveLength(32);
  });
});

// ─── GRAND_FINAL_RESET label (previously untested branch) ───────────

describe("buildKoRoundLabel — GRAND_FINAL_RESET", () => {
  it("returns roundLabel.grandFinalReset without a tiebreak stage", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "GRAND_FINAL_RESET",
          koRoundIndex: 0,
          koTiebreakStage: null,
        },
        1,
        idTranslator,
      ),
    ).toBe("roundLabel.grandFinalReset");
  });

  it("appends the tiebreak suffix to the reset label", () => {
    expect(
      buildKoRoundLabel(
        {
          koBracketType: "GRAND_FINAL_RESET",
          koRoundIndex: 0,
          koTiebreakStage: "ARMAGEDDON",
        },
        1,
        idTranslator,
      ),
    ).toBe("roundLabel.grandFinalReset — tiebreakStageSuffix.armageddon");
  });
});
