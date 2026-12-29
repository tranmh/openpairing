import { describe, it, expect } from "vitest";
import { planDoubleElimRounds, planGrandFinalAdvancement, type PrevDoubleElimRound } from "../round-dispatch";
import { advanceDoubleElimination, createGrandFinalSlots } from "../advancement";
import { generateKoRoundPairings } from "../bracket";
import type { KoMatchResult } from "../types";
import { ids, mulberry32, simulateArbiterDoubleElim } from "./helpers/de-arbiter-sim";

/**
 * A06 — double-elimination dispatch worked out by hand: the loser-bracket
 * drop-in order, the walkover of a withdrawn player, the grand-final matrix.
 */

const m = (slot: number, a: string, b: string, aScore: number, bScore: number): KoMatchResult => ({
  slotNumber: slot,
  playerAId: a,
  playerBId: b,
  playerAScore: aScore,
  playerBScore: bScore,
});
const W = (roundIndex: number, matchResults: KoMatchResult[], byeSlots: PrevDoubleElimRound["byeSlots"] = []): PrevDoubleElimRound => ({
  bracketType: "WINNER",
  roundIndex,
  matchResults,
  byeSlots,
});
const L = (roundIndex: number, matchResults: KoMatchResult[], byeSlots: PrevDoubleElimRound["byeSlots"] = []): PrevDoubleElimRound => ({
  bracketType: "LOSER",
  roundIndex,
  matchResults,
  byeSlots,
});
const slotIds = (out: ReturnType<typeof planDoubleElimRounds>, type: string) =>
  out.rounds.find((r) => r.bracketType === type)?.slots.map((s) => s.playerId) ?? null;
const pairsOf = (out: ReturnType<typeof planDoubleElimRounds>, type: string) => {
  const r = out.rounds.find((x) => x.bracketType === type);
  if (!r) return null;
  return generateKoRoundPairings(r.slots, 1).matches.map((g) => [g.whitePlayerId, g.blackPlayerId]);
};

// 8 players, favourites win. Opening round (bracket order 1-8, 4-5, 2-7, 3-6):
const WB0_8 = W(0, [m(1, "p1", "p8", 1, 0), m(2, "p4", "p5", 1, 0), m(3, "p2", "p7", 1, 0), m(4, "p3", "p6", 1, 0)]);
const WB1_8 = W(1, [m(1, "p1", "p4", 1, 0), m(2, "p2", "p3", 1, 0)]);
const LB0_8 = L(0, [m(1, "p8", "p5", 0, 1), m(2, "p7", "p6", 0, 1)]);

describe("loser-bracket drop-in order, 8 players worked out by hand", () => {
  it("the first loser round pairs the opening losers in winner-bracket slot order: 8-5, 7-6", () => {
    const out = planDoubleElimRounds(WB0_8, null);
    expect(pairsOf(out, "LOSER")).toEqual([
      ["p8", "p5"],
      ["p7", "p6"],
    ]);
    expect(slotIds(out, "WINNER")).toEqual(["p1", "p4", "p2", "p3"]);
  });

  it("the second loser round crosses over: survivor of slots 1/2 meets the loser of the lower semi-final", () => {
    // p5 lost to p4 in the opening round; p4 lost the upper semi. The cross-over
    // (droppers reversed) makes p5 meet p3, p6 meet p4 — no rematch of round 1 for p5.
    const out = planDoubleElimRounds(WB1_8, LB0_8);
    expect(pairsOf(out, "LOSER")).toEqual([
      ["p5", "p3"],
      ["p6", "p4"],
    ]);
    expect(slotIds(out, "WINNER")).toEqual(["p1", "p2"]);
    expect(out.eliminated.sort()).toEqual(["p7", "p8"]);
  });

  it("the winner-bracket final's loser waits: the two loser-bracket survivors play each other first (standard bracket, D4 Q2)", () => {
    const out = planDoubleElimRounds(W(2, [m(1, "p1", "p2", 1, 0)]), L(1, [m(1, "p5", "p3", 0, 1), m(2, "p6", "p4", 0, 1)]));
    expect(out.rounds.map((r) => r.bracketType)).toEqual(["LOSER"]);
    expect(pairsOf(out, "LOSER")).toEqual([
      ["p3", "p4"],
      ["p2", null],
    ]);
  });

  it("then the waiting winner-bracket final's loser plays the last loser-bracket survivor (the loser-bracket final)", () => {
    // Loser round 2: p3 beat p4, p2 waited (a bye row, no loser-bracket game yet).
    const out = planDoubleElimRounds(
      W(2, [m(1, "p1", "p2", 1, 0)]),
      L(2, [m(1, "p3", "p4", 1, 0)], [{ slotNumber: 3, playerId: "p2" }]),
      { loserBracketPlayers: new Set(["p3", "p4", "p5", "p6", "p7", "p8"]) },
    );
    expect(pairsOf(out, "LOSER")).toEqual([["p3", "p2"]]);
    expect(out.eliminated).toEqual(["p4"]);
  });

  it("an odd loser field gives the bye to the player without one, not to the one who had it", () => {
    const out = planDoubleElimRounds(W(2, [m(1, "p1", "p2", 1, 0)]), L(1, [m(1, "p5", "p3", 0, 1), m(2, "p6", "p4", 0, 1)]), {
      loserByeCounts: new Map([["p4", 1]]),
    });
    const pairs = pairsOf(out, "LOSER")!;
    const bye = pairs.find((p) => p[1] === null)![0];
    expect(bye).not.toBe("p4");
    expect(pairs.flat().filter(Boolean).sort()).toEqual(["p2", "p3", "p4"]);
  });

  it("loser-bracket losers are eliminated, winner-bracket losers are not", () => {
    const out = planDoubleElimRounds(WB1_8, LB0_8);
    expect(out.eliminated).not.toContain("p3");
    expect(out.eliminated).not.toContain("p4");
  });
});

