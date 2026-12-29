/**
 * Arbiter's view of the pairing controls: the tournament settings (rounds,
 * colour lot, acceleration, forbidden pairs, Vereinsschutz with its round
 * and score thresholds, algorithm) turned into the engine controls. The
 * Vereinsschutz semantics are the ones documented on buildPairingControls:
 * past the round cutoff nobody is protected; a player at or above the score
 * threshold is released; either condition suffices.
 */
import { describe, it, expect } from "vitest";
import { buildPairingControls } from "../pairing-controls";

type Cfg = Parameters<typeof buildPairingControls>[0];

const cfg = (over: Partial<Cfg> = {}): Cfg => ({
  accelerationType: "NONE",
  initialColor: "RANDOM",
  clubProtection: false,
  rounds: 7,
  ...over,
});

const club = (id: string, clubNumber: number | null) => ({ id, clubNumber });

describe("rounds and colours", () => {
  it("a plain 7-round tournament carries totalRounds only", () => {
    expect(buildPairingControls(cfg(), [], [])).toEqual({ totalRounds: 7 });
  });

  it("zero rounds and nothing else set → no controls at all", () => {
    expect(buildPairingControls(cfg({ rounds: 0 }), [], [])).toBeUndefined();
  });

  it("a single-round event still tells the engine it is a 1-round event (last-round rules)", () => {
    expect(buildPairingControls(cfg({ rounds: 1 }), [], [])?.totalRounds).toBe(1);
  });

  it.each([
    ["WHITE", "W"],
    ["BLACK", "B"],
  ])("initial colour %s → %s", (setting, expected) => {
    expect(buildPairingControls(cfg({ initialColor: setting }), [], [])?.initialColor).toBe(expected);
  });

  it("a random colour lot passes no initial colour (the engine default applies)", () => {
    expect(buildPairingControls(cfg({ initialColor: "RANDOM" }), [], [])?.initialColor).toBeUndefined();
  });
});

describe("acceleration and algorithm", () => {
  it.each([
    ["BAKU", "BAKU"],
    ["STANDARD", "STANDARD"],
    ["NONE", undefined],
    ["", undefined],
  ])("accelerationType %j → %j", (setting, expected) => {
    expect(buildPairingControls(cfg({ accelerationType: setting }), [], [])?.accelerationType).toBe(
      expected,
    );
  });

  it("BURSTEIN is passed on; DUTCH (default) is not spelled out", () => {
    expect(buildPairingControls(cfg({ pairingAlgorithm: "BURSTEIN" }), [], [])?.algorithm).toBe(
      "BURSTEIN",
    );
    expect(buildPairingControls(cfg({ pairingAlgorithm: "DUTCH" }), [], [])?.algorithm).toBeUndefined();
  });
});

describe("forbidden pairs", () => {
  it("each stored row becomes one pair, order kept", () => {
    const c = buildPairingControls(cfg(), [], [
      { player1Id: "a", player2Id: "b" },
      { player1Id: "c", player2Id: "a" },
    ]);
    expect(c?.forbiddenPairs).toEqual([
      ["a", "b"],
      ["c", "a"],
    ]);
  });

  it("forbidden pairs alone make controls exist even in a 0-round setup", () => {
    expect(
      buildPairingControls(cfg({ rounds: 0 }), [], [{ player1Id: "a", player2Id: "b" }]),
    ).toEqual({ forbiddenPairs: [["a", "b"]] });
  });
});

