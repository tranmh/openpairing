import { describe, it, expect } from "vitest";
import {
  roundsAreManual,
  suggestSwissRounds,
  suggestRounds,
} from "../round-suggestion";

describe("roundsAreManual", () => {
  it("is true for the types whose round count the arbiter sets", () => {
    expect(roundsAreManual("SWISS")).toBe(true);
    expect(roundsAreManual("SWISS_TEAM")).toBe(true);
  });

  it("is false for round-robin and knockout (rounds derived from players)", () => {
    expect(roundsAreManual("ROUND_ROBIN")).toBe(false);
    expect(roundsAreManual("RR_TEAM")).toBe(false);
    expect(roundsAreManual("KNOCKOUT")).toBe(false);
    expect(roundsAreManual("KNOCKOUT_TEAM")).toBe(false);
    // The group size and the game format decide a WAM's rounds.
    expect(roundsAreManual("WAM")).toBe(false);
  });
});

describe("suggestSwissRounds", () => {
  it("returns the schema default for invalid / tiny input", () => {
    expect(suggestSwissRounds(0)).toBe(7);
    expect(suggestSwissRounds(1)).toBe(7);
    expect(suggestSwissRounds(Number.NaN)).toBe(7);
    expect(suggestSwissRounds(Number.POSITIVE_INFINITY)).toBe(7);
  });

  it("follows the bracket table at the boundaries", () => {
    expect(suggestSwissRounds(2)).toBe(3);
    expect(suggestSwissRounds(4)).toBe(3);
    expect(suggestSwissRounds(5)).toBe(5);
    expect(suggestSwissRounds(8)).toBe(5);
    expect(suggestSwissRounds(9)).toBe(6);
    expect(suggestSwissRounds(16)).toBe(6);
    expect(suggestSwissRounds(17)).toBe(7);
    expect(suggestSwissRounds(32)).toBe(7);
    expect(suggestSwissRounds(33)).toBe(9);
    expect(suggestSwissRounds(64)).toBe(9);
    expect(suggestSwissRounds(65)).toBe(11);
    expect(suggestSwissRounds(128)).toBe(11);
    expect(suggestSwissRounds(129)).toBe(13);
    expect(suggestSwissRounds(500)).toBe(13);
  });

  it("never returns outside [3, 13]", () => {
    for (let n = 2; n <= 600; n++) {
      const r = suggestSwissRounds(n);
      expect(r).toBeGreaterThanOrEqual(3);
      expect(r).toBeLessThanOrEqual(13);
    }
  });
});

describe("suggestRounds", () => {
  it("suggests for manual-round types", () => {
    expect(suggestRounds("SWISS", 32)).toBe(7);
    expect(suggestRounds("SWISS_TEAM", 8)).toBe(5);
  });

  it("returns null for types that derive rounds from the player list", () => {
    expect(suggestRounds("ROUND_ROBIN", 10)).toBeNull();
    expect(suggestRounds("RR_TEAM", 10)).toBeNull();
    expect(suggestRounds("KNOCKOUT", 16)).toBeNull();
    expect(suggestRounds("KNOCKOUT_TEAM", 16)).toBeNull();
    expect(suggestRounds("WAM", 16)).toBeNull();
  });
});
