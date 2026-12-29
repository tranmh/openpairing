// Engine-dialect switch of the TRF writer (TrfDialect in trf-writer.ts):
// - "bbp" (default): plain TRF26 — acceleration via 250, initial color via
//   152. Must stay byte-identical to the no-options output (bbpPairings'
//   checker hard-errors when XXA coexists with 250).
// - "javafo": appends JaVaFo's TRFx extension lines, because JaVaFo ignores
//   the TRF26 250/152 codes (empirically verified 2026-07-29, javafo.jar
//   v2.2 build 3222): XXA per-player fictitious-points history and XXC
//   white1/black1. XXC is ALWAYS emitted — without it JaVaFo picks the
//   round-1 color by lot.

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

describe("pairingInputToTrf — bbp dialect (default)", () => {
  it("explicit bbp dialect is byte-identical to the no-options output", () => {
    const input = makeInput(8, {
      controls: { accelerationType: "BAKU", totalRounds: 5, initialColor: "B" },
    });
    expect(pairingInputToTrf(input, 1, { dialect: "bbp" })).toBe(
      pairingInputToTrf(input, 1)
    );
  });

  it("never emits XXA or XXC lines", () => {
    const input = makeInput(8, {
      controls: { accelerationType: "BAKU", totalRounds: 5, initialColor: "B" },
    });
    const trf = pairingInputToTrf(input, 1);
    expect(trf).not.toMatch(/^XXA/m);
    expect(trf).not.toMatch(/^XXC/m);
    expect(trf).toMatch(/^250/m);
    expect(trf).toMatch(/^152\s+B$/m);
  });
});

describe("pairingInputToTrf — javafo dialect", () => {
  it("emits XXA fictitious-points history for BAKU (GA, 1 then 0.5 through round ceil(R/2), full per-round history)", () => {
    const input = makeInput(8, {
      controls: { accelerationType: "BAKU", totalRounds: 5, initialColor: "W" },
    });
    const trf = pairingInputToTrf(input, 1, { dialect: "javafo" });
    const xxa = trf.split("\n").filter((l) => l.startsWith("XXA"));
    // GA = 2 × ceil(8/4) = 4 players; accelerated rounds 1..3 of 5: a full
    // point in rounds 1–2 (first half, rounded up), 0.5 in round 3.
    expect(xxa).toEqual([
      "XXA    1  1.0  1.0  0.5  0.0  0.0",
      "XXA    2  1.0  1.0  0.5  0.0  0.0",
      "XXA    3  1.0  1.0  0.5  0.0  0.0",
      "XXA    4  1.0  1.0  0.5  0.0  0.0",
    ]);
    // The TRF26 250 code stays in place (JaVaFo ignores it).
    expect(trf).toMatch(/^250/m);
  });

  it("emits XXA with 1.0 points for STANDARD acceleration (rounds 1-2)", () => {
    const input = makeInput(6, {
      controls: { accelerationType: "STANDARD", totalRounds: 4, initialColor: "W" },
    });
    const trf = pairingInputToTrf(input, 1, { dialect: "javafo" });
    const xxa = trf.split("\n").filter((l) => l.startsWith("XXA"));
    expect(xxa).toEqual([
      "XXA    1  1.0  1.0  0.0  0.0",
      "XXA    2  1.0  1.0  0.0  0.0",
      "XXA    3  1.0  1.0  0.0  0.0",
    ]);
  });

  it("emits no XXA lines without acceleration", () => {
    const trf = pairingInputToTrf(
      makeInput(8, { controls: { totalRounds: 5, initialColor: "W" } }),
      1,
      { dialect: "javafo" }
    );
    expect(trf).not.toMatch(/^XXA/m);
  });

  it("always emits XXC — white1 for initial color W and by default", () => {
    expect(
      pairingInputToTrf(
        makeInput(4, { controls: { initialColor: "W" } }),
        1,
        { dialect: "javafo" }
      )
    ).toMatch(/^XXC white1$/m);
    expect(pairingInputToTrf(makeInput(4), 1, { dialect: "javafo" })).toMatch(
      /^XXC white1$/m
    );
  });

  it("emits XXC black1 for initial color B (152 stays in place)", () => {
    const trf = pairingInputToTrf(
      makeInput(4, { controls: { initialColor: "B" } }),
      1,
      { dialect: "javafo" }
    );
    expect(trf).toMatch(/^XXC black1$/m);
    expect(trf).toMatch(/^152\s+B$/m);
  });

  it("javafo dialect equals bbp dialect plus appended extension lines only", () => {
    const input = makeInput(8, {
      controls: { accelerationType: "BAKU", totalRounds: 5, initialColor: "W" },
    });
    const bbp = pairingInputToTrf(input, 1);
    const javafo = pairingInputToTrf(input, 1, { dialect: "javafo" });
    expect(javafo.startsWith(bbp.trimEnd())).toBe(true);
    const extra = javafo
      .slice(bbp.trimEnd().length)
      .split("\n")
      .filter((l) => l.trim() !== "");
    expect(extra.every((l) => l.startsWith("XXA") || l.startsWith("XXC"))).toBe(true);
  });
});

describe("teamPairingInputToTrf — dialects", () => {
  const scores = new Map([
    ["p1", 0],
    ["p2", 0],
    ["p3", 0],
    ["p4", 0],
  ]);

  it("bbp dialect is byte-identical to the no-options output and has no XXC", () => {
    const input = makeInput(4, { controls: { initialColor: "B", totalRounds: 5 } });
    const plain = teamPairingInputToTrf(input, 1, scores);
    expect(teamPairingInputToTrf(input, 1, scores, { dialect: "bbp" })).toBe(plain);
    expect(plain).not.toMatch(/^XX[AC]/m);
  });

  it("javafo dialect emits XXC from controls.initialColor", () => {
    const input = makeInput(4, { controls: { initialColor: "B", totalRounds: 5 } });
    const trf = teamPairingInputToTrf(input, 1, scores, { dialect: "javafo" });
    expect(trf).toMatch(/^XXC black1$/m);
    expect(trf).not.toMatch(/^XXA/m);
  });
});