describe("Vereinsschutz (club protection)", () => {
  const field = [
    club("a1", 10),
    club("a2", 10),
    club("a3", 10),
    club("b1", 20),
    club("b2", 20),
    club("c1", 30),
    club("x", null),
    club("y", 0),
  ];

  it("groups players of the same club; a club with one member is no group", () => {
    const c = buildPairingControls(cfg({ clubProtection: true }), field, []);
    expect(c?.clubGroups).toEqual([
      ["a1", "a2", "a3"],
      ["b1", "b2"],
    ]);
  });

  it("players without a club (null) or with club number 0 are never grouped together", () => {
    const c = buildPairingControls(
      cfg({ clubProtection: true }),
      [club("x", null), club("y", null), club("z", 0), club("w", 0)],
      [],
    );
    expect(c?.clubGroups).toBeUndefined();
  });

  it("club protection off → no groups even with clubmates", () => {
    expect(buildPairingControls(cfg(), field, [])?.clubGroups).toBeUndefined();
  });

  it("round cutoff 3: round 3 is still protected", () => {
    const c = buildPairingControls(cfg({ clubProtection: true, clubProtectionUntilRound: 3 }), field, [], 3);
    expect(c?.clubGroups).toHaveLength(2);
    expect(c?.releasedPlayerIds).toBeUndefined();
  });

  it("round cutoff 3: round 4 releases everybody, no groups", () => {
    const c = buildPairingControls(cfg({ clubProtection: true, clubProtectionUntilRound: 3 }), field, [], 4);
    expect(c?.clubGroups).toBeUndefined();
    expect(c?.releasedPlayerIds?.size).toBe(field.length);
  });

  it("round cutoff 0 releases everyone from round 1", () => {
    const c = buildPairingControls(cfg({ clubProtection: true, clubProtectionUntilRound: 0 }), field, [], 1);
    expect(c?.clubGroups).toBeUndefined();
  });

  it("without the current round the round cutoff cannot apply (protected)", () => {
    const c = buildPairingControls(cfg({ clubProtection: true, clubProtectionUntilRound: 1 }), field, []);
    expect(c?.clubGroups).toHaveLength(2);
  });

  it("score threshold 2: exactly 2 points releases (≥), 1.5 does not", () => {
    const scores = new Map([
      ["a1", 2],
      ["a2", 1.5],
      ["a3", 1.5],
    ]);
    const c = buildPairingControls(
      cfg({ clubProtection: true, clubProtectionMinScore: 2 }),
      field,
      [],
      3,
      scores,
    );
    expect(c?.releasedPlayerIds).toEqual(new Set(["a1"]));
    expect(c?.clubGroups).toEqual([
      ["a2", "a3"],
      ["b1", "b2"],
    ]);
  });

  it("releasing one of two clubmates dissolves that group", () => {
    const c = buildPairingControls(
      cfg({ clubProtection: true, clubProtectionMinScore: 1 }),
      field,
      [],
      2,
      new Map([["b2", 1]]),
    );
    expect(c?.clubGroups).toEqual([["a1", "a2", "a3"]]);
  });

  it("a player missing from the score map (late entrant, no games) is not released", () => {
    const c = buildPairingControls(
      cfg({ clubProtection: true, clubProtectionMinScore: 0 }),
      [club("a", 1), club("b", 1)],
      [],
      2,
      new Map([["a", 0]]),
    );
    expect(c?.releasedPlayerIds).toEqual(new Set(["a"]));
    expect(c?.clubGroups).toBeUndefined();
  });

  it("score threshold without any scores given releases nobody", () => {
    const c = buildPairingControls(
      cfg({ clubProtection: true, clubProtectionMinScore: 0 }),
      field,
      [],
      1,
    );
    expect(c?.releasedPlayerIds).toBeUndefined();
    expect(c?.clubGroups).toHaveLength(2);
  });

  it("both thresholds: the round cutoff wins even if nobody reached the score", () => {
    const c = buildPairingControls(
      cfg({ clubProtection: true, clubProtectionUntilRound: 2, clubProtectionMinScore: 10 }),
      field,
      [],
      3,
      new Map(),
    );
    expect(c?.clubGroups).toBeUndefined();
  });

  it("both thresholds before the cutoff: the score release still applies", () => {
    const c = buildPairingControls(
      cfg({ clubProtection: true, clubProtectionUntilRound: 5, clubProtectionMinScore: 1 }),
      [club("a", 1), club("b", 1), club("c", 1)],
      [],
      2,
      new Map([["a", 1]]),
    );
    expect(c?.clubGroups).toEqual([["b", "c"]]);
  });

  it("everyone in different clubs: protection on, nothing to emit beyond totalRounds", () => {
    const c = buildPairingControls(
      cfg({ clubProtection: true }),
      [club("a", 1), club("b", 2), club("c", 3)],
      [],
    );
    expect(c).toEqual({ totalRounds: 7 });
  });
});
