import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  PLACEMENT_ERROR_KEYS,
  PlacementBracketError,
  decodePlacementPlace,
  encodePlacementPath,
  finalizePlacementBracket,
  generatePlacementNextRound,
  generatePlacementRound1,
  generatePlacementRoundPairings,
  placementBracketSize,
  placementRoundStructure,
  planPlacementBracket,
  planPlacementBracketStructure,
  type PlacementResult,
  type PlacementRound,
  type PlacementSlotResult,
} from "../placement-bracket";

// ─── Test Helpers ───────────────────────────────────────

function ids(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `p${i + 1}`);
}

/** Seed of a synthetic id `pN` (1-based, = its start rank). */
function seedOf(playerId: string): number {
  return Number(playerId.slice(1));
}

/** Deterministic 32-bit LCG — fast-check is not a dependency of this repo. */
function makeRng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

interface Simulation {
  rounds: PlacementRound[];
  results: PlacementSlotResult[][];
  ranking: { playerId: string; rank: number }[];
  /** W/L sequence per real player, round 1 first. Byes count as W. */
  sequences: Map<string, PlacementResult[]>;
  /** Number of real games (byes excluded) each player played. */
  gameCounts: Map<string, number>;
  /** Rounds in which the two given players met, if any. */
  meetings: { roundIndex: number; placeFrom: number; placeTo: number }[];
}

/**
 * Step the bracket round by round through the public incremental API,
 * choosing winners with `decide(aId, bId)`.
 */
function simulate(
  playerIds: string[],
  decide: (aId: string, bId: string) => string,
  opts: { meet?: [string, string] } = {},
): Simulation {
  const rounds: PlacementRound[] = [];
  const results: PlacementSlotResult[][] = [];
  const sequences = new Map<string, PlacementResult[]>();
  const gameCounts = new Map<string, number>();
  const meetings: Simulation["meetings"] = [];
  for (const id of playerIds) {
    sequences.set(id, []);
    gameCounts.set(id, 0);
  }

  let round = generatePlacementRound1(playerIds);
  for (;;) {
    rounds.push(round);
    const roundResults: PlacementSlotResult[] = [];
    for (const match of round.matches) {
      if (match.kind === "EMPTY") continue;
      if (match.kind === "BYE") {
        const real = match.playerAId ?? match.playerBId!;
        sequences.get(real)!.push("W");
        continue;
      }
      const a = match.playerAId!;
      const b = match.playerBId!;
      if (
        opts.meet &&
        ((a === opts.meet[0] && b === opts.meet[1]) ||
          (a === opts.meet[1] && b === opts.meet[0]))
      ) {
        meetings.push({
          roundIndex: round.roundIndex,
          placeFrom: match.placeFrom,
          placeTo: match.placeTo,
        });
      }
      gameCounts.set(a, gameCounts.get(a)! + 1);
      gameCounts.set(b, gameCounts.get(b)! + 1);
      const winnerId = decide(a, b);
      const loserId = winnerId === a ? b : a;
      sequences.get(winnerId)!.push("W");
      sequences.get(loserId)!.push("L");
      roundResults.push({ slotNumber: match.slotNumber, winnerId });
    }
    results.push(roundResults);
    if (round.roundIndex === round.totalRounds - 1) break;
    round = generatePlacementNextRound(round, roundResults);
  }

  const ranking = finalizePlacementBracket(rounds[rounds.length - 1], results[results.length - 1]);
  return { rounds, results, ranking, sequences, gameCounts, meetings };
}

const bestSeedWins = (a: string, b: string) => (seedOf(a) < seedOf(b) ? a : b);
const worstSeedWins = (a: string, b: string) => (seedOf(a) > seedOf(b) ? a : b);

// ─── Place Decode / Encode ──────────────────────────────

describe("decodePlacementPlace", () => {
  it("maps the empty sequence to place 1 (single-player bracket)", () => {
    expect(decodePlacementPlace([])).toBe(1);
  });

  it("reads the sequence as binary with W=0, L=1", () => {
    expect(decodePlacementPlace(["W", "W", "W"])).toBe(1); // 000
    expect(decodePlacementPlace(["W", "W", "L"])).toBe(2); // 001
    expect(decodePlacementPlace(["W", "L", "W"])).toBe(3); // 010
    expect(decodePlacementPlace(["W", "L", "L"])).toBe(4); // 011
    expect(decodePlacementPlace(["L", "W", "W"])).toBe(5); // 100
    expect(decodePlacementPlace(["L", "W", "L"])).toBe(6); // 101
    expect(decodePlacementPlace(["L", "L", "W"])).toBe(7); // 110
    expect(decodePlacementPlace(["L", "L", "L"])).toBe(8); // 111
  });
});

