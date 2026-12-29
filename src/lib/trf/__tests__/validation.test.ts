import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "@echecs/trf";
import { validateTrfStructure, MAX_PLAYERS, MAX_ROUNDS } from "../validation";
import { preprocessAltFormByes } from "../preprocess";
import type { Tournament as TrfTournament } from "@echecs/trf";

const baseTrf = (overrides: Partial<TrfTournament>): TrfTournament =>
  ({
    version: "TRF16",
    rounds: 5,
    players: [],
    ...overrides,
  }) as TrfTournament;

const players = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    pairingNumber: i + 1,
    name: `P${i + 1}`,
    points: 0,
    rank: i + 1,
    results: [],
  }));

describe("validateTrfStructure", () => {
  it("rejects TRFs with team data (Mode A is individual only)", () => {
    const result = validateTrfStructure(
      baseTrf({
        players: players(2),
        teams: [{ pairingNumber: 1, name: "Team A", playerIds: [1, 2], rank: 1, gamePoints: 0, matchPoints: 0 }],
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("TEAM_TOURNAMENT");
  });

  it("rejects empty player list", () => {
    const result = validateTrfStructure(baseTrf({ players: [] }));
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("EMPTY_PLAYERS");
  });

  it(`rejects player count > ${MAX_PLAYERS}`, () => {
    const result = validateTrfStructure(baseTrf({ players: players(MAX_PLAYERS + 1) }));
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("TOO_MANY_PLAYERS");
  });

  it(`rejects round count > ${MAX_ROUNDS}`, () => {
    const result = validateTrfStructure(baseTrf({ players: players(10), rounds: MAX_ROUNDS + 1 }));
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("TOO_MANY_ROUNDS");
  });

  it("accepts a small valid tournament", () => {
    expect(validateTrfStructure(baseTrf({ players: players(10), rounds: 5 })).ok).toBe(true);
  });

  it.each([
    "Individual: Knock-out",
    "Knockout",
    "Single Elimination",
    "Double-elimination",
    "Cup",
  ])("rejects knockout-style tournamentType %s", (tournamentType) => {
    const result = validateTrfStructure(
      baseTrf({ players: players(8), rounds: 3, tournamentType }),
    );
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("KNOCKOUT_TOURNAMENT");
    expect(result.error?.message).toContain(tournamentType);
  });

  it("accepts swiss tournamentType", () => {
    const result = validateTrfStructure(
      baseTrf({
        players: players(10),
        rounds: 5,
        tournamentType: "Individual: Swiss-System",
      }),
    );
    expect(result.ok).toBe(true);
  });

  it("rejects the crafted KO fixture end-to-end", () => {
    const text = readFileSync(
      join(__dirname, "fixtures/crafted/knockout.trf"),
      "utf-8",
    );
    const trf = parse(preprocessAltFormByes(text));
    expect(trf).not.toBeNull();
    const result = validateTrfStructure(trf!);
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("KNOCKOUT_TOURNAMENT");
  });
});
