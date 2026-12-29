import { describe, it, expect } from "vitest";
import { buildBracketRanking, type BracketRound } from "../bracket-ranking";
import type { KoGrandFinalMode } from "../types";
import { ids, mulberry32, num, simulateArbiterDoubleElim, type ArbiterSimResult } from "./helpers/de-arbiter-sim";

/**
 * A06 — double elimination as the arbiter runs it, every field size 3..33,
 * both grand-final modes. Expectations come from the rules of double
 * elimination, not from the code's output:
 *
 * - out with the second loss (a lost grand final under SINGLE_FINAL, a lost
 *   reset); nobody is paired against themselves or twice in one round;
 * - once in the loser bracket, never back in the winner bracket;
 * - the winner bracket has ceil(log2 N) rounds;
 * - every decisive game is one loss: 2N - 2 games, one more with a reset;
 * - the reset is played only under BRACKET_RESET and only when the
 *   loser-bracket champion won the grand final;
 * - an odd loser-bracket field gives its bye to a player with the fewest
 *   loser-bracket byes (FINDING-06); a dropper waits (a bye row) while the
 *   loser bracket has more survivors than droppers (the standard bracket);
 * - the ranking: the players still in share rank 1, the later the
 *   elimination the better (competition ranking, same round = same rank).
 */

type Pattern = "favourites" | "upsets" | "random";

function whiteWinsFor(pattern: Pattern, n: number, mode: KoGrandFinalMode) {
  if (pattern === "favourites") return (w: string, b: string) => num(w) < num(b);
  if (pattern === "upsets") return (w: string, b: string) => num(w) > num(b);
  const rng = mulberry32(n * 1009 + (mode === "BRACKET_RESET" ? 7 : 3));
  return () => rng() < 0.5;
}

const players = (r: BracketRound) => r.games.flatMap((g) => (g.b === null ? [g.a] : [g.a, g.b]));

/** When each player went out by the rules (round number), from the games alone. */
function eliminationTimes(rounds: readonly BracketRound[], mode: KoGrandFinalMode): Map<string, number> {
  const losses = new Map<string, number>();
  const out = new Map<string, number>();
  for (const r of rounds) {
    for (const g of r.games) {
      if (g.b === null) continue;
      const loser = g.aScore > g.bScore ? g.b : g.a;
      const n = (losses.get(loser) ?? 0) + 1;
      losses.set(loser, n);
      if (n >= 2) out.set(loser, r.roundNumber);
      else if (r.koBracketType === "GRAND_FINAL") {
        if (mode === "SINGLE_FINAL") out.set(loser, r.roundNumber);
      } else if (r.koBracketType === "GRAND_FINAL_RESET") out.set(loser, r.roundNumber);
    }
  }
  return out;
}

/** The rule's ranking: still in = rank 1; else 1 + everybody out later or still in. */
function expectedRanks(all: string[], out: Map<string, number>): Map<string, number> {
  const ranks = new Map<string, number>();
  for (const id of all) {
    const t = out.get(id);
    if (t === undefined) ranks.set(id, 1);
    else ranks.set(id, 1 + all.filter((o) => out.get(o) === undefined || out.get(o)! > t).length);
  }
  return ranks;
}

function rankMap(rounds: readonly BracketRound[], mode: KoGrandFinalMode, withdrawn?: ReadonlySet<string>) {
  return new Map(
    buildBracketRanking({ rounds, koTotalRounds: null, doubleElimination: true, grandFinalMode: mode, withdrawn }).map((e) => [
      e.playerId,
      e.rank,
    ]),
  );
}

function expectStructure(sim: ArbiterSimResult, n: number) {
  const seenInLoser = new Set<string>();
  for (const r of sim.rounds) {
    const ps = players(r);
    expect(new Set(ps).size, `round ${r.roundNumber}: a player twice`).toBe(ps.length);
    for (const g of r.games) expect(g.a).not.toBe(g.b);
    if (r.koBracketType === "WINNER") {
      for (const p of ps) expect(seenInLoser.has(p), `${p} back in the winner bracket`).toBe(false);
    }
    if (r.koBracketType === "LOSER") for (const p of ps) seenInLoser.add(p);
  }
  const winnerIndices = new Set(sim.rounds.filter((r) => r.koBracketType === "WINNER").map((r) => r.koRoundIndex));
  expect(winnerIndices.size).toBe(Math.ceil(Math.log2(n)));
}

const SIZES = Array.from({ length: 31 }, (_, i) => i + 3);
const MODES: KoGrandFinalMode[] = ["SINGLE_FINAL", "BRACKET_RESET"];
const PATTERNS: Pattern[] = ["favourites", "upsets", "random"];
const GRID = SIZES.flatMap((n) => MODES.flatMap((mode) => PATTERNS.map((pattern) => [n, mode, pattern] as const)));

