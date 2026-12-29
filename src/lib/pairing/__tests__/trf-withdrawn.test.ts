import { describe, it, expect } from "vitest";
import { pairingInputToTrf, teamPairingInputToTrf, buildIdMap } from "../trf-writer";
import { playersToPairingInput, teamsToPairingInput } from "../converter";
import type { PairingInput } from "../types";

describe("TRF writer — withdrawn players", () => {
  it("includes withdrawn player in TRF with W result for target round", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800, withdrawn: true },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        // Round 1: p1 vs p3, p2 vs p4
        [
          { white: "p1", black: "p3", result: 1 },
          { white: "p2", black: "p4", result: 0.5 },
        ],
      ],
    };

    const trf = pairingInputToTrf(input, 2);

    // All 4 players should be in the TRF (including withdrawn p3)
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    expect(playerLines).toHaveLength(4);

    // Player 3 (withdrawn) should have a "Z" (absent) result for round 2
    const p3Line = playerLines[2]; // 0-indexed
    expect(p3Line).toMatch(/- Z/);
  });

  it("active players do not get Z result", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
      ],
      gameHistory: [],
    };

    const trf = pairingInputToTrf(input, 1);
    // No Z result should appear for active-only tournament
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    for (const line of playerLines) {
      expect(line).not.toMatch(/- Z/);
    }
  });

  it("withdrawn player's past opponents are correctly mapped", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900, withdrawn: true },
      ],
      gameHistory: [
        [{ white: "p1", black: "p2", result: 1 }],
      ],
    };

    const trf = pairingInputToTrf(input, 2);
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));

    // Player 1's round 1 opponent should be player 2 (TRF number 2)
    // The line format has opponent ID in a fixed position
    const p1Line = playerLines[0];
    // p1 played white against p2 (TRF #2) and won
    expect(p1Line).toMatch(/2\s*w\s*1/);
  });

  it("idMap includes withdrawn players", () => {
    const players = [
      { id: "p1", rating: 2000 },
      { id: "p2", rating: 1900, withdrawn: true },
      { id: "p3", rating: 1800 },
    ];
    const idMap = buildIdMap(players);
    expect(idMap.get("p1")).toBe(1);
    expect(idMap.get("p2")).toBe(2); // withdrawn but still in map
    expect(idMap.get("p3")).toBe(3);
  });
});

describe("playersToPairingInput — withdrawn flag", () => {
  it("marks inactive players as withdrawn", () => {
    const players = [
      { id: "p1", ratingNational: 2000, ratingInternational: 2050, active: true },
      { id: "p2", ratingNational: 1900, ratingInternational: 1950, active: false },
      { id: "p3", ratingNational: 1800, ratingInternational: 1850, active: true },
    ];
    const result = playersToPairingInput(players, "NATIONAL_RATING");
    expect(result[0].withdrawn).toBeUndefined();
    expect(result[1].withdrawn).toBe(true);
    expect(result[2].withdrawn).toBeUndefined();
  });

  it("does not set withdrawn when active is true", () => {
    const players = [
      { id: "p1", ratingNational: 2000, ratingInternational: 2050, active: true },
    ];
    const result = playersToPairingInput(players, "NATIONAL_RATING");
    expect(result[0].withdrawn).toBeUndefined();
  });

  it("handles players without active field (backwards compat)", () => {
    const players = [
      { id: "p1", ratingNational: 2000, ratingInternational: 2050 },
    ];
    const result = playersToPairingInput(players, "NATIONAL_RATING");
    expect(result[0].withdrawn).toBeUndefined();
  });
});

// ─── Team TRF writer — withdrawn teams ──────────────────────