describe("encodePlacementPath", () => {
  it("is the exact inverse of decodePlacementPlace", () => {
    for (const totalRounds of [1, 2, 3, 4, 5]) {
      const n = 2 ** totalRounds;
      for (let place = 1; place <= n; place++) {
        const path = encodePlacementPath(place, totalRounds);
        expect(path).toHaveLength(totalRounds);
        expect(decodePlacementPlace(path)).toBe(place);
      }
    }
  });

  it("rejects places outside the bracket", () => {
    expect(() => encodePlacementPath(0, 3)).toThrow(PlacementBracketError);
    expect(() => encodePlacementPath(9, 3)).toThrow(PlacementBracketError);
  });
});

// ─── Bracket Sizing ─────────────────────────────────────

describe("placementBracketSize", () => {
  it("computes size, rounds and byes for powers of two", () => {
    expect(placementBracketSize(8)).toEqual({
      playerCount: 8,
      bracketSize: 8,
      totalRounds: 3,
      byeCount: 0,
    });
  });

  it("pads non-powers of two under the BYES policy", () => {
    expect(placementBracketSize(10)).toEqual({
      playerCount: 10,
      bracketSize: 16,
      totalRounds: 4,
      byeCount: 6,
    });
  });

  it("throws under the REJECT policy", () => {
    expect(() => placementBracketSize(10, { nonPow2: "REJECT" })).toThrow(
      PlacementBracketError,
    );
  });

  it("throws for fewer than two players", () => {
    expect(() => placementBracketSize(1)).toThrow(PlacementBracketError);
  });
});

// ─── Full Simulations, Powers of Two ────────────────────

describe.each([2, 4, 8, 16])("placement bracket with N=%i", (n) => {
  const totalRounds = Math.log2(n);

  it("runs exactly log2(N) rounds", () => {
    const sim = simulate(ids(n), bestSeedWins);
    expect(sim.rounds).toHaveLength(totalRounds);
    expect(sim.rounds.map((r) => r.roundIndex)).toEqual(
      Array.from({ length: totalRounds }, (_, i) => i),
    );
    for (const round of sim.rounds) {
      expect(round.totalRounds).toBe(totalRounds);
      expect(round.bracketSize).toBe(n);
    }
  });

  it("keeps every player active in every round (nobody eliminated)", () => {
    const sim = simulate(ids(n), bestSeedWins);
    for (const round of sim.rounds) {
      const active = round.slots.filter((s) => s.playerId !== null).map((s) => s.playerId);
      expect(new Set(active).size).toBe(n);
      expect(round.matches.filter((m) => m.kind === "GAME")).toHaveLength(n / 2);
    }
    // Every player plays exactly one game per round.
    for (const id of ids(n)) {
      expect(sim.gameCounts.get(id)).toBe(totalRounds);
    }
  });

  it("assigns every place 1..N exactly once", () => {
    const sim = simulate(ids(n), bestSeedWins);
    expect(sim.ranking).toHaveLength(n);
    expect(sim.ranking.map((e) => e.rank).sort((a, b) => a - b)).toEqual(
      Array.from({ length: n }, (_, i) => i + 1),
    );
    expect(new Set(sim.ranking.map((e) => e.playerId)).size).toBe(n);
  });

  it("sorts the field perfectly when the better seed always wins", () => {
    const sim = simulate(ids(n), bestSeedWins);
    for (const entry of sim.ranking) {
      expect(seedOf(entry.playerId)).toBe(entry.rank);
    }
  });

  it("reverses the field when the worse seed always wins", () => {
    const sim = simulate(ids(n), worstSeedWins);
    for (const entry of sim.ranking) {
      expect(seedOf(entry.playerId)).toBe(n + 1 - entry.rank);
    }
  });

  it("honours the win/loss-sequence decode invariant for every player", () => {
    const sim = simulate(ids(n), worstSeedWins);
    for (const entry of sim.ranking) {
      expect(decodePlacementPlace(sim.sequences.get(entry.playerId)!)).toBe(entry.rank);
    }
  });
});

