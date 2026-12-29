import { describe, expect, test } from "vitest";
import { resolveTiedResults } from "../manual-resolutions";
import {
  planDoubleElimRounds,
  planGrandFinalAdvancement,
  type PrevDoubleElimRound,
} from "../round-dispatch";
import type { KoMatchResult } from "../types";
import {
  simulateDoubleElim,
  expectTwoLossElimination,
  type SimBracketType,
} from "./helpers/double-elim-sim";

/**
 * Regression tests: DOUBLE_ELIMINATION must honor arbiter-stored manual
 * resolutions (`Round.koManualResolutions`) when aggregating tied matches.
 * Previously the DE dispatch never consulted them, so a tied match under
 * the MANUAL tiebreak policy 400-looped forever (resolution stored via
 * /resolve-tied-match, next generate re-aggregated the same tie).
 */

function win(slotNumber: number, a: string, b: string): KoMatchResult {
  return {
    slotNumber,
    playerAId: a,
    playerBId: b,
    playerAScore: 1,
    playerBScore: 0,
  };
}

function tied(slotNumber: number, a: string, b: string): KoMatchResult {
  return {
    slotNumber,
    playerAId: a,
    playerBId: b,
    playerAScore: 0.5,
    playerBScore: 0.5,
  };
}

// ─── resolveTiedResults (pure aggregation helper) ─────────

describe("resolveTiedResults", () => {
  test("converts a tied match into a decisive win for the resolved player A", () => {
    const out = resolveTiedResults(
      [tied(1, "pA", "pB")],
      [{ slotNumber: 1, winnerId: "pA" }],
    );
    expect(out[0].playerAScore).toBeGreaterThan(out[0].playerBScore);
    expect(out[0].slotNumber).toBe(1);
  });

  test("converts a tied match into a decisive win for the resolved player B", () => {
    const out = resolveTiedResults(
      [tied(1, "pA", "pB")],
      [{ slotNumber: 1, winnerId: "pB" }],
    );
    expect(out[0].playerBScore).toBeGreaterThan(out[0].playerAScore);
  });

  test("only touches the resolved slot; other ties stay tied (400 path preserved)", () => {
    const out = resolveTiedResults(
      [tied(1, "pA", "pB"), tied(2, "pC", "pD")],
      [{ slotNumber: 2, winnerId: "pD" }],
    );
    expect(out[0].playerAScore).toBe(out[0].playerBScore);
    expect(out[1].playerBScore).toBeGreaterThan(out[1].playerAScore);
  });

  test("leaves decisive matches untouched even when a resolution names their slot", () => {
    const out = resolveTiedResults(
      [win(1, "pA", "pB")],
      [{ slotNumber: 1, winnerId: "pB" }],
    );
    expect(out[0]).toEqual(win(1, "pA", "pB"));
  });

  test("ignores a resolution whose winner is not in the match (defensive)", () => {
    const out = resolveTiedResults(
      [tied(1, "pA", "pB")],
      [{ slotNumber: 1, winnerId: "somebody-else" }],
    );
    expect(out[0].playerAScore).toBe(out[0].playerBScore);
  });

  test("null / malformed raw input is a no-op", () => {
    const results = [tied(1, "pA", "pB")];
    expect(resolveTiedResults(results, null)).toEqual(results);
    expect(resolveTiedResults(results, "garbage")).toEqual(results);
    expect(resolveTiedResults(results, [{ nope: true }])).toEqual(results);
  });
});

// ─── planDoubleElimRounds with resolved ties ──────────────

