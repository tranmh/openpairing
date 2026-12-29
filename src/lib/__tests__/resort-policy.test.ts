/// <reference types="vitest/globals" />
import { describe, test, expect } from "vitest";
import { isResortBlockedAfterRoundOne } from "@/lib/resort-policy";
import { TOURNAMENT_TYPES } from "@/lib/tournament-types";

/**
 * Single-source-of-truth for "may the starting rank be resorted after R1?"
 * Used by the API endpoint to gate the action and by the UI dialog to swap
 * to the round-robin/bracket-bound copy. Coverage spans all 7 tournament
 * types so the answer never silently drifts.
 */
const EXPECTED: [string, boolean, string][] = [
  ["ROUND_ROBIN", true, "Berger schedule bound to seed"],
  ["RR_TEAM", true, "team Berger schedule bound to seed"],
  ["WAM", true, "groups + KO bracket assigned by seed at start"],
  ["KNOCKOUT", true, "single/double-elim bracket drawn from seed"],
  ["KNOCKOUT_TEAM", true, "team bracket drawn from seed"],
  ["SWISS", false, "Swiss pairing reads frozen ratings, seed is just numbering"],
  ["SWISS_TEAM", false, "team Swiss pairing reads frozen team avg ratings"],
];

describe("isResortBlockedAfterRoundOne", () => {
  test.each(EXPECTED)("%s → blocked=%s (%s)", (type, expected) => {
    expect(isResortBlockedAfterRoundOne(type)).toBe(expected);
  });

  test("the table above decides every TournamentType explicitly", () => {
    // A new TournamentType must get a deliberate row here, not inherit an
    // answer from a family set.
    expect(EXPECTED.map(([type]) => type).sort()).toEqual([...TOURNAMENT_TYPES].sort());
  });

  test("the stage-only PLACEMENT_BRACKET system is BLOCKED", () => {
    expect(isResortBlockedAfterRoundOne("PLACEMENT_BRACKET")).toBe(true);
  });

  test("unknown / future tournament type defaults to BLOCKED (fail-safe)", () => {
    // Adding a new TournamentType without explicitly opting it in must default
    // to the safe answer — never accidentally allow seed reshuffling.
    expect(isResortBlockedAfterRoundOne("SOMETHING_NEW")).toBe(true);
  });
});