// ─── Golden Structure, N=8 ──────────────────────────────

describe("placement bracket structure (N=8)", () => {
  const structure = planPlacementBracketStructure(8);

  it("splits each round's place ranges in half", () => {
    expect(structure.map((r) => r.subBrackets.map((s) => [s.placeFrom, s.placeTo]))).toEqual([
      [[1, 8]],
      [
        [1, 4],
        [5, 8],
      ],
      [
        [1, 2],
        [3, 4],
        [5, 6],
        [7, 8],
      ],
    ]);
  });

  it("labels sub-brackets with structured place data, not translated strings", () => {
    expect(structure[1].subBrackets.map((s) => s.label)).toEqual([
      { type: "placement", placeFrom: 1, placeTo: 4, key: "placeRange" },
      { type: "placement", placeFrom: 5, placeTo: 8, key: "placeRange" },
    ]);
    expect(structure[2].subBrackets.map((s) => s.label)).toEqual([
      { type: "placement", placeFrom: 1, placeTo: 2, key: "final" },
      { type: "placement", placeFrom: 3, placeTo: 4, key: "thirdPlace" },
      { type: "placement", placeFrom: 5, placeTo: 6, key: "placeMatch" },
      { type: "placement", placeFrom: 7, placeTo: 8, key: "placeMatch" },
    ]);
  });

  it("records the win/loss path that leads to each sub-bracket", () => {
    expect(structure[2].subBrackets.map((s) => s.path.join(""))).toEqual([
      "WW",
      "WL",
      "LW",
      "LL",
    ]);
    for (const round of structure) {
      for (const sb of round.subBrackets) {
        // The path independently determines the place range …
        expect(sb.placeFrom).toBe(placeFromOfPath(sb.path, 8));
        // … and the decoded prefix indexes the sub-bracket within the round.
        const span = 8 / 2 ** sb.path.length;
        expect((decodePlacementPlace(sb.path) - 1) * span + 1).toBe(sb.placeFrom);
        expect(sb.placeTo).toBe(sb.placeFrom + span - 1);
      }
    }
  });

  it("numbers slots 1..bracketSize and match slots 1..bracketSize/2 per round", () => {
    for (const round of structure) {
      const slotNumbers = round.subBrackets.flatMap((s) => s.slotNumbers);
      expect(slotNumbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      const matchSlots = round.subBrackets.flatMap((s) => s.matchSlots);
      expect(matchSlots).toEqual([1, 2, 3, 4]);
    }
  });

  it("seeds round 1 through the standard bracket order", () => {
    const round1 = generatePlacementRound1(ids(8));
    expect(round1.slots.map((s) => s.playerId)).toEqual([
      "p1",
      "p8",
      "p4",
      "p5",
      "p2",
      "p7",
      "p3",
      "p6",
    ]);
    expect(round1.slots.map((s) => s.seed)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
});

/** Place range start for a path in a bracket of `size` — independent recomputation. */
function placeFromOfPath(path: PlacementResult[], size: number): number {
  let from = 1;
  let span = size;
  for (const r of path) {
    span /= 2;
    if (r === "L") from += span;
  }
  return from;
}

// ─── Seed 1 vs Seed 2 ───────────────────────────────────

describe("seeds 1 and 2", () => {
  it("meet in the final of the 1–2 range when both win everything", () => {
    const sim = simulate(ids(16), bestSeedWins, { meet: ["p1", "p2"] });
    expect(sim.meetings).toEqual([{ roundIndex: 3, placeFrom: 1, placeTo: 2 }]);
  });

  it("never meet when their result sequences diverge", () => {
    // p2 loses round 1, p1 wins everything → different sub-bracket from round 2 on.
    const decide = (a: string, b: string) => {
      if (a === "p2" || b === "p2") return a === "p2" ? b : a;
      return bestSeedWins(a, b);
    };
    const sim = simulate(ids(16), decide, { meet: ["p1", "p2"] });
    expect(sim.meetings).toEqual([]);
  });

  it("can never meet before the last round, whatever the results", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = makeRng(seed);
      for (const n of [4, 8, 16]) {
        const sim = simulate(ids(n), (a, b) => (rng() < 0.5 ? a : b), { meet: ["p1", "p2"] });
        for (const meeting of sim.meetings) {
          expect(meeting.roundIndex).toBe(Math.log2(n) - 1);
        }
      }
    }
  });
});

// ─── Property Tests ─────────────────────────────────────

describe("placement bracket properties (randomised, fixed seeds)", () => {
  it("always produces a permutation of 1..N and a consistent decode", () => {
    for (const n of [4, 8, 16, 32]) {
      for (let seed = 1; seed <= 25; seed++) {
        const rng = makeRng(seed * 31 + n);
        const sim = simulate(ids(n), (a, b) => (rng() < 0.5 ? a : b));
        const ranks = sim.ranking.map((e) => e.rank).sort((a, b) => a - b);
        expect(ranks).toEqual(Array.from({ length: n }, (_, i) => i + 1));
        expect(new Set(sim.ranking.map((e) => e.playerId)).size).toBe(n);
        for (const entry of sim.ranking) {
          const sequence = sim.sequences.get(entry.playerId)!;
          expect(sequence).toHaveLength(Math.log2(n));
          expect(decodePlacementPlace(sequence)).toBe(entry.rank);
          expect(encodePlacementPath(entry.rank, Math.log2(n))).toEqual(sequence);
        }
      }
    }
  });

  it("keeps the bracket structure independent of results", () => {
    for (const n of [4, 8, 16, 10, 13]) {
      const skeleton = planPlacementBracketStructure(n);
      for (let seed = 1; seed <= 10; seed++) {
        const rng = makeRng(seed * 7 + n);
        const sim = simulate(ids(n), (a, b) => (rng() < 0.5 ? a : b));
        expect(sim.rounds.map(placementRoundStructure)).toEqual(skeleton);
      }
    }
  });

  it("assigns real players exactly places 1..N for every field size 2..96", () => {
    for (let n = 2; n <= 96; n++) {
      const rng = makeRng(n);
      const sim = simulate(ids(n), (a, b) => (rng() < 0.5 ? a : b));
      expect(sim.ranking.map((e) => e.rank).sort((a, b) => a - b)).toEqual(
        Array.from({ length: n }, (_, i) => i + 1),
      );
      expect(new Set(sim.ranking.map((e) => e.playerId)).size).toBe(n);
      for (const entry of sim.ranking) {
        expect(decodePlacementPlace(sim.sequences.get(entry.playerId)!)).toBe(entry.rank);
      }
    }
  });
});

// ─── Non-Power-of-Two: BYES ─────────────────────────────

describe("N=10 with nonPow2=BYES", () => {
  const sim = simulate(ids(10), bestSeedWins);

  it("pads to a 16-slot bracket with 4 rounds", () => {
    expect(sim.rounds).toHaveLength(4);
    expect(sim.rounds[0].bracketSize).toBe(16);
    expect(sim.rounds[0].playerCount).toBe(10);
  });

  it("awards round-1 byes to the top 6 seeds", () => {
    const byeSeeds = sim.rounds[0].matches
      .filter((m) => m.kind === "BYE")
      .map((m) => (m.playerAId !== null ? m.seedA : m.seedB))
      .sort((a, b) => a - b);
    expect(byeSeeds).toEqual([1, 2, 3, 4, 5, 6]);
    // Only seeds 7..10 actually play in round 1.
    const gameSeeds = sim.rounds[0].matches
      .filter((m) => m.kind === "GAME")
      .flatMap((m) => [m.seedA, m.seedB])
      .sort((a, b) => a - b);
    expect(gameSeeds).toEqual([7, 8, 9, 10]);
  });

  it("assigns real players exactly places 1..10, no gaps", () => {
    expect(sim.ranking.map((e) => e.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const entry of sim.ranking) {
      expect(seedOf(entry.playerId)).toBe(entry.rank);
    }
  });

  it("never assigns a phantom place (11..16) to a real player", () => {
    expect(sim.ranking.every((e) => e.rank <= 10)).toBe(true);
  });

  it("counts byes as wins in the decode sequence", () => {
    // Seed 1 gets a round-1 bye and then wins out → W,W,W,W → place 1.
    expect(sim.sequences.get("p1")).toEqual(["W", "W", "W", "W"]);
    // Seeds 9 and 10 lose their round-1 games, then ride byes through the
    // 9–16 range and meet in the 9–10 decider → L,W,W,{W|L}.
    expect(sim.sequences.get("p9")).toEqual(["L", "W", "W", "W"]);
    expect(sim.sequences.get("p10")).toEqual(["L", "W", "W", "L"]);
  });

  it("plays no more than 4 real games per player (byes are not games)", () => {
    for (const id of ids(10)) {
      expect(sim.gameCounts.get(id)!).toBeLessThanOrEqual(4);
    }
    // Byed top seeds: 3 games. Round-1 winners: 4. Round-1 losers: 2.
    expect([1, 2, 3, 4, 5, 6].map((s) => sim.gameCounts.get(`p${s}`))).toEqual([
      3, 3, 3, 3, 3, 3,
    ]);
    expect([7, 8].map((s) => sim.gameCounts.get(`p${s}`))).toEqual([4, 4]);
    expect([9, 10].map((s) => sim.gameCounts.get(`p${s}`))).toEqual([2, 2]);
    const totalGames = ids(10).reduce((sum, id) => sum + sim.gameCounts.get(id)!, 0) / 2;
    expect(totalGames).toBe(15);
  });

  it("clamps sub-bracket labels to the real place range", () => {
    const lower = sim.rounds[1].subBrackets[1];
    expect([lower.placeFrom, lower.placeTo]).toEqual([9, 16]);
    expect(lower.realPlayerCount).toBe(2);
    expect(lower.effectivePlaceTo).toBe(10);
    expect(lower.label).toEqual({
      type: "placement",
      placeFrom: 9,
      placeTo: 10,
      key: "placeMatch",
    });
    // Fully phantom sub-brackets carry no label.
    const phantom = sim.rounds[2].subBrackets[3];
    expect([phantom.placeFrom, phantom.placeTo]).toEqual([13, 16]);
    expect(phantom.realPlayerCount).toBe(0);
    expect(phantom.label).toBeNull();
  });

  it("emits a single-place label when a sub-bracket holds one real player", () => {
    // N=9: exactly one real player drops into the 9–16 range.
    const round2 = planPlacementBracketStructure(9)[1];
    expect(round2.subBrackets[1].realPlayerCount).toBe(1);
    expect(round2.subBrackets[1].label).toEqual({
      type: "placement",
      placeFrom: 9,
      placeTo: 9,
      key: "placeSingle",
    });
  });
});

// ─── Non-Power-of-Two: REJECT ───────────────────────────

describe("N=10 with nonPow2=REJECT", () => {
  it("throws a typed error with a message key", () => {
    let error: unknown;
    try {
      generatePlacementRound1(ids(10), { nonPow2: "REJECT" });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(PlacementBracketError);
    const err = error as PlacementBracketError;
    expect(err.code).toBe("PLACEMENT_NON_POWER_OF_TWO");
    expect(err.messageKey).toBe("placementBracketNonPowerOfTwo");
    expect(err.message).toContain("10");
    expect(err.message).toContain("16");
  });

  it("accepts a power-of-two field under REJECT", () => {
    expect(() => generatePlacementRound1(ids(8), { nonPow2: "REJECT" })).not.toThrow();
  });
});

// ─── Round-by-Round vs One-Shot ─────────────────────────

describe("round-by-round generation", () => {
  it.each([4, 8, 16, 10, 13])("matches the one-shot plan for N=%i", (n) => {
    const rng = makeRng(n + 101);
    const sim = simulate(ids(n), (a, b) => (rng() < 0.5 ? a : b));
    const plan = planPlacementBracket({ playerIds: ids(n), results: sim.results });
    expect(plan.rounds).toEqual(sim.rounds);
    expect(plan.ranking).toEqual(sim.ranking);
    expect(plan.totalRounds).toBe(sim.rounds.length);
    expect(plan.bracketSize).toBe(sim.rounds[0].bracketSize);
  });

  it("derives round r+1 from the results of rounds 1..r only", () => {
    const rng = makeRng(4242);
    const sim = simulate(ids(8), (a, b) => (rng() < 0.5 ? a : b));
    // Re-derive round 2 and 3 step by step from the stored partial results.
    let round = generatePlacementRound1(ids(8));
    expect(round).toEqual(sim.rounds[0]);
    round = generatePlacementNextRound(round, sim.results[0]);
    expect(round).toEqual(sim.rounds[1]);
    round = generatePlacementNextRound(round, sim.results[1]);
    expect(round).toEqual(sim.rounds[2]);
  });

  it("refuses to generate past the last round", () => {
    const sim = simulate(ids(4), bestSeedWins);
    const last = sim.rounds[sim.rounds.length - 1];
    expect(() => generatePlacementNextRound(last, sim.results[sim.results.length - 1])).toThrow(
      PlacementBracketError,
    );
  });

  it("requires a result for every playable match", () => {
    const round1 = generatePlacementRound1(ids(8));
    expect(() => generatePlacementNextRound(round1, [{ slotNumber: 1, winnerId: "p1" }])).toThrow(
      /PLACEMENT_MISSING_RESULT|result/i,
    );
  });

  it("rejects a winner who did not play the match", () => {
    const round1 = generatePlacementRound1(ids(4));
    expect(() =>
      generatePlacementNextRound(round1, [
        { slotNumber: 1, winnerId: "p2" },
        { slotNumber: 2, winnerId: "p3" },
      ]),
    ).toThrow(PlacementBracketError);
  });

  it("rejects duplicate player ids", () => {
    expect(() => generatePlacementRound1(["p1", "p2", "p2", "p3"])).toThrow(
      PlacementBracketError,
    );
  });
});

// ─── Pairing Emission ───────────────────────────────────

describe("generatePlacementRoundPairings", () => {
  it("reuses the KO pairing conventions (slot pairs, board numbers, colors)", () => {
    const round1 = generatePlacementRound1(ids(4));
    const koRound = generatePlacementRoundPairings(round1, 1);
    expect(koRound.matches).toHaveLength(2);
    expect(koRound.matches[0]).toEqual({
      slotNumber: 1,
      whitePlayerId: "p1",
      blackPlayerId: "p4",
      boardNumber: 1,
      matchNumber: 1,
    });
    expect(koRound.matches[1].slotNumber).toBe(2);
    expect(koRound.matches[1].whitePlayerId).toBe("p2");
    expect(koRound.matches[1].blackPlayerId).toBe("p3");
  });

  it("emits bye rows for padded slots and nothing for phantom-only pairs", () => {
    const round1 = generatePlacementRound1(ids(10));
    const koRound = generatePlacementRoundPairings(round1, 1);
    // 2 real games + 6 byes, phantom-vs-phantom pairs produce no rows.
    expect(koRound.matches.filter((m) => m.blackPlayerId === null)).toHaveLength(6);
    expect(koRound.matches.filter((m) => m.blackPlayerId !== null)).toHaveLength(2);
    // Slot numbers stay in the padded pair-index namespace (no collisions).
    const slots = koRound.matches.map((m) => m.slotNumber);
    expect(new Set(slots).size).toBe(slots.length);
    expect(Math.max(...slots)).toBeLessThanOrEqual(8);
  });

  it("supports multi-game matches", () => {
    const round1 = generatePlacementRound1(ids(2));
    const koRound = generatePlacementRoundPairings(round1, 2);
    expect(koRound.matches).toHaveLength(2);
    expect(koRound.matches[0].whitePlayerId).toBe("p1");
    expect(koRound.matches[1].whitePlayerId).toBe("p2");
  });
});

// ─── i18n contract ──────────────────────────────────────

describe("PLACEMENT_ERROR_KEYS", () => {
  /**
   * Every `PlacementBracketError` carries a `messageKey` in the `common`
   * namespace, which an API route renders with `t(...)`. A key that does not
   * exist in the bundles renders as the raw key ("placementBracketTooFewPlayers")
   * in the arbiter's UI — so the mapping and the bundles must agree.
   *
   * de + en are the hand-authored source bundles; the other 29 locales are held
   * at key parity with en by src/i18n/__tests__/translations.test.ts.
   */
  const bundles = {
    de: JSON.parse(
      readFileSync(join(__dirname, "..", "..", "..", "..", "messages", "de.json"), "utf-8"),
    ),
    en: JSON.parse(
      readFileSync(join(__dirname, "..", "..", "..", "..", "messages", "en.json"), "utf-8"),
    ),
  } as Record<string, { common: Record<string, string> }>;

  it("maps every error code to a distinct key", () => {
    const keys = Object.values(PLACEMENT_ERROR_KEYS);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(8);
  });

  for (const [locale, bundle] of Object.entries(bundles)) {
    it(`every key exists in messages/${locale}.json under common`, () => {
      const missing = Object.values(PLACEMENT_ERROR_KEYS).filter(
        (key) => typeof bundle.common[key] !== "string" || bundle.common[key].trim() === "",
      );
      expect(missing).toEqual([]);
    });
  }
});
