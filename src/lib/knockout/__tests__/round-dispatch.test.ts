import { describe, it, expect } from "vitest";
import { planDoubleElimRounds } from "../round-dispatch";
import type { PrevDoubleElimRound } from "../round-dispatch";
import type { KoMatchResult } from "../types";

const result = (
  slot: number,
  white: string,
  black: string,
  whiteScore: number,
  blackScore: number,
): KoMatchResult => ({
  slotNumber: slot,
  playerAId: white,
  playerBId: black,
  playerAScore: whiteScore,
  playerBScore: blackScore,
});

describe("planDoubleElimRounds — 8-player flow", () => {
  // 8 players: p1..p8 with standard bracket seeding 1v8, 4v5, 2v7, 3v6.
  // After W-R1: winners p1,p4,p2,p3 → losers p8,p5,p7,p6.

  it("after W-R1 with no loser bracket yet → creates W-R2 + L-R1", () => {
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 0,
      matchResults: [
        result(1, "p1", "p8", 1, 0),
        result(2, "p4", "p5", 1, 0),
        result(3, "p2", "p7", 1, 0),
        result(4, "p3", "p6", 1, 0),
      ],
      byeSlots: [],
    };

    const out = planDoubleElimRounds(prevWinner, null);
    expect(out.tournamentComplete).toBe(false);
    expect(out.grandFinal).toBe(false);
    expect(out.rounds).toHaveLength(2);

    const winner = out.rounds.find((r) => r.bracketType === "WINNER")!;
    const loser = out.rounds.find((r) => r.bracketType === "LOSER")!;
    expect(winner.roundIndex).toBe(1);
    expect(loser.roundIndex).toBe(0);
    expect(winner.slots).toHaveLength(4);
    expect(loser.slots).toHaveLength(4);
    expect(winner.slots.map((s) => s.playerId)).toEqual(["p1", "p4", "p2", "p3"]);
    expect(loser.slots.map((s) => s.playerId).sort()).toEqual(["p5", "p6", "p7", "p8"]);
  });

  it("after W-R2 + L-R1 → creates W-R3 + L-R2 (alternating drops)", () => {
    // W-R2: p1>p4, p2>p3 → winners [p1, p2], losers [p4, p3]
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 1,
      matchResults: [result(1, "p1", "p4", 1, 0), result(2, "p2", "p3", 1, 0)],
      byeSlots: [],
    };
    // L-R1 from earlier: e.g. p5>p8, p6>p7 → loser-winners [p5, p6]
    const prevLoser: PrevDoubleElimRound = {
      bracketType: "LOSER",
      roundIndex: 0,
      matchResults: [result(1, "p5", "p8", 1, 0), result(2, "p6", "p7", 1, 0)],
      byeSlots: [],
    };

    const out = planDoubleElimRounds(prevWinner, prevLoser);
    const winner = out.rounds.find((r) => r.bracketType === "WINNER")!;
    const loser = out.rounds.find((r) => r.bracketType === "LOSER")!;
    expect(winner.slots.map((s) => s.playerId)).toEqual(["p1", "p2"]);
    // Loser bracket: p5, p6 face fresh drops p4, p3 (reversed to avoid rematches).
    const loserIds = loser.slots.map((s) => s.playerId);
    expect(new Set(loserIds)).toEqual(new Set(["p5", "p6", "p4", "p3"]));
  });

  it("grand final fires when winner-bracket champion sits idle while loser-bracket plays its final", () => {
    // Scenario: W-bracket already has 1 champion (p1) — no more match results to feed
    // for that side. L-bracket plays its final between p3 and p5; p3 wins → 1 in each.
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 2,
      matchResults: [],
      byeSlots: [{ slotNumber: 1, playerId: "p1" }],
    };
    const prevLoser: PrevDoubleElimRound = {
      bracketType: "LOSER",
      roundIndex: 2,
      matchResults: [result(1, "p3", "p5", 1, 0)],
      byeSlots: [],
    };

    const out = planDoubleElimRounds(prevWinner, prevLoser);
    expect(out.grandFinal).toBe(true);
    expect(out.tournamentComplete).toBe(false);
    expect(out.rounds).toHaveLength(1);
    expect(out.rounds[0].bracketType).toBe("GRAND_FINAL");
    expect(out.rounds[0].slots).toHaveLength(2);
    const ids = out.rounds[0].slots.map((s) => s.playerId);
    expect(ids).toContain("p1");
    expect(ids).toContain("p3");
  });

  it("lone dropped loser → bye-carrying LOSER round (not tournamentComplete)", () => {
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 0,
      matchResults: [result(1, "p1", "p2", 1, 0)],
      byeSlots: [],
    };

    const out = planDoubleElimRounds(prevWinner, null);
    // Single match → 1 winner, 1 dropped → loser bracket gets seeded with one
    // player. Real "tournament complete" only fires when next-loser is empty.
    // The lone dropper must be carried in a bye-padded LOSER round — the
    // dispatcher is stateless, so leaving them out of the round's pairing
    // rows would erase them from the bracket (Bug 2).
    expect(out.tournamentComplete).toBe(false);
    const loser = out.rounds.find((r) => r.bracketType === "LOSER");
    expect(loser).toBeDefined();
    expect(loser!.slots.map((s) => s.playerId)).toEqual(["p2", null]);
  });

  it("byes pass through to next winner-bracket slots without dropping to loser", () => {
    // 5-player bracket: p5 has no opponent in W-R1 so they auto-advance.
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 0,
      matchResults: [
        result(1, "p1", "p4", 1, 0),
        result(2, "p2", "p3", 1, 0),
      ],
      byeSlots: [{ slotNumber: 3, playerId: "p5" }],
    };

    const out = planDoubleElimRounds(prevWinner, null);
    const winner = out.rounds.find((r) => r.bracketType === "WINNER")!;
    expect(winner.slots.map((s) => s.playerId)).toContain("p5");
    // Loser bracket should NOT include p5 — they didn't lose.
    const loser = out.rounds.find((r) => r.bracketType === "LOSER");
    if (loser) {
      expect(loser.slots.map((s) => s.playerId)).not.toContain("p5");
    }
  });

  it("rejects mismatched bracket type for prevWinner", () => {
    expect(() =>
      planDoubleElimRounds(
        {
          bracketType: "LOSER" as never,
          roundIndex: 0,
          matchResults: [],
          byeSlots: [],
        },
        null,
      ),
    ).toThrow();
  });

  it("surfaces tied W-bracket matches so the route can cascade into a tiebreak", () => {
    // 4 players, both W-R1 matches end 1-1 (per-player aggregate). Without
    // tiebreak surfacing the dispatcher would silently drop both pairs of
    // tied players and produce an empty W-R2 + half-empty L-R1.
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 0,
      matchResults: [
        result(1, "p1", "p4", 1, 1), // tied
        result(2, "p2", "p3", 1, 1), // tied
      ],
      byeSlots: [],
    };

    const out = planDoubleElimRounds(prevWinner, null);
    // Route can react: ask the policy for the next stage and create a
    // tiebreak sub-round, OR 400 with a manual-resolve hint. Either way,
    // tiedMatches must be visible.
    expect(out.winnerTiedMatches).toBeDefined();
    expect(out.winnerTiedMatches!.map((m) => m.slotNumber).sort()).toEqual([
      1, 2,
    ]);
  });

  it("surfaces tied L-bracket matches as well", () => {
    // L-bracket can also tie; same handling.
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 1,
      matchResults: [result(1, "p1", "p2", 1, 0)],
      byeSlots: [],
    };
    const prevLoser: PrevDoubleElimRound = {
      bracketType: "LOSER",
      roundIndex: 0,
      matchResults: [result(1, "p3", "p4", 0.5, 0.5)], // tied
      byeSlots: [],
    };

    const out = planDoubleElimRounds(prevWinner, prevLoser);
    expect(out.loserTiedMatches).toBeDefined();
    expect(out.loserTiedMatches!.map((m) => m.slotNumber)).toEqual([1]);
  });
});

