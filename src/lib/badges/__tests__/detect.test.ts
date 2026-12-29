import { describe, it, expect } from "vitest";
import { detectBadges } from "../detect";
import { BADGE_CATALOG, SHIPPED_BADGE_TYPES, MIN_GAMES_PER_TOURNAMENT_BADGE } from "../catalog";
import type { AggregatedTournament } from "@/lib/profile/aggregate";

function tournament(overrides: Partial<AggregatedTournament>): AggregatedTournament {
  return {
    tournamentId: "t1",
    tournamentName: "Test",
    tournamentDate: new Date("2026-01-01"),
    playerId: "p1",
    playerName: "Player",
    totalGames: 7,
    wins: 0,
    draws: 0,
    losses: 0,
    ratingOld: 1500,
    ratingNew: null,
    delta: null,
    movedOut: false,
    movedTo: null,
    completed: true,
    withdrawn: false,
    forfeited: 0,
    roundsHeld: 7,
    roundsPlayed: 7,
    ...overrides,
  };
}

describe("detectBadges — PERFECT_SCORE", () => {
  it("emitted when all wins, no draws/losses", () => {
    const out = detectBadges([tournament({ totalGames: 7, wins: 7 })]);
    expect(out.find((b) => b.type === "PERFECT_SCORE")).toBeDefined();
    expect(out.find((b) => b.type === "PERFECT_SCORE")?.payload.tournamentId).toBe("t1");
  });

  it("not emitted when at least one draw", () => {
    const out = detectBadges([tournament({ totalGames: 7, wins: 6, draws: 1 })]);
    expect(out.find((b) => b.type === "PERFECT_SCORE")).toBeUndefined();
  });

  it("not emitted when at least one loss", () => {
    const out = detectBadges([tournament({ totalGames: 7, wins: 6, losses: 1 })]);
    expect(out.find((b) => b.type === "PERFECT_SCORE")).toBeUndefined();
  });

  it("not emitted with zero games", () => {
    const out = detectBadges([tournament({ totalGames: 0, wins: 0 })]);
    expect(out.find((b) => b.type === "PERFECT_SCORE")).toBeUndefined();
  });

  // The same minimum of over-the-board games as NO_FORFEITS (one catalogue
  // constant), and every round of the tournament played and won: a team
  // reserve who won the one board they played, or a player with a bye, an
  // absence or a forfeit win, has not won the tournament game by game.
  const min = MIN_GAMES_PER_TOURNAMENT_BADGE;

  it(`needs at least ${5} games over the board`, () => {
    expect(min).toBe(5);
    const out = detectBadges([tournament({ totalGames: min - 1, wins: min - 1, roundsHeld: min - 1, roundsPlayed: min - 1 })]);
    expect(out.find((b) => b.type === "PERFECT_SCORE")).toBeUndefined();
    const ok = detectBadges([tournament({ totalGames: min, wins: min, roundsHeld: min, roundsPlayed: min })]);
    expect(ok.find((b) => b.type === "PERFECT_SCORE")).toBeDefined();
  });

  it.each([
    ["a bye (a round without a game)", { totalGames: 6, wins: 6, roundsHeld: 7, roundsPlayed: 6 }],
    ["an absence (a team reserve who sat out rounds)", { totalGames: 1, wins: 1, roundsHeld: 7, roundsPlayed: 1 }],
    ["a forfeit win (the round not played over the board)", { totalGames: 6, wins: 6, roundsHeld: 7, roundsPlayed: 6 }],
  ])("not emitted with %s", (_label, over) => {
    const out = detectBadges([tournament(over)]);
    expect(out.find((b) => b.type === "PERFECT_SCORE")).toBeUndefined();
  });
});