describe("planDoubleElimRounds + manual resolutions", () => {
  test("(a) WB tie with stored resolution: resolved winner advances, resolved loser drops to LB", () => {
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 0,
      matchResults: resolveTiedResults(
        [win(1, "p1", "p2"), tied(2, "p3", "p4")],
        [{ slotNumber: 2, winnerId: "p4" }],
      ),
      byeSlots: [],
    };

    const dispatch = planDoubleElimRounds(prevWinner, null);

    expect(dispatch.winnerTiedMatches).toEqual([]);
    const wb = dispatch.rounds.find((r) => r.bracketType === "WINNER");
    expect(wb).toBeDefined();
    expect(wb!.slots.map((s) => s.playerId)).toEqual(["p1", "p4"]);

    const lb = dispatch.rounds.find((r) => r.bracketType === "LOSER");
    expect(lb).toBeDefined();
    // The resolved LOSER (p3) must drop to the loser bracket, not vanish.
    expect(new Set(lb!.slots.map((s) => s.playerId))).toEqual(
      new Set(["p2", "p3"]),
    );
  });

  test("(b) LB tie with stored resolution: resolved winner survives, resolved loser eliminated", () => {
    // WB final decided (p1 beat p4); the LB match p2 vs p3 tied and the
    // arbiter picked p3.
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 1,
      matchResults: [win(1, "p1", "p4")],
      byeSlots: [],
    };
    const prevLoser: PrevDoubleElimRound = {
      bracketType: "LOSER",
      roundIndex: 0,
      matchResults: resolveTiedResults(
        [tied(1, "p2", "p3")],
        [{ slotNumber: 1, winnerId: "p3" }],
      ),
      byeSlots: [],
    };

    const dispatch = planDoubleElimRounds(prevWinner, prevLoser);

    expect(dispatch.loserTiedMatches).toEqual([]);
    expect(dispatch.eliminated).toEqual(["p2"]);
    const lb = dispatch.rounds.find((r) => r.bracketType === "LOSER");
    expect(lb).toBeDefined();
    expect(new Set(lb!.slots.map((s) => s.playerId))).toEqual(
      new Set(["p3", "p4"]),
    );
  });

  test("(d) tie WITHOUT a stored resolution still surfaces as tied", () => {
    const prevWinner: PrevDoubleElimRound = {
      bracketType: "WINNER",
      roundIndex: 0,
      matchResults: resolveTiedResults(
        [win(1, "p1", "p2"), tied(2, "p3", "p4")],
        null,
      ),
      byeSlots: [],
    };

    const dispatch = planDoubleElimRounds(prevWinner, null);
    expect(dispatch.winnerTiedMatches).toHaveLength(1);
    expect(dispatch.winnerTiedMatches[0].slotNumber).toBe(2);
  });
});

// ─── Grand final / reset with resolved ties ───────────────

describe("planGrandFinalAdvancement + manual resolutions", () => {
  test("(c) tied GF with resolution completes under SINGLE_FINAL", () => {
    const gf = resolveTiedResults(
      [tied(1, "wb", "lb")],
      [{ slotNumber: 1, winnerId: "lb" }],
    )[0];

    const advance = planGrandFinalAdvancement(gf, "wb", "lb", "SINGLE_FINAL");
    expect(advance.tiedMatch).toBeNull();
    expect(advance.tournamentComplete).toBe(true);
    expect(advance.championId).toBe("lb");
    expect(advance.runnerUpId).toBe("wb");
  });

  test("tied GF resolved to the WB player completes under BRACKET_RESET", () => {
    const gf = resolveTiedResults(
      [tied(1, "wb", "lb")],
      [{ slotNumber: 1, winnerId: "wb" }],
    )[0];

    const advance = planGrandFinalAdvancement(gf, "wb", "lb", "BRACKET_RESET");
    expect(advance.tournamentComplete).toBe(true);
    expect(advance.championId).toBe("wb");
  });

  test("tied GF resolved to the LB player schedules the reset under BRACKET_RESET", () => {
    const gf = resolveTiedResults(
      [tied(1, "wb", "lb")],
      [{ slotNumber: 1, winnerId: "lb" }],
    )[0];

    const advance = planGrandFinalAdvancement(gf, "wb", "lb", "BRACKET_RESET");
    expect(advance.tiedMatch).toBeNull();
    expect(advance.tournamentComplete).toBe(false);
    expect(advance.resetRound).not.toBeNull();
    expect(advance.resetRound!.bracketType).toBe("GRAND_FINAL_RESET");
  });
});

// ─── Full dispatch loop (simulated route) ─────────────────

