import { describe, it, expect } from "vitest";
import { pairingInputToTrf, teamPairingInputToTrf } from "../trf-writer";
import type { PairingInput } from "../types";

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

describe("pairingInputToTrf — pairing controls", () => {
  it("outputs TRF content with XXR and player lines", () => {
    const trf = pairingInputToTrf(makeInput(4), 1);
    expect(trf).toContain("XXR");
    expect(trf).toContain("001");
  });

  it("writes XXR from controls.totalRounds when pairing a mid-tournament round", () => {
    const input = makeInput(4, { controls: { totalRounds: 9 } });
    const trf = pairingInputToTrf(input, 4);
    expect(trf).toMatch(/^XXR\s+9\s*$/m);
  });

  it("never writes XXR below the round being paired", () => {
    const input = makeInput(4, { controls: { totalRounds: 3 } });
    const trf = pairingInputToTrf(input, 5);
    expect(trf).toMatch(/^XXR\s+5\s*$/m);
  });

  it("includes 152 line for initial color WHITE", () => {
    const input = makeInput(4, {
      controls: { initialColor: "W" },
    });
    const trf = pairingInputToTrf(input, 1);
    expect(trf).toMatch(/^152\s+W$/m);
  });

  it("includes 152 line for initial color BLACK", () => {
    const input = makeInput(4, {
      controls: { initialColor: "B" },
    });
    const trf = pairingInputToTrf(input, 1);
    expect(trf).toMatch(/^152\s+B$/m);
  });

  it("defaults to W for initial color when no controls specified", () => {
    const trf = pairingInputToTrf(makeInput(4), 1);
    expect(trf).toMatch(/^152\s+W$/m);
  });

  it("includes 250 line for Baku acceleration", () => {
    const input = makeInput(10, {
      controls: { accelerationType: "BAKU", totalRounds: 9 },
    });
    const trf = pairingInputToTrf(input, 1);
    // Baku (C.04.7): GA = 2 × ceil(10/4) = players 1-6; 9 rounds → 1 point
    // in rounds 1-3, 0.5 in rounds 4-5.
    // Library output order: 250 matchPts gamePts firstRound lastRound firstPlayer lastPlayer
    expect(trf).toMatch(/^250\s+0\.0\s+1\.0\s+1\s+3\s+1\s+6$/m);
    expect(trf).toMatch(/^250\s+0\.0\s+0\.5\s+4\s+5\s+1\s+6$/m);
  });

  it("includes 250 line for STANDARD acceleration", () => {
    const input = makeInput(10, {
      controls: { accelerationType: "STANDARD", totalRounds: 9 },
    });
    const trf = pairingInputToTrf(input, 1);
    // STANDARD: matchPoints=0, gamePoints=1, players 1-5 (top half), rounds 1-2
    // Library output order: 250 matchPts gamePts firstRound lastRound firstPlayer lastPlayer
    expect(trf).toMatch(/^250\s+0\.0\s+1\.0\s+1\s+2\s+1\s+5$/m);
  });

  it("omits 250 line for STANDARD acceleration when top half is empty", () => {
    const input = makeInput(1, {
      controls: { accelerationType: "STANDARD", totalRounds: 9 },
    });
    const trf = pairingInputToTrf(input, 1);
    expect(trf).not.toMatch(/^250/m);
  });

  it("does not include 250 line when no acceleration", () => {
    const trf = pairingInputToTrf(makeInput(10), 1);
    expect(trf).not.toMatch(/^250/m);
  });

  it("includes 260 line for forbidden pairs", () => {
    const input = makeInput(6, {
      controls: {
        forbiddenPairs: [["p1", "p3"]],
      },
    });
    const trf = pairingInputToTrf(input, 1);
    // p1 = pairing number 1, p3 = pairing number 3
    expect(trf).toMatch(/^260\s+1\s+1\s+1\s+3$/m);
  });

  it("includes 260 lines for club groups", () => {
    const input = makeInput(6, {
      controls: {
        clubGroups: [["p1", "p2", "p4"]],
      },
    });
    const trf = pairingInputToTrf(input, 1);
    // p1=1, p2=2, p4=4
    expect(trf).toMatch(/^260\s+1\s+1\s+1\s+2\s+4$/m);
  });

  it("includes multiple 260 lines for mixed forbidden pairs and club groups", () => {
    const input = makeInput(8, {
      controls: {
        forbiddenPairs: [["p1", "p5"]],
        clubGroups: [["p2", "p3"]],
      },
    });
    const trf = pairingInputToTrf(input, 1);
    expect(trf).toMatch(/^260\s+1\s+1\s+1\s+5$/m);
    expect(trf).toMatch(/^260\s+1\s+1\s+2\s+3$/m);
  });

  it("team TRF writes XXR from controls.totalRounds when pairing a mid-tournament round", () => {
    const input = makeInput(4, { controls: { totalRounds: 9 } });
    const scores = new Map(input.players.map((p) => [p.id, 0]));
    const trf = teamPairingInputToTrf(input, 5, scores);
    expect(trf).toMatch(/^XXR\s+9\s*$/m);
  });

  it("team TRF never writes XXR below the round being paired", () => {
    const input = makeInput(4, { controls: { totalRounds: 3 } });
    const scores = new Map(input.players.map((p) => [p.id, 0]));
    const trf = teamPairingInputToTrf(input, 5, scores);
    expect(trf).toMatch(/^XXR\s+5\s*$/m);
  });

  it("skips forbidden pair entries where a player ID is not in the input", () => {
    const input = makeInput(4, {
      controls: {
        forbiddenPairs: [["p1", "unknown_id"]],
      },
    });
    const trf = pairingInputToTrf(input, 1);
    expect(trf).not.toMatch(/^260/m);
  });
});