describe("detectBadges — IRON_PLAYER tiers", () => {
  it("9 tournaments → no iron player", () => {
    const ts = Array.from({ length: 9 }, (_, i) =>
      tournament({ tournamentId: `t${i}` })
    );
    const out = detectBadges(ts);
    expect(out.find((b) => b.type === "IRON_PLAYER_10")).toBeUndefined();
  });

  it("10 tournaments → IRON_PLAYER_10 only", () => {
    const ts = Array.from({ length: 10 }, (_, i) =>
      tournament({ tournamentId: `t${i}` })
    );
    const out = detectBadges(ts);
    expect(out.find((b) => b.type === "IRON_PLAYER_10")).toBeDefined();
    expect(out.find((b) => b.type === "IRON_PLAYER_25")).toBeUndefined();
  });

  it("25 tournaments → IRON_PLAYER_25 only (not 10)", () => {
    const ts = Array.from({ length: 25 }, (_, i) =>
      tournament({ tournamentId: `t${i}` })
    );
    const out = detectBadges(ts);
    expect(out.find((b) => b.type === "IRON_PLAYER_25")).toBeDefined();
    expect(out.find((b) => b.type === "IRON_PLAYER_10")).toBeUndefined();
  });

  it("50 tournaments → IRON_PLAYER_50 only (not 25, not 10)", () => {
    const ts = Array.from({ length: 50 }, (_, i) =>
      tournament({ tournamentId: `t${i}` })
    );
    const out = detectBadges(ts);
    expect(out.find((b) => b.type === "IRON_PLAYER_50")).toBeDefined();
    expect(out.find((b) => b.type === "IRON_PLAYER_25")).toBeUndefined();
    expect(out.find((b) => b.type === "IRON_PLAYER_10")).toBeUndefined();
  });
});

// Only finished tournaments in which the player played at least one game
// count: an entry of a running tournament, or one without a game (absent
// throughout, a reserve never used), is not a tournament played.
describe("detectBadges — cumulative badges count finished tournaments with a game", () => {
  it("IRON_PLAYER_10: a running tournament does not count", () => {
    const ts = [
      ...Array.from({ length: 9 }, (_, i) => tournament({ tournamentId: `t${i}` })),
      tournament({ tournamentId: "running", completed: false }),
    ];
    expect(detectBadges(ts).find((b) => b.type === "IRON_PLAYER_10")).toBeUndefined();
  });

  it("IRON_PLAYER_10: a tournament without a game does not count", () => {
    const ts = [
      ...Array.from({ length: 9 }, (_, i) => tournament({ tournamentId: `t${i}` })),
      tournament({ tournamentId: "empty", totalGames: 0 }),
    ];
    expect(detectBadges(ts).find((b) => b.type === "IRON_PLAYER_10")).toBeUndefined();
  });

  it("CENTURION: the games of a running tournament do not count", () => {
    const ts = [
      tournament({ tournamentId: "a", totalGames: 90 }),
      tournament({ tournamentId: "running", totalGames: 10, completed: false }),
    ];
    expect(detectBadges(ts).find((b) => b.type === "CENTURION")).toBeUndefined();
  });
});

describe("detectBadges — CENTURION", () => {
  it("99 cumulative games → no centurion", () => {
    const ts = [
      tournament({ tournamentId: "a", totalGames: 50, wins: 50 }),
      tournament({ tournamentId: "b", totalGames: 49, wins: 49 }),
    ];
    const out = detectBadges(ts);
    expect(out.find((b) => b.type === "CENTURION")).toBeUndefined();
  });

  it("100 cumulative games → CENTURION", () => {
    const ts = [
      tournament({ tournamentId: "a", totalGames: 50 }),
      tournament({ tournamentId: "b", totalGames: 50 }),
    ];
    const out = detectBadges(ts);
    expect(out.find((b) => b.type === "CENTURION")).toBeDefined();
  });
});

describe("detectBadges — empty input", () => {
  it("returns no badges", () => {
    expect(detectBadges([])).toEqual([]);
  });
});

describe("detectBadges — a player moved within an event (Phase 4 move)", () => {
  // A's withdrawn row (movedOut) keeps its games but is not a tournament of its own.
  it("IRON_PLAYER counts tournaments, not moved-out rows: 9 tournaments + 1 moved-out row → no badge", () => {
    const entries = [
      ...Array.from({ length: 9 }, (_, i) => tournament({ tournamentId: `t${i}`, totalGames: 0 })),
      tournament({ tournamentId: "a", totalGames: 0, movedOut: true, movedTo: { tournamentId: "b", tournamentName: "B" } }),
    ];
    expect(detectBadges(entries).find((b) => b.type === "IRON_PLAYER_10")).toBeUndefined();
  });

  it("no PERFECT_SCORE for a moved-out row's partial tournament", () => {
    const partial = tournament({ tournamentId: "a", totalGames: 2, wins: 2, movedOut: true });
    expect(detectBadges([partial]).find((b) => b.type === "PERFECT_SCORE")).toBeUndefined();
  });

  it("the moved-out row's games still count toward CENTURION", () => {
    const entries = [
      tournament({ tournamentId: "a", totalGames: 60, wins: 30, losses: 30, movedOut: true }),
      tournament({ tournamentId: "b", totalGames: 40, wins: 20, losses: 20 }),
    ];
    expect(detectBadges(entries).find((b) => b.type === "CENTURION")).toBeDefined();
  });
});