describe("teamPairingInputToTrf — withdrawn teams", () => {
  it("includes withdrawn team with Z result for target round", () => {
    const input: PairingInput = {
      players: [
        { id: "t1", rating: 2300 },
        { id: "t2", rating: 2200 },
        { id: "t3", rating: 2100, withdrawn: true },
        { id: "t4", rating: 2000 },
      ],
      gameHistory: [
        [
          { white: "t1", black: "t3", result: 1 },
          { white: "t2", black: "t4", result: 0.5 },
        ],
      ],
    };

    const scores = new Map([["t1", 1], ["t2", 0.5], ["t3", 0], ["t4", 0.5]]);
    const trf = teamPairingInputToTrf(input, 2, scores);

    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    expect(playerLines).toHaveLength(4);

    // Team 3 (withdrawn) should have Z for round 2
    const t3Line = playerLines[2];
    expect(t3Line).toMatch(/- Z/);
  });

  it("active teams do not get Z result", () => {
    const input: PairingInput = {
      players: [
        { id: "t1", rating: 2300 },
        { id: "t2", rating: 2200 },
      ],
      gameHistory: [],
    };

    const scores = new Map([["t1", 0], ["t2", 0]]);
    const trf = teamPairingInputToTrf(input, 1, scores);

    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    for (const line of playerLines) {
      expect(line).not.toMatch(/- Z/);
    }
  });

  it("withdrawn team's past opponents are correctly mapped in idMap", () => {
    const input: PairingInput = {
      players: [
        { id: "t1", rating: 2300 },
        { id: "t2", rating: 2200, withdrawn: true },
        { id: "t3", rating: 2100 },
      ],
      gameHistory: [
        [
          { white: "t1", black: "t2", result: 1 },
          { white: "t3", black: "", result: 1 }, // bye
        ],
      ],
    };

    const scores = new Map([["t1", 1], ["t2", 0], ["t3", 1]]);
    const trf = teamPairingInputToTrf(input, 2, scores);

    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    // t1 played vs t2 (TRF #2) — should have opponent 2
    const t1Line = playerLines[0];
    expect(t1Line).toMatch(/2\s*w\s*1/);
  });
});

// ─── teamsToPairingInput — withdrawn flag ───────────────────

describe("teamsToPairingInput — withdrawn flag", () => {
  const makeTeam = (id: string, rating: number, withdrawn?: boolean) => ({
    id,
    withdrawn,
    members: [
      { boardNumber: 1, player: { ratingNational: rating, ratingInternational: 0 } },
      { boardNumber: 2, player: { ratingNational: rating - 100, ratingInternational: 0 } },
    ],
  });

  it("marks withdrawn team", () => {
    const result = teamsToPairingInput(
      [makeTeam("t1", 2400), makeTeam("t2", 2200, true), makeTeam("t3", 2000)],
      2,
      "NATIONAL_RATING"
    );
    expect(result[0].withdrawn).toBeUndefined();
    expect(result[1].withdrawn).toBe(true);
    expect(result[2].withdrawn).toBeUndefined();
  });

  it("does not set withdrawn when not specified", () => {
    const result = teamsToPairingInput([makeTeam("t1", 2400)], 2, "NATIONAL_RATING");
    expect(result[0].withdrawn).toBeUndefined();
  });
});

// ─── Edge cases: multiple withdrawn, all withdrawn, etc. ────

