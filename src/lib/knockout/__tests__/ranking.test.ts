import { describe, it, expect } from "vitest";
import {
  calculateKoRanking,
  calculateDoubleElimRanking,
  getKoRoundLabel,
  resolveKoTotalRounds,
} from "../ranking";
import type { KoRoundResultInput } from "../types";

// ─── Single Elimination Ranking ─────────────────────────

describe("calculateKoRanking", () => {
  it("ranks winner as 1st", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p3", "p4"] },
      { roundIndex: 1, losers: ["p2"] },
    ];
    const ranking = calculateKoRanking(roundResults, "p1");
    expect(ranking[0]).toEqual({ playerId: "p1", rank: 1 });
  });

  it("ranks finalist as 2nd", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p3", "p4"] },
      { roundIndex: 1, losers: ["p2"] },
    ];
    const ranking = calculateKoRanking(roundResults, "p1");
    expect(ranking.find((r) => r.playerId === "p2")?.rank).toBe(2);
  });

  it("ranks semi-final losers as 3rd", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p5", "p6", "p7", "p8"] },
      { roundIndex: 1, losers: ["p3", "p4"] },
      { roundIndex: 2, losers: ["p2"] },
    ];
    const ranking = calculateKoRanking(roundResults, "p1");
    expect(ranking.find((r) => r.playerId === "p3")?.rank).toBe(3);
    expect(ranking.find((r) => r.playerId === "p4")?.rank).toBe(3);
  });

  it("ranks quarter-final losers as 5th", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p5", "p6", "p7", "p8"] },
      { roundIndex: 1, losers: ["p3", "p4"] },
      { roundIndex: 2, losers: ["p2"] },
    ];
    const ranking = calculateKoRanking(roundResults, "p1");
    const qfLosers = ranking.filter((r) => ["p5", "p6", "p7", "p8"].includes(r.playerId));
    expect(qfLosers.every((r) => r.rank === 5)).toBe(true);
  });

  it("handles tournament with no winner yet", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p3", "p4"] },
    ];
    const ranking = calculateKoRanking(roundResults, null);
    expect(ranking).toHaveLength(2);
    expect(ranking.every((r) => r.rank === 2)).toBe(true);
  });

  it("returns sorted by rank ascending", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p5", "p6", "p7", "p8"] },
      { roundIndex: 1, losers: ["p3", "p4"] },
      { roundIndex: 2, losers: ["p2"] },
    ];
    const ranking = calculateKoRanking(roundResults, "p1");
    for (let i = 1; i < ranking.length; i++) {
      expect(ranking[i].rank).toBeGreaterThanOrEqual(ranking[i - 1].rank);
    }
  });

  it("handles 16-player tournament correctly", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["r1-1", "r1-2", "r1-3", "r1-4", "r1-5", "r1-6", "r1-7", "r1-8"] },
      { roundIndex: 1, losers: ["qf-1", "qf-2", "qf-3", "qf-4"] },
      { roundIndex: 2, losers: ["sf-1", "sf-2"] },
      { roundIndex: 3, losers: ["fin"] },
    ];
    const ranking = calculateKoRanking(roundResults, "winner");
    expect(ranking.find((r) => r.playerId === "winner")?.rank).toBe(1);
    expect(ranking.find((r) => r.playerId === "fin")?.rank).toBe(2);
    expect(ranking.filter((r) => r.rank === 3)).toHaveLength(2);
    expect(ranking.filter((r) => r.rank === 5)).toHaveLength(4);
    expect(ranking.filter((r) => r.rank === 9)).toHaveLength(8);
  });

  // ─── Bye-recipient regression: bracket sizes that aren't powers of 2 ───
  //
  // 5-player KO. Seeds 1, 2, 3 get R1 byes; seed 4 vs seed 5 plays.
  // Suppose the bracket plays out so that seed 1 wins the tournament.
  //
  // After ranking, all 5 players must appear. Bye recipients are tracked
  // through their downstream round pairings (R2 + R3); only the winner
  // never appears in any losers list and is captured via winnerId.
  it("includes bye-recipient winner in ranking (5 players, 3 byes)", () => {
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["seed5"] },
      { roundIndex: 1, losers: ["seed2", "seed3"] },
      { roundIndex: 2, losers: ["seed4"] },
    ];
    const ranking = calculateKoRanking(roundResults, "seed1");
    const ids = ranking.map((r) => r.playerId).sort();
    expect(ids).toEqual(["seed1", "seed2", "seed3", "seed4", "seed5"]);
    expect(ranking.find((r) => r.playerId === "seed1")?.rank).toBe(1);
    expect(ranking.find((r) => r.playerId === "seed4")?.rank).toBe(2);
  });

  it("ranks a bye-recipient who is eliminated in semis correctly (6 players, 2 byes)", () => {
    // 6 players, seeds 1-2 bye in R1. Seed 1 advances and loses semis.
    const roundResults: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["seed5", "seed6"] },
      { roundIndex: 1, losers: ["seed1", "seed4"] },
      { roundIndex: 2, losers: ["seed2"] },
    ];
    const ranking = calculateKoRanking(roundResults, "seed3");
    expect(ranking.find((r) => r.playerId === "seed1")?.rank).toBe(3);
    expect(ranking.find((r) => r.playerId === "seed4")?.rank).toBe(3);
  });
});

