import { describe, it, expect } from "vitest";
import {
  seedTeams,
  generateTeamBracket,
  generateTeamKoRoundPairings,
  advanceTeams,
  type KoTeam,
  type KoTeamMatchResult,
} from "../team-knockout";
import { resolveByes } from "../bracket";

function makeTeams(count: number): KoTeam[] {
  return Array.from({ length: count }, (_, i) => ({
    teamId: `t${i + 1}`,
    avgRating: 2000 - i * 100,
    seed: i + 1,
  }));
}

// ─── Team Seeding Edge Cases ────────────────────────────

describe("seedTeams edge cases", () => {
  it("handles single team", () => {
    const teams = makeTeams(1);
    const seeded = seedTeams(teams, "BY_RATING");
    expect(seeded).toHaveLength(1);
    expect(seeded[0].teamId).toBe("t1");
  });

  it("handles teams with equal ratings", () => {
    const teams: KoTeam[] = [
      { teamId: "a", avgRating: 1500, seed: 1 },
      { teamId: "b", avgRating: 1500, seed: 2 },
      { teamId: "c", avgRating: 1500, seed: 3 },
    ];
    const seeded = seedTeams(teams, "BY_RATING");
    expect(seeded).toHaveLength(3);
    // All should be present
    const ids = seeded.map((t) => t.teamId).sort();
    expect(ids).toEqual(["a", "b", "c"]);
  });

  it("preserves team data through seeding", () => {
    // makeTeams(4) is already rating-descending, so BY_RATING keeps the
    // order; every team must keep its own avgRating and get seed = position.
    const teams = makeTeams(4);
    const seeded = seedTeams(teams, "BY_RATING");
    expect(seeded).toEqual([
      { teamId: "t1", avgRating: 2000, seed: 1 },
      { teamId: "t2", avgRating: 1900, seed: 2 },
      { teamId: "t3", avgRating: 1800, seed: 3 },
      { teamId: "t4", avgRating: 1700, seed: 4 },
    ]);
  });
});

// ─── Odd Team Counts ────────────────────────────────────

describe("odd team count bracket", () => {
  it("3 teams: 1 bye + 1 match", () => {
    const teams = makeTeams(3);
    const slots = generateTeamBracket(teams);
    const { playableSlots, byeAdvancers } = resolveByes(slots);
    expect(byeAdvancers).toHaveLength(1);
    expect(byeAdvancers[0].playerId).toBe("t1"); // top seed gets bye
    expect(playableSlots).toHaveLength(2);
  });

  it("5 teams: 3 byes + 1 match", () => {
    const teams = makeTeams(5);
    const slots = generateTeamBracket(teams);
    const { playableSlots, byeAdvancers } = resolveByes(slots);
    expect(byeAdvancers).toHaveLength(3); // top 3 seeds get byes
    expect(playableSlots).toHaveLength(2); // only 1 match
  });

  it("7 teams: 1 bye + 3 matches", () => {
    const teams = makeTeams(7);
    const slots = generateTeamBracket(teams);
    const { playableSlots, byeAdvancers } = resolveByes(slots);
    expect(byeAdvancers).toHaveLength(1); // only top seed gets bye
    expect(playableSlots).toHaveLength(6); // 3 matches
  });
});

// ─── Team Advancement Edge Cases ────────────────────────

describe("advanceTeams edge cases", () => {
  it("handles empty results", () => {
    const result = advanceTeams([]);
    expect(result.winners).toEqual([]);
    expect(result.losers).toEqual([]);
    expect(result.nextSlots).toEqual([]);
  });

  it("home wins with large margin", () => {
    const results: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 4, awayScore: 0 },
    ];
    const { winners } = advanceTeams(results);
    expect(winners).toEqual(["t1"]);
  });

  it("tie: surfaces tied match, no auto-winner by home/away", () => {
    const results: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 2, awayScore: 2 },
    ];
    const { winners, losers, tiedMatches } = advanceTeams(results);
    expect(winners).toEqual([]);
    expect(losers).toEqual([]);
    expect(tiedMatches).toHaveLength(1);
  });

  it("fractional board scores", () => {
    const results: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 2.5, awayScore: 1.5 },
    ];
    const { winners } = advanceTeams(results);
    expect(winners).toEqual(["t1"]);
  });
});

// ─── Team Multi-game Match ──────────────────────────────

describe("team multi-game round pairings", () => {
  it("generates correct number of matches for 4 teams with 2 games each", () => {
    const teams = makeTeams(4);
    const slots = generateTeamBracket(teams);
    const round = generateTeamKoRoundPairings(slots, 2);
    // 2 bracket matches × 2 games = 4 team matches
    expect(round.matches).toHaveLength(4);
  });

  it("alternates home/away for multi-game", () => {
    const teams = makeTeams(2);
    const slots = generateTeamBracket(teams);
    const round = generateTeamKoRoundPairings(slots, 2);
    expect(round.matches).toHaveLength(2);
    // Game 1: t1 home
    expect(round.matches[0].homeTeamId).toBe("t1");
    expect(round.matches[0].awayTeamId).toBe("t2");
    // Game 2: t2 home (alternated)
    expect(round.matches[1].homeTeamId).toBe("t2");
    expect(round.matches[1].awayTeamId).toBe("t1");
  });
});