describe("double elimination 3..33 entrants, both grand-final modes", () => {
  it.each(GRID)("%i entrants, %s, %s results", (n, mode, pattern) => {
    const all = ids(n);
    const mismatches: string[] = [];
    const sim = simulateArbiterDoubleElim(all, {
      mode,
      whiteWins: whiteWinsFor(pattern, n, mode),
      onRound: (rounds) => {
        // The standings after every completed round follow the rule.
        const got = rankMap(rounds, mode);
        const want = expectedRanks(all, eliminationTimes(rounds, mode));
        for (const id of all) {
          if (got.get(id) !== want.get(id)) {
            mismatches.push(`after round ${rounds.length}: ${id} ranked ${got.get(id)}, rule ${want.get(id)}`);
          }
        }
      },
    });
    expect(sim.stuckReason).toBeNull();
    expect(sim.end === "grandFinal" || sim.end === "reset").toBe(true);
    expectStructure(sim, n);

    const reset = sim.rounds.some((r) => r.koBracketType === "GRAND_FINAL_RESET");
    const games = sim.rounds.reduce((s, r) => s + r.games.filter((g) => g.b !== null).length, 0);
    expect(games).toBe(2 * n - 2 + (reset ? 1 : 0));

    // The reset only under BRACKET_RESET after the loser-bracket champion won GF1.
    const gf = sim.rounds.find((r) => r.koBracketType === "GRAND_FINAL")!.games[0];
    const gfWinner = gf.aScore > gf.bScore ? gf.a : gf.b;
    const gfWinnerLossesBefore = sim.rounds
      .filter((r) => r.koBracketType === "WINNER" || r.koBracketType === "LOSER")
      .flatMap((r) => r.games)
      .filter((g) => g.b !== null && (g.a === gfWinner || g.b === gfWinner))
      .filter((g) => (g.a === gfWinner ? g.bScore > g.aScore : g.aScore > g.bScore)).length;
    expect(reset).toBe(mode === "BRACKET_RESET" && gfWinnerLossesBefore === 1);

    // Losses: everybody out has two, except a grand-final / reset loser.
    for (const id of all) {
      const l = sim.losses.get(id)!;
      if (id === sim.championId) expect(l).toBeLessThanOrEqual(1);
      else if (id === sim.runnerUpId) expect([1, 2]).toContain(l);
      else expect(l, id).toBe(2);
    }
    if (pattern === "favourites") {
      expect([sim.championId, sim.runnerUpId, sim.end]).toEqual(["p1", "p2", "grandFinal"]);
    }
    if (pattern === "upsets") {
      expect([sim.championId, sim.runnerUpId, sim.end]).toEqual([`p${n}`, `p${n - 1}`, "grandFinal"]);
    }

    // Loser-bracket rests go to a survivor with the fewest so far. A dropper
    // in a bye row before their first loser-bracket game is waiting for an
    // opponent of their level (standard bracket, D4 Q2), not resting.
    const byes = new Map<string, number>();
    const played = new Set<string>();
    for (const r of sim.rounds.filter((x) => x.koBracketType === "LOSER")) {
      const rests = r.games.filter((g) => g.b === null && played.has(g.a));
      expect(rests.length, `round ${r.roundNumber}: at most one rest`).toBeLessThanOrEqual(1);
      const survivors = players(r).filter((p) => played.has(p));
      for (const bye of rests) {
        for (const p of survivors) expect(byes.get(bye.a) ?? 0, `round ${r.roundNumber}`).toBeLessThanOrEqual(byes.get(p) ?? 0);
        byes.set(bye.a, (byes.get(bye.a) ?? 0) + 1);
      }
      for (const g of r.games) if (g.b !== null) played.add(g.a).add(g.b);
    }

    // Final standings: champion alone first, runner-up alone second.
    const final = rankMap(sim.rounds, mode);
    expect(final.size).toBe(n);
    expect(final.get(sim.championId!)).toBe(1);
    expect(final.get(sim.runnerUpId!)).toBe(2);
    expect([...final.values()].filter((r) => r <= 2)).toHaveLength(2);
    expect(mismatches).toEqual([]);
  });
});

describe("double elimination: the top seed withdraws (favourites win every game)", () => {
  // p1 withdraws once winner round t is completed. By the rules p1 is not
  // paired again (walkover), p2 wins every game it plays, so p2 is the
  // champion; everybody else still goes out with exactly two losses.
  const CASES = SIZES.flatMap((n) => Array.from({ length: Math.ceil(Math.log2(n)) }, (_, t) => [n, t] as const));

  it.each(CASES)("%i entrants, p1 withdraws after winner round %i", (n, t) => {
    const all = ids(n);
    let withdrawRound = -1;
    // Withdraw after the t-th winner round (round numbers are only known while playing).
    const withdrawAfter = new Map<number, string[]>();
    const sim = simulateArbiterDoubleElim(all, {
      mode: "SINGLE_FINAL",
      whiteWins: (w, b) => num(w) < num(b),
      withdrawAfter,
      onRound: (rounds) => {
        const r = rounds[rounds.length - 1];
        if (withdrawRound === -1 && r.koBracketType === "WINNER" && r.koRoundIndex === t) {
          withdrawRound = r.roundNumber;
          // The simulator reads the map after onRound of the same round, so
          // the next generation sees p1 withdrawn.
          withdrawAfter.set(r.roundNumber, ["p1"]);
        }
      },
    });
    expect(sim.stuckReason).toBeNull();
    expect(withdrawRound).toBeGreaterThan(0);
    for (const r of sim.rounds.filter((x) => x.roundNumber > withdrawRound)) {
      expect(players(r), `round ${r.roundNumber}`).not.toContain("p1");
      for (const g of r.games) expect(g.a).not.toBe(g.b);
      const ps = players(r);
      expect(new Set(ps).size).toBe(ps.length);
    }
    for (const id of all) {
      const l = sim.losses.get(id)!;
      if (id === "p1") expect(l).toBe(0);
      else if (id === "p2") expect(l).toBeLessThanOrEqual(1);
      else expect(l, id).toBe(2);
    }
    const ranks = rankMap(sim.rounds, "SINGLE_FINAL", new Set(["p1"]));
    expect(ranks.get("p2")).toBe(1);
    expect([...ranks.values()].filter((r) => r === 1)).toHaveLength(1);
    expect(ranks.size).toBe(n);
  });
});