describe("simulateDoubleElim + manual resolutions (deadlock regression)", () => {
  const ids = ["p1", "p2", "p3", "p4"];
  /** Lower player number wins every decisive game. */
  const favoritesWin = (a: string, b: string) =>
    Number(a.slice(1)) < Number(b.slice(1));
  const pairKey = (a: string, b: string) => [a, b].sort().join("|");

  test("WB tie without a resolver dead-ends (mirrors the 400 path)", () => {
    const sim = simulateDoubleElim(ids, favoritesWin, "SINGLE_FINAL", {
      drawIf: (w, b) => pairKey(w, b) === "p2|p3",
    });
    expect(sim.completed).toBe(false);
    expect(sim.stuckReason).toMatch(/koMatchTiedNeedsResolution/);
  });

  test("WB tie with a resolution advances the resolved winner, drops the loser to LB, and finishes", () => {
    const resolved: Array<{ slot: number; bracket: SimBracketType }> = [];
    const sim = simulateDoubleElim(ids, favoritesWin, "SINGLE_FINAL", {
      // p2 vs p3 draws in the WINNER bracket only.
      drawIf: (w, b, bracket) =>
        bracket === "WINNER" && pairKey(w, b) === "p2|p3",
      resolveTie: (match, bracket) => {
        resolved.push({ slot: match.slotNumber, bracket });
        // Arbiter picks the underdog p3.
        return match.playerAId === "p3" ? match.playerAId : match.playerBId;
      },
    });

    expect(sim.stuckReason).toBeNull();
    expect(sim.completed).toBe(true);
    expect(sim.championId).toBe("p1");
    expect(resolved).toEqual([{ slot: expect.any(Number), bracket: "WINNER" }]);

    // Resolved loser p2 must drop into the loser bracket, not vanish.
    const lbPlayers = new Set(
      sim.rounds
        .filter((r) => r.bracketType === "LOSER")
        .flatMap((r) =>
          r.rows.flatMap((row) => [row.whitePlayerId, row.blackPlayerId]),
        ),
    );
    expect(lbPlayers.has("p2")).toBe(true);

    // Two-loss conservation still holds (a manual resolution counts as the
    // resolved loser's bracket loss).
    expectTwoLossElimination(sim, ids);
  });

  test("LB tie with a resolution finishes the tournament", () => {
    const sim = simulateDoubleElim(ids, favoritesWin, "SINGLE_FINAL", {
      drawIf: (w, b, bracket) => bracket === "LOSER",
      resolveTie: (match) =>
        // Arbiter always picks the game-1 white player.
        match.playerAId,
    });
    expect(sim.stuckReason).toBeNull();
    expect(sim.completed).toBe(true);
    expect(sim.championId).toBe("p1");
    expectTwoLossElimination(sim, ids);
  });

  test("tied grand final with a resolution completes under SINGLE_FINAL", () => {
    const sim = simulateDoubleElim(ids, favoritesWin, "SINGLE_FINAL", {
      drawIf: (_w, _b, bracket) => bracket === "GRAND_FINAL",
      // Arbiter picks the LB finalist (p2).
      resolveTie: (match) =>
        match.playerAId === "p2" ? match.playerAId : match.playerBId,
    });
    expect(sim.stuckReason).toBeNull();
    expect(sim.completed).toBe(true);
    expect(sim.championId).toBe("p2");
    expect(sim.runnerUpId).toBe("p1");
  });

  test("tied grand final resolved to the LB player triggers the reset under BRACKET_RESET", () => {
    const sim = simulateDoubleElim(ids, favoritesWin, "BRACKET_RESET", {
      drawIf: (_w, _b, bracket) => bracket === "GRAND_FINAL",
      resolveTie: (match) =>
        match.playerAId === "p2" ? match.playerAId : match.playerBId,
    });
    expect(sim.stuckReason).toBeNull();
    expect(sim.completed).toBe(true);
    // Reset round was scheduled and played decisively: p1 beats p2.
    expect(
      sim.rounds.some((r) => r.bracketType === "GRAND_FINAL_RESET"),
    ).toBe(true);
    expect(sim.championId).toBe("p1");
  });

  test("tied reset round with a resolution crowns the resolved winner", () => {
    const sim = simulateDoubleElim(ids, favoritesWin, "BRACKET_RESET", {
      drawIf: (_w, _b, bracket) =>
        bracket === "GRAND_FINAL" || bracket === "GRAND_FINAL_RESET",
      // Arbiter always picks p2.
      resolveTie: (match) =>
        match.playerAId === "p2" ? match.playerAId : match.playerBId,
    });
    expect(sim.stuckReason).toBeNull();
    expect(sim.completed).toBe(true);
    expect(
      sim.rounds.some((r) => r.bracketType === "GRAND_FINAL_RESET"),
    ).toBe(true);
    expect(sim.championId).toBe("p2");
  });

  test("tied GF without a resolver dead-ends instead of silently deciding", () => {
    const sim = simulateDoubleElim(ids, favoritesWin, "SINGLE_FINAL", {
      drawIf: (_w, _b, bracket) => bracket === "GRAND_FINAL",
    });
    expect(sim.completed).toBe(false);
    expect(sim.stuckReason).toMatch(/koMatchTiedNeedsResolution/);
  });
});