// ─── Double Elimination Ranking ─────────────────────────

describe("calculateDoubleElimRanking", () => {
  it("ranks grand final winner as 1st and loser as 2nd", () => {
    const winnerRounds: KoRoundResultInput[] = [];
    const loserRounds: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["p4"] },
    ];
    const ranking = calculateDoubleElimRanking(winnerRounds, loserRounds, "p1", "p2");
    expect(ranking[0]).toEqual({ playerId: "p1", rank: 1 });
    expect(ranking[1]).toEqual({ playerId: "p2", rank: 2 });
  });

  it("ranks later-eliminated players higher", () => {
    const winnerRounds: KoRoundResultInput[] = [];
    const loserRounds: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["early1", "early2"] },
      { roundIndex: 1, losers: ["late1"] },
    ];
    const ranking = calculateDoubleElimRanking(winnerRounds, loserRounds, "w", "l");
    const early = ranking.filter((r) => ["early1", "early2"].includes(r.playerId));
    const late = ranking.find((r) => r.playerId === "late1")!;
    expect(late.rank).toBeLessThan(early[0].rank);
  });

  it("handles no grand final yet", () => {
    const loserRounds: KoRoundResultInput[] = [
      { roundIndex: 0, losers: ["e1"] },
    ];
    const ranking = calculateDoubleElimRanking([], loserRounds, null, null);
    expect(ranking).toHaveLength(1);
    expect(ranking[0].playerId).toBe("e1");
  });
});

// ─── Round Labels ───────────────────────────────────────

// Identity translator used in tests: returns the key itself, optionally
// suffixed with the params, so we can assert on key + params without
// pulling in the next-intl runtime.
const idTranslator = (key: string, params?: Record<string, unknown>): string => {
  if (params && Object.keys(params).length > 0) {
    return `${key}:${JSON.stringify(params)}`;
  }
  return key;
};

describe("getKoRoundLabel", () => {
  it("returns the 'final' translation key for the last round", () => {
    expect(getKoRoundLabel(2, 3, idTranslator)).toBe("roundLabel.final");
    expect(getKoRoundLabel(0, 1, idTranslator)).toBe("roundLabel.final");
  });

  it("returns the 'semiFinal' translation key for the penultimate round", () => {
    expect(getKoRoundLabel(1, 3, idTranslator)).toBe("roundLabel.semiFinal");
    expect(getKoRoundLabel(2, 4, idTranslator)).toBe("roundLabel.semiFinal");
  });

  it("returns the 'quarterFinal' translation key for 3rd from last", () => {
    expect(getKoRoundLabel(0, 3, idTranslator)).toBe("roundLabel.quarterFinal");
    expect(getKoRoundLabel(1, 4, idTranslator)).toBe("roundLabel.quarterFinal");
  });

  it("returns the 'roundOf' translation key with player-count param for earlier rounds", () => {
    expect(getKoRoundLabel(0, 4, idTranslator)).toBe('roundLabel.roundOf:{"n":16}');
    expect(getKoRoundLabel(0, 5, idTranslator)).toBe('roundLabel.roundOf:{"n":32}');
  });
});

