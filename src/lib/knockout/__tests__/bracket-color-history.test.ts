import { describe, it, expect } from "vitest";
import {
  generateBracketFromPlayerIds,
  generateKoRoundPairings,
  buildOpponentHistory,
} from "../bracket";

// ─── Bug 6b — KO bracket color balance on rematches ─────
//
// When the same two players meet again later in the bracket (e.g., WB-final
// loser drops to LB and faces someone they've already played), color should
// be balanced based on their head-to-head history in this tournament — NOT
// purely by slot position. If their history is balanced or empty, the
// existing slot-based assignment applies (i.e., behavior is identical to
// the pre-fix implementation).
//
// Contract:
//   - Optional `opponentHistory` map, keyed by an unordered pair of player
//     IDs, recording how many WHITES each player has had against the other.
//   - For game 1 of a new match: white goes to the player who has played
//     MORE BLACKS so far against this specific opponent. Tie → slot-based.
//   - Within a single multi-game match, games still alternate exactly as
//     before, anchored to whichever side got game-1 white.

describe("generateKoRoundPairings — color balance on rematches (Bug 6b)", () => {
  // ─── Behavior unchanged when there's no history ─────
  describe("no prior history", () => {
    it("uses slot-based assignment when no history map is passed", () => {
      const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
      const round = generateKoRoundPairings(slots, 1);
      expect(round.matches[0].whitePlayerId).toBe("p1");
      expect(round.matches[0].blackPlayerId).toBe("p4");
      expect(round.matches[1].whitePlayerId).toBe("p2");
      expect(round.matches[1].blackPlayerId).toBe("p3");
    });

    it("uses slot-based assignment when history map is empty", () => {
      const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
      const round = generateKoRoundPairings(slots, 1, new Map());
      expect(round.matches[0].whitePlayerId).toBe("p1");
      expect(round.matches[0].blackPlayerId).toBe("p4");
      expect(round.matches[1].whitePlayerId).toBe("p2");
      expect(round.matches[1].blackPlayerId).toBe("p3");
    });

    it("uses slot-based assignment when history contains unrelated opponents", () => {
      // p1 has prior games against pX, not p4. Should still be slot-based.
      const history = buildOpponentHistory([
        { whitePlayerId: "p1", blackPlayerId: "pX" },
        { whitePlayerId: "p1", blackPlayerId: "pX" },
      ]);
      const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
      const round = generateKoRoundPairings(slots, 1, history);
      expect(round.matches[0].whitePlayerId).toBe("p1");
      expect(round.matches[0].blackPlayerId).toBe("p4");
    });

    it("multi-game match without history alternates as before", () => {
      const slots = generateBracketFromPlayerIds(["p1", "p2"]);
      const round = generateKoRoundPairings(slots, 2);
      expect(round.matches[0].whitePlayerId).toBe("p1");
      expect(round.matches[0].blackPlayerId).toBe("p2");
      expect(round.matches[1].whitePlayerId).toBe("p2");
      expect(round.matches[1].blackPlayerId).toBe("p1");
    });
  });

  // ─── One prior game ─────────────────────────────────
  describe("one prior game", () => {
    it("flips colors when slot-A had white last time", () => {
      // p1 had white vs p4 previously. In the rematch p1 should get BLACK.
      const history = buildOpponentHistory([
        { whitePlayerId: "p1", blackPlayerId: "p4" },
      ]);
      const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
      const round = generateKoRoundPairings(slots, 1, history);
      // Slot order would have given p1 white again — fix should flip it.
      expect(round.matches[0].whitePlayerId).toBe("p4");
      expect(round.matches[0].blackPlayerId).toBe("p1");
      // p2 vs p3 has no history — unchanged.
      expect(round.matches[1].whitePlayerId).toBe("p2");
      expect(round.matches[1].blackPlayerId).toBe("p3");
    });

    it("keeps colors when slot-A had black last time (slot-based already correct)", () => {
      // p4 had white vs p1 previously → p1 had BLACK once. In the rematch
      // p1 should get WHITE (the slot-based default also gives p1 white).
      const history = buildOpponentHistory([
        { whitePlayerId: "p4", blackPlayerId: "p1" },
      ]);
      const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
      const round = generateKoRoundPairings(slots, 1, history);
      expect(round.matches[0].whitePlayerId).toBe("p1");
      expect(round.matches[0].blackPlayerId).toBe("p4");
    });
  });

  // ─── Multiple prior games (unbalanced) ──────────────
  describe("multiple prior games — unbalanced", () => {
    it("gives black to the player with more whites (2 W, 1 B)", () => {
      // p1 has 2 whites + 1 black against p4 → next game p1 = BLACK.
      const history = buildOpponentHistory([
        { whitePlayerId: "p1", blackPlayerId: "p4" },
        { whitePlayerId: "p1", blackPlayerId: "p4" },
        { whitePlayerId: "p4", blackPlayerId: "p1" },
      ]);
      const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
      const round = generateKoRoundPairings(slots, 1, history);
      expect(round.matches[0].whitePlayerId).toBe("p4");
      expect(round.matches[0].blackPlayerId).toBe("p1");
    });

    it("gives white to the player with more blacks (1 W, 2 B)", () => {
      // p1 has 1 white + 2 blacks → next game p1 = WHITE.
      const history = buildOpponentHistory([
        { whitePlayerId: "p1", blackPlayerId: "p4" },
        { whitePlayerId: "p4", blackPlayerId: "p1" },
        { whitePlayerId: "p4", blackPlayerId: "p1" },
      ]);
      const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
      const round = generateKoRoundPairings(slots, 1, history);
      expect(round.matches[0].whitePlayerId).toBe("p1");
      expect(round.matches[0].blackPlayerId).toBe("p4");
    });
  });

  // ─── Balanced history → slot-based fallback ─────────
  describe("balanced history", () => {
    it("falls back to slot-based assignment when history is balanced (1 W, 1 B)", () => {
      const history = buildOpponentHistory([
        { whitePlayerId: "p1", blackPlayerId: "p4" },
        { whitePlayerId: "p4", blackPlayerId: "p1" },
      ]);
      const slots = generateBracketFromPlayerIds(["p1", "p2", "p3", "p4"]);
      const round = generateKoRoundPairings(slots, 1, history);
      // Balanced → slot-based: p1 (top seed) gets white.
      expect(round.matches[0].whitePlayerId).toBe("p1");
      expect(round.matches[0].blackPlayerId).toBe("p4");
    });
  });

  // ─── Multi-game match still alternates correctly ────
  describe("multi-game match with history", () => {
    it("anchors game 1 color via history, then alternates within the match", () => {
      // p1 had white vs p2 previously → p1 gets BLACK in game 1 of the rematch.
      // Game 2 then alternates back: p1 = WHITE.
      const history = buildOpponentHistory([
        { whitePlayerId: "p1", blackPlayerId: "p2" },
      ]);
      const slots = generateBracketFromPlayerIds(["p1", "p2"]);
      const round = generateKoRoundPairings(slots, 2, history);
      expect(round.matches).toHaveLength(2);
      expect(round.matches[0].whitePlayerId).toBe("p2");
      expect(round.matches[0].blackPlayerId).toBe("p1");
      expect(round.matches[1].whitePlayerId).toBe("p1");
      expect(round.matches[1].blackPlayerId).toBe("p2");
    });
  });

  // ─── Byes — no opponent, history can't apply ────────
  describe("byes", () => {
    it("ignores history for bye slots (null opponent)", () => {
      const history = buildOpponentHistory([
        { whitePlayerId: "p1", blackPlayerId: "p2" },
      ]);
      const slots = generateBracketFromPlayerIds(["p1", "p2", "p3"]);
      const round = generateKoRoundPairings(slots, 1, history);
      const byeMatch = round.matches.find((m) => m.blackPlayerId === null);
      expect(byeMatch).toBeDefined();
      expect(byeMatch!.whitePlayerId).toBe("p1");
    });
  });
});

