import { describe, it, expect } from "vitest";
import { buildPairingControls } from "../pairing-controls";

const makeTournament = (overrides = {}) => ({
  accelerationType: "NONE",
  initialColor: "AUTO",
  clubProtection: false,
  rounds: 9,
  ...overrides,
});

const makePlayers = (count: number, clubFn?: (i: number) => number | null) =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    clubNumber: clubFn ? clubFn(i) : null,
  }));

describe("buildPairingControls", () => {
  it("returns only totalRounds when no other controls are active", () => {
    const result = buildPairingControls(makeTournament(), makePlayers(10), []);
    expect(result).toEqual({ totalRounds: 9 });
  });

  it("always sets totalRounds so the TRF XXR reflects the full tournament length", () => {
    const result = buildPairingControls(
      makeTournament({ rounds: 7 }),
      makePlayers(10),
      []
    );
    expect(result?.totalRounds).toBe(7);
  });

  it("sets initialColor to W when tournament.initialColor is WHITE", () => {
    const result = buildPairingControls(
      makeTournament({ initialColor: "WHITE" }),
      makePlayers(10),
      []
    );
    expect(result?.initialColor).toBe("W");
  });

  it("sets initialColor to B when tournament.initialColor is BLACK", () => {
    const result = buildPairingControls(
      makeTournament({ initialColor: "BLACK" }),
      makePlayers(10),
      []
    );
    expect(result?.initialColor).toBe("B");
  });

  it("omits initialColor when AUTO", () => {
    const result = buildPairingControls(
      makeTournament({ initialColor: "AUTO", accelerationType: "BAKU" }),
      makePlayers(10),
      []
    );
    expect(result?.initialColor).toBeUndefined();
  });

  it("sets BAKU acceleration type and totalRounds", () => {
    const result = buildPairingControls(
      makeTournament({ accelerationType: "BAKU", rounds: 9 }),
      makePlayers(20),
      []
    );
    expect(result?.accelerationType).toBe("BAKU");
    expect(result?.totalRounds).toBe(9);
  });

  it("sets STANDARD acceleration type and totalRounds", () => {
    const result = buildPairingControls(
      makeTournament({ accelerationType: "STANDARD", rounds: 7 }),
      makePlayers(20),
      []
    );
    expect(result?.accelerationType).toBe("STANDARD");
    expect(result?.totalRounds).toBe(7);
  });

  it("does not set acceleration for NONE", () => {
    const result = buildPairingControls(
      makeTournament({ accelerationType: "NONE", initialColor: "WHITE" }),
      makePlayers(10),
      []
    );
    expect(result?.accelerationType).toBeUndefined();
  });

  it("includes forbidden pairs as tuples", () => {
    const pairs = [
      { player1Id: "p1", player2Id: "p2" },
      { player1Id: "p3", player2Id: "p4" },
    ];
    const result = buildPairingControls(makeTournament(), makePlayers(10), pairs);
    expect(result?.forbiddenPairs).toEqual([
      ["p1", "p2"],
      ["p3", "p4"],
    ]);
  });

  it("omits forbiddenPairs when array is empty", () => {
    const result = buildPairingControls(
      makeTournament({ initialColor: "WHITE" }),
      makePlayers(10),
      []
    );
    expect(result?.forbiddenPairs).toBeUndefined();
  });

  it("builds club groups when clubProtection is true", () => {
    // Players 0,1 in club 1; players 2,3,4 in club 2; player 5 alone in club 3
    const players = makePlayers(6, (i) =>
      i <= 1 ? 1 : i <= 4 ? 2 : 3
    );
    const result = buildPairingControls(
      makeTournament({ clubProtection: true }),
      players,
      []
    );
    expect(result?.clubGroups).toHaveLength(2); // club 3 has only 1 player
    expect(result?.clubGroups).toContainEqual(["p1", "p2"]);
    expect(result?.clubGroups).toContainEqual(["p3", "p4", "p5"]);
  });

  it("skips players with null/0 clubNumber for club protection", () => {
    const players = [
      { id: "p1", clubNumber: null },
      { id: "p2", clubNumber: 0 },
      { id: "p3", clubNumber: 1 },
      { id: "p4", clubNumber: 1 },
    ];
    const result = buildPairingControls(
      makeTournament({ clubProtection: true }),
      players,
      []
    );
    expect(result?.clubGroups).toEqual([["p3", "p4"]]);
  });

  it("does not build club groups when clubProtection is false", () => {
    const players = makePlayers(4, () => 1);
    const result = buildPairingControls(
      makeTournament({ clubProtection: false, initialColor: "WHITE" }),
      players,
      []
    );
    expect(result?.clubGroups).toBeUndefined();
  });
});