// ─── Total-Rounds Resolution ────────────────────────────
//
// `resolveKoTotalRounds` decides how many rounds a single-elim KO bracket
// needs in total, given up to three sources of truth (in precedence order):
//   1. Persisted `tournament.koTotalRounds` (set when R1 is created).
//   2. Derived from R1 pairing+bye counts: bracketSize = (matches+byes)*2,
//      total = log2(bracketSize).
//   3. Derived from `activePlayerCount`: ceil(log2(playerCount)).
//
// Why the chain matters: with 21 players, nextPowerOf2(21)=32 so the bracket
// needs 5 rounds. The old UI computed `totalRounds = winnerRounds.length`,
// which made R3 (round-of-8) carry the "Final" label and labels reshuffled
// every time a new round was generated.
describe("resolveKoTotalRounds", () => {
  it("prefers the persisted value when set", () => {
    expect(
      resolveKoTotalRounds({
        persisted: 5,
        roundOnePairingCount: 1,
        roundOneByeCount: 0,
        activePlayerCount: 2,
      })
    ).toBe(5);
  });

  it("ignores persisted=null and falls through to R1-derived", () => {
    // 21 players: 5 matches + 11 byes = 16 slot-pairs → bracketSize 32 → 5 rounds.
    expect(
      resolveKoTotalRounds({
        persisted: null,
        roundOnePairingCount: 5,
        roundOneByeCount: 11,
        activePlayerCount: 21,
      })
    ).toBe(5);
  });

  it("ignores persisted=0 and falls through to R1-derived", () => {
    expect(
      resolveKoTotalRounds({
        persisted: 0,
        roundOnePairingCount: 4,
        roundOneByeCount: 0,
        activePlayerCount: 8,
      })
    ).toBe(3);
  });

  it("derives 5 rounds from 21 active players (R1 not yet created)", () => {
    expect(
      resolveKoTotalRounds({
        activePlayerCount: 21,
      })
    ).toBe(5);
  });

  it.each([
    [9, 4], // ceil(log2(9)) = 4
    [13, 4], // ceil(log2(13)) = 4
    [17, 5], // ceil(log2(17)) = 5
    [21, 5], // ceil(log2(21)) = 5
    [33, 6], // ceil(log2(33)) = 6
    [2, 1],
    [4, 2],
    [8, 3],
    [16, 4],
    [32, 5],
  ])("derives total rounds for %i players → %i rounds", (players, expected) => {
    expect(resolveKoTotalRounds({ activePlayerCount: players })).toBe(expected);
  });

  it.each([
    // [matches, byes, expectedRounds] — only valid (matches+byes)*2 = power-of-2 inputs
    [5, 11, 5], // 21 players → bracket 32 → 5
    [4, 0, 3], // 8 players → bracket 8 → 3
    [5, 3, 4], // 13 players → bracket 16 → 4
    [4, 4, 4], // 12 players → bracket 16 → 4
    [1, 0, 1], // 2 players → final
    [8, 0, 4], // 16 players → bracket 16 → 4
  ])(
    "derives total rounds from R1 counts (matches=%i, byes=%i) → %i",
    (matches, byes, expected) => {
      expect(
        resolveKoTotalRounds({
          roundOnePairingCount: matches,
          roundOneByeCount: byes,
        })
      ).toBe(expected);
    }
  );

  it("derives 5 rounds from R1 with the exact 21-player bracket shape", () => {
    // 21 players seeded into 32-slot bracket: 11 byes get matched with the
    // top 11 seeds; the remaining 10 seeds form 5 actual matches.
    expect(
      resolveKoTotalRounds({
        roundOnePairingCount: 5,
        roundOneByeCount: 11,
      })
    ).toBe(5);
  });

  it("returns 1 when nothing is known (degenerate fallback)", () => {
    expect(resolveKoTotalRounds({})).toBe(1);
    expect(resolveKoTotalRounds({ activePlayerCount: 1 })).toBe(1);
    expect(resolveKoTotalRounds({ activePlayerCount: 0 })).toBe(1);
  });

  it("treats persisted as authoritative even if R1 disagrees (e.g., post-WD)", () => {
    // Players withdrew after R1 was created. Persisted value reflects the
    // original bracket; R1 counts would give the same answer here, but the
    // contract is: persisted wins.
    expect(
      resolveKoTotalRounds({
        persisted: 5,
        roundOnePairingCount: 4,
        roundOneByeCount: 0,
        activePlayerCount: 8,
      })
    ).toBe(5);
  });
});