describe("planDoubleElimRounds — a grand-final participant withdrew (F-A7)", () => {
  // The winner-bracket champion p1 sits idle; the loser-bracket final p3 v p5 is played.
  const idleChampion: PrevDoubleElimRound = {
    bracketType: "WINNER",
    roundIndex: 2,
    matchResults: [],
    byeSlots: [{ slotNumber: 1, playerId: "p1" }],
  };
  const loserFinal: PrevDoubleElimRound = {
    bracketType: "LOSER",
    roundIndex: 2,
    matchResults: [result(1, "p3", "p5", 1, 0)],
    byeSlots: [],
  };

  it.each([
    ["the winner-bracket champion", ["p1"]],
    ["the loser-bracket champion", ["p3"]],
    ["both", ["p1", "p3"]],
  ])("%s withdrawn: no grand final, the bracket is decided", (_label, ids) => {
    const out = planDoubleElimRounds(idleChampion, loserFinal, { withdrawn: new Set(ids) });
    expect(out.grandFinal).toBe(false);
    expect(out.tournamentComplete).toBe(true);
    expect(out.rounds).toEqual([]);
  });

  it("a withdrawn player already out of the loser bracket does not stop the grand final", () => {
    const out = planDoubleElimRounds(idleChampion, loserFinal, { withdrawn: new Set(["p5"]) });
    expect(out.grandFinal).toBe(true);
    expect(out.rounds[0].slots.map((s) => s.playerId).sort()).toEqual(["p1", "p3"]);
  });

  it("the winner-bracket champion withdrawn while the loser bracket still plays: the loser bracket goes on", () => {
    const loserSemi: PrevDoubleElimRound = {
      bracketType: "LOSER",
      roundIndex: 1,
      matchResults: [result(1, "p3", "p5", 1, 0), result(2, "p4", "p6", 1, 0)],
      byeSlots: [],
    };
    const out = planDoubleElimRounds(idleChampion, loserSemi, { withdrawn: new Set(["p1"]) });
    expect(out.tournamentComplete).toBe(false);
    expect(out.grandFinal).toBe(false);
    expect(out.rounds.map((r) => r.bracketType)).toEqual(["LOSER"]);
    expect(out.rounds[0].slots.map((s) => s.playerId).sort()).toEqual(["p3", "p4"]);
  });
});