describe("TRF edge cases — multiple withdrawn players", () => {
  it("multiple withdrawn players all get Z results", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900, withdrawn: true },
        { id: "p3", rating: 1800, withdrawn: true },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        [
          { white: "p1", black: "p2", result: 1 },
          { white: "p3", black: "p4", result: 0 },
        ],
      ],
    };

    const trf = pairingInputToTrf(input, 2);
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    expect(playerLines).toHaveLength(4);

    // p2 and p3 both withdrawn
    expect(playerLines[1]).toMatch(/- Z/);
    expect(playerLines[2]).toMatch(/- Z/);
    // p1 and p4 should NOT have Z
    expect(playerLines[0]).not.toMatch(/- Z/);
    expect(playerLines[3]).not.toMatch(/- Z/);
  });

  it("all players withdrawn except 2 — TRF still valid", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800, withdrawn: true },
        { id: "p4", rating: 1700, withdrawn: true },
        { id: "p5", rating: 1600, withdrawn: true },
        { id: "p6", rating: 1500, withdrawn: true },
      ],
      gameHistory: [
        [
          { white: "p1", black: "p6", result: 1 },
          { white: "p2", black: "p5", result: 1 },
          { white: "p3", black: "p4", result: 0.5 },
        ],
      ],
      controls: { totalRounds: 5 },
    };

    const trf = pairingInputToTrf(input, 2);
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    expect(playerLines).toHaveLength(6);

    // 4 withdrawn players
    const zCount = playerLines.filter((l) => /- Z/.test(l)).length;
    expect(zCount).toBe(4);
  });

  it("withdrawn player who played in round 1 and 2, withdrawn before round 3", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000, withdrawn: true },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        [
          { white: "p1", black: "p4", result: 1 },
          { white: "p2", black: "p3", result: 0.5 },
        ],
        [
          { white: "p4", black: "p2", result: 0 },
          { white: "p3", black: "p1", result: 0 },
        ],
      ],
      controls: { totalRounds: 5 },
    };

    const trf = pairingInputToTrf(input, 3);
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));

    // p1 has 2 rounds of history + Z for round 3
    const p1Line = playerLines[0];
    expect(p1Line).toMatch(/- Z/);

    // p2's round 1 opponent was p3 (TRF #3), round 2 opponent was p4 (TRF #4)
    // Both should have valid opponent IDs (not null)
    const p2Line = playerLines[1];
    expect(p2Line).not.toContain("0000 w"); // should have real opponent, not 0000
    expect(p2Line).not.toContain("0000 b");
  });

  it("opponent of withdrawn player has correct opponent ID in TRF", () => {
    // This is the core bug scenario: p1 withdrawn, p2 played p1 in round 1
    // p2's TRF line must reference p1's TRF number, not null/0000
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000, withdrawn: true },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        [
          { white: "p2", black: "p1", result: 0 }, // p2 lost to p1
          { white: "p3", black: "p4", result: 1 },
        ],
      ],
    };

    const trf = pairingInputToTrf(input, 2);
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));

    // p2 (TRF #2) played white vs p1 (TRF #1) and lost — should reference opponent 1
    const p2Line = playerLines[1];
    expect(p2Line).toMatch(/1\s*w\s*0/); // opponent 1, white, lost
  });

  it("withdrawn player with no games — just gets Z, no history issues", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000, withdrawn: true },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
      ],
      gameHistory: [
        [
          { white: "p2", black: "p3", result: 0.5 },
          // p1 not in this round at all
        ],
      ],
    };

    const trf = pairingInputToTrf(input, 2);
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));
    expect(playerLines).toHaveLength(3);

    // p1 has Z for round 1 (not paired) and Z for round 2 (withdrawn)
    const p1Line = playerLines[0];
    // Should have 2 Z results
    const zMatches = p1Line.match(/- Z/g);
    expect(zMatches?.length).toBe(2);
  });

  it("excluded + withdrawn: both get Z in TRF", () => {
    // Simulates the actual scenario: p1 withdrawn (active:false), p2 excluded (ExcludedRound)
    // Both should be in TRF with Z
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000, withdrawn: true },  // withdrawn
        { id: "p2", rating: 1900, withdrawn: true },  // excluded (marked as withdrawn by route)
        { id: "p3", rating: 1800 },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        [
          { white: "p1", black: "p2", result: 0.5 },
          { white: "p3", black: "p4", result: 1 },
        ],
      ],
    };

    const trf = pairingInputToTrf(input, 2);
    const playerLines = trf.split("\n").filter((l) => l.startsWith("001"));

    // Both p1 and p2 should have Z
    expect(playerLines[0]).toMatch(/- Z/);
    expect(playerLines[1]).toMatch(/- Z/);
    // p3 and p4 should NOT
    expect(playerLines[2]).not.toMatch(/- Z/);
    expect(playerLines[3]).not.toMatch(/- Z/);

    // Cross-references should be correct: p1's R1 opponent is p2 (TRF #2)
    expect(playerLines[0]).toMatch(/2\s*w/);
    // p2's R1 opponent is p1 (TRF #1)
    expect(playerLines[1]).toMatch(/1\s*b/);
  });

  it("forbidden pair with withdrawn player: constraint is skipped in TRF", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000, withdrawn: true },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [
        [
          { white: "p1", black: "p4", result: 1 },
          { white: "p2", black: "p3", result: 0.5 },
        ],
      ],
      controls: {
        forbiddenPairs: [["p1", "p2"]], // p1 is withdrawn — constraint should be skipped
        totalRounds: 5,
      },
    };

    const trf = pairingInputToTrf(input, 2);
    // The TRF should NOT contain a 260 line for the forbidden pair
    // because p1 is withdrawn and can't be paired anyway
    expect(trf).not.toMatch(/^260/m);
  });

  it("forbidden pair between two active players: constraint IS in TRF", () => {
    const input: PairingInput = {
      players: [
        { id: "p1", rating: 2000 },
        { id: "p2", rating: 1900 },
        { id: "p3", rating: 1800 },
        { id: "p4", rating: 1700 },
      ],
      gameHistory: [],
      controls: {
        forbiddenPairs: [["p1", "p2"]],
        totalRounds: 5,
      },
    };

    const trf = pairingInputToTrf(input, 1);
    // Should contain 260 line for active forbidden pair
    expect(trf).toMatch(/^260/m);
  });
});