describe("no rematch of the opening round in the first cross-over loser round (powers of two)", () => {
  it.each([8, 16, 32])("%i players, random results", (n) => {
    for (let seed = 1; seed <= 5; seed++) {
      const rng = mulberry32(seed * 31 + n);
      const sim = simulateArbiterDoubleElim(ids(n), { mode: "SINGLE_FINAL", whiteWins: () => rng() < 0.5 });
      expect(sim.stuckReason).toBeNull();
      const opening = new Set(
        sim.rounds[0].games.filter((g) => g.b !== null).map((g) => [g.a, g.b!].sort().join("-")),
      );
      const crossOver = sim.rounds.find((r) => r.koBracketType === "LOSER" && r.koRoundIndex === 1)!;
      for (const g of crossOver.games) {
        if (g.b === null) continue;
        expect(opening.has([g.a, g.b].sort().join("-")), `seed ${seed}: ${g.a}-${g.b}`).toBe(false);
      }
    }
  });
});

describe("a withdrawn player in the winner bracket (walkover)", () => {
  // 8 players: semis p1>p4, p2>p3; loser round 0: p5>p8, p6>p7. p2 withdraws
  // before the winner-bracket final.
  it("the winner-bracket final is a walkover: p1 advances by a bye, p2 is not paired", () => {
    const out = planDoubleElimRounds(WB1_8, LB0_8, { withdrawn: new Set(["p2"]) });
    expect(pairsOf(out, "WINNER")).toEqual([["p1", null]]);
    expect(pairsOf(out, "LOSER")).toEqual([
      ["p5", "p3"],
      ["p6", "p4"],
    ]);
  });

  it("regression: the next generation never pairs a player against himself", () => {
    // Before the fix no winner round was made for the walkover, the next
    // generation read the semi-finals again and dropped p3 / p4 a second
    // time: the loser round read p3-p3 and p4-p4.
    const out = planDoubleElimRounds(WB1_8, L(1, [m(1, "p5", "p3", 0, 1), m(2, "p6", "p4", 0, 1)]), {
      withdrawn: new Set(["p2"]),
    });
    expect(pairsOf(out, "LOSER")).toEqual([["p3", "p4"]]);
    expect(out.rounds.map((r) => r.bracketType)).toEqual(["LOSER"]);
  });

  it("after the walkover round the winner-bracket champion sits idle until the loser bracket has its champion", () => {
    const walkover = W(2, [], [{ slotNumber: 1, playerId: "p1" }]);
    const out = planDoubleElimRounds(walkover, L(1, [m(1, "p5", "p3", 0, 1), m(2, "p6", "p4", 0, 1)]), {
      withdrawn: new Set(["p2"]),
    });
    expect(out.rounds.map((r) => r.bracketType)).toEqual(["LOSER"]);
    expect(pairsOf(out, "LOSER")).toEqual([["p3", "p4"]]);
    const gf = planDoubleElimRounds(walkover, L(2, [m(1, "p3", "p4", 1, 0)]), { withdrawn: new Set(["p2"]) });
    expect(gf.grandFinal).toBe(true);
    expect(gf.rounds[0].slots.map((s) => s.playerId)).toEqual(["p1", "p3"]);
  });

  it("both winner-bracket finalists withdrawn: no winner round, the loser bracket plays on", () => {
    const out = planDoubleElimRounds(WB1_8, LB0_8, { withdrawn: new Set(["p1", "p2"]) });
    expect(out.rounds.map((r) => r.bracketType)).toEqual(["LOSER"]);
    expect(out.tournamentComplete).toBe(false);
    // And the next generation does not drop the semi-final losers again.
    const next = planDoubleElimRounds(WB1_8, L(1, [m(1, "p5", "p3", 0, 1), m(2, "p6", "p4", 0, 1)]), {
      withdrawn: new Set(["p1", "p2"]),
    });
    expect(pairsOf(next, "LOSER")).toEqual([["p3", "p4"]]);
    const end = planDoubleElimRounds(WB1_8, L(2, [m(1, "p3", "p4", 1, 0)]), { withdrawn: new Set(["p1", "p2"]) });
    expect(end.tournamentComplete).toBe(true);
    expect(end.rounds).toEqual([]);
  });

  it("a withdrawn quarter-final winner of 16: the bracket keeps its shape, the neighbour gets a bye", () => {
    const wb1 = W(1, [m(1, "p1", "p8", 1, 0), m(2, "p4", "p5", 1, 0), m(3, "p2", "p7", 1, 0), m(4, "p3", "p6", 1, 0)]);
    const lb0 = L(0, [m(1, "p16", "p9", 0, 1), m(2, "p13", "p12", 0, 1), m(3, "p15", "p10", 0, 1), m(4, "p14", "p11", 0, 1)]);
    const out = planDoubleElimRounds(wb1, lb0, { withdrawn: new Set(["p4"]) });
    expect(pairsOf(out, "WINNER")).toEqual([
      ["p1", null],
      ["p2", "p3"],
    ]);
  });

  it("a withdrawn loser-bracket survivor is left out; the field closes up", () => {
    const out = planDoubleElimRounds(WB1_8, LB0_8, { withdrawn: new Set(["p5"]) });
    const pairs = pairsOf(out, "LOSER")!;
    expect(pairs.flat()).not.toContain("p5");
    expect(pairs.flat().filter(Boolean).sort()).toEqual(["p3", "p4", "p6"]);
  });

  it("a withdrawn winner-bracket loser does not drop into the loser bracket", () => {
    const out = planDoubleElimRounds(WB1_8, LB0_8, { withdrawn: new Set(["p3"]) });
    expect(pairsOf(out, "LOSER")!.flat()).not.toContain("p3");
  });
});