describe("buildOpponentHistory", () => {
  it("returns an empty map for no pairings", () => {
    expect(buildOpponentHistory([])).toEqual(new Map());
  });

  it("counts whites per player per opponent", () => {
    const history = buildOpponentHistory([
      { whitePlayerId: "a", blackPlayerId: "b" },
      { whitePlayerId: "a", blackPlayerId: "b" },
      { whitePlayerId: "b", blackPlayerId: "a" },
      { whitePlayerId: "a", blackPlayerId: "c" },
    ]);
    // The exact key shape is an implementation detail — test via the
    // pairing function above. But the map must hold exactly one entry per
    // unordered opponent pair: {a,b} and {a,c}.
    expect(history.size).toBe(2);
    const counts = [...history.values()];
    // {a,b}: a had 2 whites, b had 1. {a,c}: a had 1 white, c had 0
    // (materialised at 0 so callers can subtract without undefined).
    expect(counts).toContainEqual({ a: 2, b: 1 });
    expect(counts).toContainEqual({ a: 1, c: 0 });
  });

  it("ignores pairings with null blackPlayerId (byes)", () => {
    const history = buildOpponentHistory([
      { whitePlayerId: "a", blackPlayerId: null },
      { whitePlayerId: "a", blackPlayerId: "b" },
    ]);
    // The bye row contributes nothing: only the real {a,b} game is recorded.
    expect(history.size).toBe(1);
    expect([...history.values()]).toEqual([{ a: 1, b: 0 }]);
  });
});
