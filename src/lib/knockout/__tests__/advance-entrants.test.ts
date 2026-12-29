import { describe, expect, test } from "vitest";
import { advanceEntrants, advancePlayers } from "../advancement";
import { advanceTeams } from "../team-knockout";

interface Match {
  slot: number;
  a: string;
  b: string;
  sa: number;
  sb: number;
}

const sides = (m: Match) => ({ slotNumber: m.slot, aId: m.a, aScore: m.sa, bId: m.b, bScore: m.sb });

describe("advanceEntrants", () => {
  const matches: Match[] = [
    { slot: 1, a: "x1", b: "y1", sa: 2, sb: 0 },
    { slot: 2, a: "x2", b: "y2", sa: 1, sb: 1 },
    { slot: 3, a: "x3", b: "y3", sa: 0.5, sb: 1.5 },
  ];

  test("decided matches advance in match order, a level one comes back as the caller's object", () => {
    const result = advanceEntrants(matches, sides);
    expect(result.winners).toEqual(["x1", "y3"]);
    expect(result.losers).toEqual(["y1", "x3"]);
    expect(result.winnersBySlot).toEqual([
      { slotNumber: 1, winnerId: "x1" },
      { slotNumber: 3, winnerId: "y3" },
    ]);
    expect(result.nextSlots).toEqual([
      { slotNumber: 1, playerId: "x1", seed: 0 },
      { slotNumber: 2, playerId: "y3", seed: 0 },
    ]);
    expect(result.tiedMatches).toEqual([matches[1]]);
    expect(result.tiedMatches[0]).toBe(matches[1]);
  });

  test("Armageddon: a level match goes to side B", () => {
    const result = advanceEntrants(matches, sides, { armageddon: true });
    expect(result.winners).toEqual(["x1", "y2", "y3"]);
    expect(result.tiedMatches).toEqual([]);
  });

  test("the player and team adapters read their sides", () => {
    expect(
      advancePlayers([{ slotNumber: 4, playerAId: "a", playerBId: "b", playerAScore: 0, playerBScore: 1 }]).winnersBySlot,
    ).toEqual([{ slotNumber: 4, winnerId: "b" }]);
    expect(
      advanceTeams([{ slotNumber: 4, homeTeamId: "h", awayTeamId: "w", homeScore: 3, awayScore: 1 }]).winnersBySlot,
    ).toEqual([{ slotNumber: 4, winnerId: "h" }]);
  });
});
