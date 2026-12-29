/**
 * Round-scoping and filtering semantics of applyControls (trf-writer.ts)
 * that trf-writer-controls.test.ts only exercises at targetRound=1, where
 * the "all rounds so far" (forbidden pairs: 1..targetRound) and "this round
 * only" (club groups: targetRound..targetRound) encodings coincide.
 */
import { describe, it, expect } from "vitest";
import { pairingInputToTrf, teamPairingInputToTrf } from "../trf-writer";
import type { PairingInput, PastGame } from "../types";

function makeInput(playerCount: number, overrides: Partial<PairingInput> = {}): PairingInput {
  return {
    players: Array.from({ length: playerCount }, (_, i) => ({
      id: `p${i + 1}`,
      rating: 2000 - i * 50,
    })),
    gameHistory: [],
    ...overrides,
  };
}

/** Three completed rounds among 6 players so targetRound 4 is legal. */
function threeRounds(): PastGame[][] {
  return [
    [
      { white: "p1", black: "p4", result: 1 },
      { white: "p2", black: "p5", result: 0.5 },
      { white: "p3", black: "p6", result: 0 },
    ],
    [
      { white: "p4", black: "p2", result: 0 },
      { white: "p5", black: "p1", result: 0.5 },
      { white: "p6", black: "p3", result: 1 },
    ],
    [
      { white: "p1", black: "p3", result: 1 },
      { white: "p2", black: "p6", result: 1 },
      { white: "p4", black: "p5", result: 0.5 },
    ],
  ];
}

describe("applyControls — per-round 260 semantics at a mid-tournament round", () => {
  it("forbidden pairs span rounds 1..targetRound; club groups only targetRound..targetRound", () => {
    const input = makeInput(6, {
      gameHistory: threeRounds(),
      controls: {
        totalRounds: 7,
        forbiddenPairs: [["p1", "p3"]],
        clubGroups: [["p2", "p4", "p6"]],
      },
    });
    const trf = pairingInputToTrf(input, 4);
    // Forbidden pair: firstRound=1, lastRound=4 (permanent constraint).
    expect(trf).toMatch(/^260\s+1\s+4\s+1\s+3$/m);
    // Club group: firstRound=4, lastRound=4 (Vereinsschutz is re-emitted per
    // round so later rounds can relax it without touching past pairings).
    expect(trf).toMatch(/^260\s+4\s+4\s+2\s+4\s+6$/m);
  });

  it("filters released players out of club groups (defense in depth) and drops groups below 2", () => {
    const input = makeInput(6, {
      controls: {
        clubGroups: [
          ["p1", "p2", "p3"], // p2 released → remaining [p1, p3]
          ["p4", "p5"], // p5 released → remaining [p4] → dropped entirely
        ],
        releasedPlayerIds: new Set(["p2", "p5"]),
      },
    });
    const trf = pairingInputToTrf(input, 1);
    expect(trf).toMatch(/^260\s+1\s+1\s+1\s+3$/m);
    // No group line containing p4 (pairing number 4) may survive.
    const lines260 = trf.split("\n").filter((l) => l.startsWith("260"));
    expect(lines260).toHaveLength(1);
  });

  it("skips forbidden pairs involving a withdrawn player (they are not paired anyway)", () => {
    const input = makeInput(4);
    input.players[2] = { ...input.players[2], withdrawn: true }; // p3 withdrawn
    input.controls = { forbiddenPairs: [["p1", "p3"], ["p2", "p4"]] };
    const trf = pairingInputToTrf(input, 1);
    const lines260 = trf.split("\n").filter((l) => l.startsWith("260"));
    expect(lines260).toHaveLength(1);
    expect(trf).toMatch(/^260\s+1\s+1\s+2\s+4$/m);
  });

  it("BAKU with an odd player count: GA = 2 × ceil(9/4) = 6 players, ceil(7/2) = 4 accelerated rounds", () => {
    const input = makeInput(9, {
      controls: { accelerationType: "BAKU", totalRounds: 7 },
    });
    const trf = pairingInputToTrf(input, 1);
    // C.04.7: 1 virtual point in rounds 1–2, 0.5 in rounds 3–4, players 1–6.
    expect(trf).toMatch(/^250\s+0\.0\s+1\.0\s+1\s+2\s+1\s+6$/m);
    expect(trf).toMatch(/^250\s+0\.0\s+0\.5\s+3\s+4\s+1\s+6$/m);
  });

  it("team TRF honours the initialColor control", () => {
    const input = makeInput(4, { controls: { initialColor: "B" } });
    const scores = new Map(input.players.map((p) => [p.id, 0]));
    const trf = teamPairingInputToTrf(input, 1, scores);
    expect(trf).toMatch(/^152\s+B$/m);
  });

  it("team TRF does NOT emit 260/250 lines — forbidden pairs, club groups and acceleration are ignored (current behavior: the team flow never passes them)", () => {
    // teamPairingInputToTrf never calls applyControls; only totalRounds and
    // initialColor are honoured. The rounds route builds teamControls with
    // exactly those two fields, so nothing is silently lost today — but if a
    // future change passes club groups for SWISS_TEAM they would be dropped
    // here. See Batch 04 notes in docs/qa/test-audit.md.
    const input = makeInput(6, {
      controls: {
        totalRounds: 7,
        accelerationType: "BAKU",
        forbiddenPairs: [["p1", "p3"]],
        clubGroups: [["p2", "p4"]],
      },
    });
    const scores = new Map(input.players.map((p) => [p.id, 0]));
    const trf = teamPairingInputToTrf(input, 1, scores);
    expect(trf).not.toMatch(/^260/m);
    expect(trf).not.toMatch(/^250/m);
    expect(trf).toMatch(/^XXR\s+7\s*$/m);
  });
});