describe("planDoubleElimRounds, small fields", () => {
  it("3 players: the bye seed meets the opening winner in the winner final; the loser waits in a bye row", () => {
    const out = planDoubleElimRounds(W(0, [m(2, "p2", "p3", 1, 0)], [{ slotNumber: 1, playerId: "p1" }]), null);
    expect(pairsOf(out, "WINNER")).toEqual([["p1", "p2"]]);
    expect(pairsOf(out, "LOSER")).toEqual([["p3", null]]);
  });

  it("3 players: winner-final loser meets the waiting player", () => {
    const out = planDoubleElimRounds(W(1, [m(1, "p1", "p2", 1, 0)]), L(0, [], [{ slotNumber: 1, playerId: "p3" }]));
    expect(out.rounds.map((r) => r.bracketType)).toEqual(["LOSER"]);
    expect(pairsOf(out, "LOSER")!.flat().sort()).toEqual(["p2", "p3"]);
  });

  it("3 players: the loser final decided, the grand final is the winner-bracket champion against it", () => {
    const out = planDoubleElimRounds(W(1, [m(1, "p1", "p2", 1, 0)]), L(1, [m(1, "p3", "p2", 0, 1)]));
    expect(out.grandFinal).toBe(true);
    expect(out.rounds[0].bracketType).toBe("GRAND_FINAL");
    expect(out.rounds[0].slots.map((s) => s.playerId)).toEqual(["p1", "p2"]);
    expect(out.eliminated).toEqual(["p3"]);
  });

  it("2 players: the loser waits, then the grand final is a rematch", () => {
    const first = planDoubleElimRounds(W(0, [m(1, "p1", "p2", 0, 1)]), null);
    expect(first.rounds.map((r) => r.bracketType)).toEqual(["LOSER"]);
    expect(pairsOf(first, "LOSER")).toEqual([["p1", null]]);
    const gf = planDoubleElimRounds(W(0, [m(1, "p1", "p2", 0, 1)]), L(0, [], [{ slotNumber: 1, playerId: "p1" }]));
    expect(gf.grandFinal).toBe(true);
    expect(gf.rounds[0].slots.map((s) => s.playerId)).toEqual(["p2", "p1"]);
  });

  it("a tied winner match and a tied loser match are both reported, nobody advances silently", () => {
    const out = planDoubleElimRounds(
      W(1, [m(1, "p1", "p4", 1, 1), m(2, "p2", "p3", 2, 0)]),
      L(0, [m(1, "p8", "p5", 1.5, 1.5), m(2, "p7", "p6", 0, 2)]),
    );
    expect(out.winnerTiedMatches.map((x) => x.slotNumber)).toEqual([1]);
    expect(out.loserTiedMatches.map((x) => x.slotNumber)).toEqual([1]);
  });

  it("the bracket types are checked", () => {
    expect(() => planDoubleElimRounds(W(0, []), W(0, []) as never)).toThrow(/LOSER/);
  });
});

