import { describe, expect, it } from "vitest";
import type { EncounterConfig } from "@/lib/encounter/config";
import { planResultEntries } from "../encounter-entry";
import { forcedWrites } from "../force-complete";
import { individualRoundStatusAfterEntry } from "../round-status";
import { fillRandomEncounters } from "@/lib/simulation/fill-encounters";
import { encounterState } from "@/lib/encounter/games";

const best: EncounterConfig = {
  games: 3, mode: "BEST_OF", drawsAllowed: true, points: { win: 1, draw: 0.5, loss: 0 }, scoring: "MATCH",
};
const fixed: EncounterConfig = { ...best, mode: "FIXED_GAMES" };
const open = { id: "p1", result: "NOT_PLAYED" as const, encounterResults: null };

describe("planResultEntries", () => {
  it("several games of one encounter in one request become one write", () => {
    expect(
      planResultEntries([open], [
        { pairingId: "p1", game: 1, result: "WHITE_WIN" },
        { pairingId: "p1", game: 2, result: "WHITE_WIN" },
      ], best),
    ).toMatchObject({
      ok: true,
      overrideCount: 0,
      writes: [{ pairingId: "p1", result: "WHITE_WIN", encounterResults: ["WHITE_WIN", "WHITE_WIN", "NOT_PLAYED"] }],
      changes: [{ game: 1 }, { game: 2 }],
    });
  });

  it("a corrected single game is an override, the encounter open again", () => {
    const row = { id: "p1", result: "WHITE_WIN" as const, encounterResults: ["WHITE_WIN", "WHITE_WIN", "NOT_PLAYED"] };
    expect(planResultEntries([row], [{ pairingId: "p1", game: 2, result: "BLACK_WIN" }], best)).toMatchObject({
      ok: true,
      overrideCount: 1,
      writes: [{ result: "NOT_PLAYED" }],
    });
  });

  it("a result without its game, or a game of an ordinary pairing, is refused", () => {
    expect(planResultEntries([open], [{ pairingId: "p1", result: "DRAW" }], best)).toEqual({ ok: false, error: { code: "encounterGameRequired" } });
    expect(planResultEntries([open], [{ pairingId: "p1", game: 1, result: "DRAW" }], null)).toEqual({ ok: false, error: { code: "encounterNotPlayedHere" } });
  });

  it("an ordinary round is written as before", () => {
    expect(planResultEntries([open], [{ pairingId: "p1", result: "DRAW" }], null)).toMatchObject({
      ok: true,
      writes: [{ pairingId: "p1", result: "DRAW" }],
    });
  });
});

describe("the round", () => {
  const round = { status: "PAIRED" as const, koTiebreakStage: null };
  const row = (encounterResults: unknown, result: "NOT_PLAYED" | "WHITE_WIN") => ({
    result, encounterResults, koBracketSlot: null, koMatchNumber: null, boardNumber: 1, whitePlayerId: "a", blackPlayerId: "b",
  });
  const tournament = { type: "SWISS" as const, koGamesPerMatch: null };

  it("starts with the first single game and completes only when every encounter is over", () => {
    const partial = row(["WHITE_WIN", "NOT_PLAYED", "NOT_PLAYED"], "NOT_PLAYED");
    const over = row(["WHITE_WIN", "WHITE_WIN", "NOT_PLAYED"], "WHITE_WIN");
    expect(individualRoundStatusAfterEntry(round, tournament, [partial, over])).toBe("IN_PROGRESS");
    expect(individualRoundStatusAfterEntry(round, tournament, [partial])).toBe("IN_PROGRESS");
    expect(individualRoundStatusAfterEntry(round, tournament, [over, over])).toBe("COMPLETED");
  });

  it("forced complete: the entered games stay, the needed ones get the result", () => {
    const rows = [{ id: "p1", encounterResults: ["WHITE_WIN", "NOT_PLAYED", "NOT_PLAYED"] }];
    expect(forcedWrites(rows, ["p1"], "DOUBLE_FORFEIT", fixed)).toEqual({
      ok: true,
      writes: [{ pairingId: "p1", result: "WHITE_WIN", encounterResults: ["WHITE_WIN", "DOUBLE_FORFEIT", "DOUBLE_FORFEIT"] }],
    });
    expect(forcedWrites(rows, ["p1"], "DOUBLE_FORFEIT", { ...fixed, drawsAllowed: false })).toEqual({
      ok: false,
      error: { code: "encounterDrawNotAllowed" },
    });
  });
});

describe("random results on a test copy", () => {
  const games = Array.from({ length: 40 }, (_, i) => ({
    id: `p${i}`, whiteRating: 2200, blackRating: 1400, result: "NOT_PLAYED" as const, hasBlack: true, encounterResults: null as unknown,
  }));

  it("finishes every encounter, a best-of no longer than needed, without draws when they are off", () => {
    const config = { ...best, drawsAllowed: false };
    const writes = fillRandomEncounters(games, { seed: 7 }, config);
    expect(writes).toHaveLength(40);
    for (const w of writes) {
      const state = encounterState(w.encounterResults, config);
      expect(state.finished).toBe(true);
      expect(w.result).toBe(state.result);
      expect(w.encounterResults).not.toContain("DRAW");
    }
    // The stronger player is the row's white player in every game, whatever the colour.
    expect(writes.filter((w) => w.result === "WHITE_WIN").length).toBeGreaterThan(35);
    expect(fillRandomEncounters(games, { seed: 7 }, config)).toEqual(writes);
  });

  it("keeps the games already entered, never touches a bye", () => {
    const writes = fillRandomEncounters(
      [{ ...games[0], encounterResults: ["BLACK_WIN", "NOT_PLAYED", "NOT_PLAYED"] }, { ...games[1], hasBlack: false, result: "BYE" as never }],
      { seed: 1 },
      fixed,
    );
    expect(writes).toHaveLength(1);
    expect(writes[0].encounterResults![0]).toBe("BLACK_WIN");
  });
});
