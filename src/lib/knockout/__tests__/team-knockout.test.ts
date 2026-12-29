import { describe, it, expect } from "vitest";
import {
  seedTeams,
  generateTeamBracket,
  generateTeamKoRoundPairings,
  advanceTeams,
  type KoTeam,
  type KoTeamMatchResult,
} from "../team-knockout";

function makeTeams(count: number): KoTeam[] {
  return Array.from({ length: count }, (_, i) => ({
    teamId: `t${i + 1}`,
    avgRating: 2000 - i * 100,
    seed: i + 1,
  }));
}

// ─── Team Seeding ───────────────────────────────────────

describe("seedTeams", () => {
  it("seeds by rating descending", () => {
    const teams: KoTeam[] = [
      { teamId: "t1", avgRating: 1500, seed: 1 },
      { teamId: "t2", avgRating: 2000, seed: 2 },
      { teamId: "t3", avgRating: 1800, seed: 3 },
    ];
    const seeded = seedTeams(teams, "BY_RATING");
    expect(seeded.map((t) => t.teamId)).toEqual(["t2", "t3", "t1"]);
  });

  it("returns same order for manual", () => {
    const teams = makeTeams(4);
    const seeded = seedTeams(teams, "MANUAL");
    expect(seeded.map((t) => t.teamId)).toEqual(["t1", "t2", "t3", "t4"]);
  });

  it("random returns all teams", () => {
    const teams = makeTeams(4);
    const seeded = seedTeams(teams, "RANDOM");
    expect(seeded).toHaveLength(4);
    const ids = seeded.map((t) => t.teamId).sort();
    expect(ids).toEqual(["t1", "t2", "t3", "t4"]);
  });
});

// ─── Team Bracket ───────────────────────────────────────

describe("generateTeamBracket", () => {
  it("generates bracket slots for 4 teams", () => {
    const teams = makeTeams(4);
    const slots = generateTeamBracket(teams);
    expect(slots).toHaveLength(4);
    // t1 vs t4, t2 vs t3 (by standard bracket seeding)
    expect(slots[0].playerId).toBe("t1");
    expect(slots[1].playerId).toBe("t4");
    expect(slots[2].playerId).toBe("t2");
    expect(slots[3].playerId).toBe("t3");
  });

  it("handles 3 teams with bye", () => {
    const teams = makeTeams(3);
    const slots = generateTeamBracket(teams);
    expect(slots).toHaveLength(4);
    // t1 gets bye
    expect(slots[0].playerId).toBe("t1");
    expect(slots[1].playerId).toBeNull();
  });
});

// ─── Team Round Pairings ────────────────────────────────

describe("generateTeamKoRoundPairings", () => {
  it("generates team matches from bracket slots", () => {
    const teams = makeTeams(4);
    const slots = generateTeamBracket(teams);
    const round = generateTeamKoRoundPairings(slots, 1);
    expect(round.matches).toHaveLength(2);
    expect(round.matches[0].homeTeamId).toBe("t1");
    expect(round.matches[0].awayTeamId).toBe("t4");
    expect(round.matches[1].homeTeamId).toBe("t2");
    expect(round.matches[1].awayTeamId).toBe("t3");
  });

  it("generates multi-game team matches", () => {
    const teams = makeTeams(2);
    const slots = generateTeamBracket(teams);
    const round = generateTeamKoRoundPairings(slots, 2);
    expect(round.matches).toHaveLength(2);
    expect(round.matches[0].matchNumber).toBe(1);
    expect(round.matches[1].matchNumber).toBe(2);
  });
});

// ─── Team Advancement ───────────────────────────────────

describe("advanceTeams", () => {
  it("advances team with higher score", () => {
    const results: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t4", homeScore: 3.5, awayScore: 0.5 },
      { slotNumber: 2, homeTeamId: "t2", awayTeamId: "t3", homeScore: 1, awayScore: 3 },
    ];
    const { winners, losers, nextSlots } = advanceTeams(results);
    expect(winners).toEqual(["t1", "t3"]);
    expect(losers).toEqual(["t4", "t2"]);
    expect(nextSlots).toHaveLength(2);
  });

  it("does NOT auto-advance the away team on a tied match", () => {
    const results: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 2, awayScore: 2 },
    ];
    const { winners, losers, tiedMatches } = advanceTeams(results);
    expect(winners).toEqual([]);
    expect(losers).toEqual([]);
    expect(tiedMatches).toHaveLength(1);
    expect(tiedMatches[0].homeTeamId).toBe("t1");
    expect(tiedMatches[0].awayTeamId).toBe("t2");
  });

  it("Armageddon mode: tied team match counts as away-team win (draw odds)", () => {
    // Team Armageddon: only the top board plays Armageddon, but the
    // aggregator sees the same shape (homeScore vs awayScore). Black/away
    // has draw odds.
    const results: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 0.5, awayScore: 0.5 },
    ];
    const { winners, tiedMatches } = advanceTeams(results, { armageddon: true });
    expect(winners).toEqual(["t2"]);
    expect(tiedMatches).toEqual([]);
  });

  it("assigns sequential slot numbers", () => {
    const results: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t4", homeScore: 3, awayScore: 1 },
      { slotNumber: 2, homeTeamId: "t2", awayTeamId: "t3", homeScore: 3, awayScore: 1 },
    ];
    const { nextSlots } = advanceTeams(results);
    expect(nextSlots.map((s) => s.slotNumber)).toEqual([1, 2]);
  });
});