describe("planGrandFinalAdvancement — the decision matrix", () => {
  const MODES = ["SINGLE_FINAL", "BRACKET_RESET"] as const;
  it.each(MODES)("%s: the winner-bracket champion wins GF1 — champion, no reset", (mode) => {
    const r = planGrandFinalAdvancement(m(1, "wb", "lb", 1, 0), "wb", "lb", mode);
    expect(r).toMatchObject({ tournamentComplete: true, championId: "wb", runnerUpId: "lb", resetRound: null, tiedMatch: null });
  });

  it.each(MODES)("%s: the winner-bracket champion wins GF1 as black", (mode) => {
    const r = planGrandFinalAdvancement(m(1, "lb", "wb", 0, 1), "wb", "lb", mode);
    expect(r).toMatchObject({ tournamentComplete: true, championId: "wb", runnerUpId: "lb", resetRound: null });
  });

  it("SINGLE_FINAL: the loser-bracket champion wins GF1 — champion at once", () => {
    const r = planGrandFinalAdvancement(m(1, "wb", "lb", 0, 1), "wb", "lb", "SINGLE_FINAL");
    expect(r).toMatchObject({ tournamentComplete: true, championId: "lb", runnerUpId: "wb", resetRound: null });
  });

  it.each([
    ["as black", m(1, "wb", "lb", 0, 1)],
    ["as white", m(1, "lb", "wb", 1, 0)],
    ["on aggregate of a mini-match", m(1, "wb", "lb", 0.5, 1.5)],
  ])("BRACKET_RESET: the loser-bracket champion wins GF1 %s — a reset, winner-bracket champion in slot 1", (_l, gf) => {
    const r = planGrandFinalAdvancement(gf, "wb", "lb", "BRACKET_RESET");
    expect(r.tournamentComplete).toBe(false);
    expect(r.championId).toBeNull();
    expect(r.runnerUpId).toBeNull();
    expect(r.resetRound).toEqual({
      bracketType: "GRAND_FINAL_RESET",
      roundIndex: 0,
      slots: [
        { slotNumber: 1, playerId: "wb", seed: 0 },
        { slotNumber: 2, playerId: "lb", seed: 0 },
      ],
    });
  });

  it.each(MODES)("%s: a level grand final is reported, not decided", (mode) => {
    const gf = m(1, "wb", "lb", 1, 1);
    const r = planGrandFinalAdvancement(gf, "wb", "lb", mode);
    expect(r).toEqual({ resetRound: null, tournamentComplete: false, championId: null, runnerUpId: null, tiedMatch: gf });
  });

  it("a level 0-0 grand final (both forfeited) is level too", () => {
    expect(planGrandFinalAdvancement(m(1, "wb", "lb", 0, 0), "wb", "lb", "SINGLE_FINAL").tiedMatch).not.toBeNull();
  });

  it.each([
    ["same id twice", "wb", "wb"],
    ["winner-bracket champion not in the pairing", "x", "lb"],
    ["loser-bracket champion not in the pairing", "wb", "x"],
  ])("refuses inconsistent input: %s", (_l, wb, lb) => {
    expect(() => planGrandFinalAdvancement(m(1, "wb", "lb", 1, 0), wb, lb, "BRACKET_RESET")).toThrow();
  });

  it("createGrandFinalSlots: winner-bracket champion in slot 1 (white of game 1)", () => {
    const slots = createGrandFinalSlots("wb", "lb");
    expect(generateKoRoundPairings(slots, 2).matches.map((g) => [g.whitePlayerId, g.blackPlayerId])).toEqual([
      ["wb", "lb"],
      ["lb", "wb"],
    ]);
  });
});

describe("advanceDoubleElimination (legacy step)", () => {
  it("first step: the winner-bracket losers form the loser bracket, nobody is eliminated", () => {
    const r = advanceDoubleElimination(WB0_8.matchResults, []);
    expect(r.eliminated).toEqual([]);
    expect(r.nextLoserSlots.map((s) => s.playerId)).toEqual(["p8", "p5", "p7", "p6"]);
    expect(r.nextWinnerSlots.map((s) => s.playerId)).toEqual(["p1", "p4", "p2", "p3"]);
    expect(r.grandFinal).toBe(false);
  });

  it("with a loser round: its losers are eliminated, droppers interleaved in reverse", () => {
    const r = advanceDoubleElimination(WB1_8.matchResults, LB0_8.matchResults);
    expect(r.eliminated).toEqual(["p8", "p7"]);
    expect(r.nextLoserSlots.map((s) => s.playerId)).toEqual(["p5", "p3", "p6", "p4"]);
  });

});