describe("detectBadges — per-tournament badges need a finished tournament", () => {
  it("no PERFECT_SCORE while the tournament runs", () => {
    const out = detectBadges([tournament({ totalGames: 3, wins: 3, completed: false })]);
    expect(out.find((b) => b.type === "PERFECT_SCORE")).toBeUndefined();
  });

  it("no PERFECT_SCORE for a player who withdrew", () => {
    const out = detectBadges([tournament({ totalGames: 3, wins: 3, withdrawn: true })]);
    expect(out.find((b) => b.type === "PERFECT_SCORE")).toBeUndefined();
  });

  it("no PERFECT_SCORE with a forfeited game (a forfeit loss is a loss)", () => {
    const out = detectBadges([tournament({ totalGames: 6, wins: 6, forfeited: 1 })]);
    expect(out.find((b) => b.type === "PERFECT_SCORE")).toBeUndefined();
  });
});

describe("detectBadges — NO_FORFEITS", () => {
  const min = BADGE_CATALOG.NO_FORFEITS.threshold!;

  it("its minimum is the catalogue's one constant, shared with PERFECT_SCORE", () => {
    expect(min).toBe(MIN_GAMES_PER_TOURNAMENT_BADGE);
    expect(BADGE_CATALOG.PERFECT_SCORE.threshold).toBe(MIN_GAMES_PER_TOURNAMENT_BADGE);
  });

  it(`a finished tournament with at least ${5} games over the board and no forfeited game`, () => {
    expect(min).toBe(5);
    const out = detectBadges([tournament({ tournamentId: "t9", totalGames: min, wins: 1, draws: 2, losses: 2 })]);
    expect(out.filter((b) => b.type === "NO_FORFEITS")).toEqual([
      { type: "NO_FORFEITS", payload: { tournamentId: "t9" } },
    ]);
  });

  it.each([
    ["a forfeited game", { forfeited: 1 }],
    ["fewer games than the minimum", { totalGames: min - 1 }],
    ["a tournament still running", { completed: false }],
    ["a withdrawal", { withdrawn: true }],
    ["a moved-out row", { movedOut: true }],
  ])("not with %s", (_label, over) => {
    const out = detectBadges([tournament({ totalGames: min, wins: min, ...over })]);
    expect(out.find((b) => b.type === "NO_FORFEITS")).toBeUndefined();
  });
});

describe("the badge catalogue", () => {
  it("the cumulative thresholds are the detector's", () => {
    expect(BADGE_CATALOG.IRON_PLAYER_10.threshold).toBe(10);
    expect(BADGE_CATALOG.IRON_PLAYER_25.threshold).toBe(25);
    expect(BADGE_CATALOG.IRON_PLAYER_50.threshold).toBe(50);
    expect(BADGE_CATALOG.CENTURION.threshold).toBe(100);
  });

  it("offers the six detected types; the other nine stay in the enum, not shipped", () => {
    expect(SHIPPED_BADGE_TYPES).toEqual([
      "PERFECT_SCORE",
      "NO_FORFEITS",
      "IRON_PLAYER_10",
      "IRON_PLAYER_25",
      "IRON_PLAYER_50",
      "CENTURION",
    ]);
    expect(Object.values(BADGE_CATALOG).filter((b) => !b.shipped)).toHaveLength(9);
  });

  it("the detector emits shipped types only", () => {
    const many = Array.from({ length: 60 }, (_, i) =>
      tournament({ tournamentId: `t${i}`, totalGames: 7, wins: 7 }),
    );
    for (const b of detectBadges(many)) expect(SHIPPED_BADGE_TYPES).toContain(b.type);
  });
});
