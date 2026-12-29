import { describe, it, expect } from "vitest";
import {
  generateTeamBracket,
  generateTeamKoRoundPairings,
  advanceTeams,
  aggregateTeamMatchResults,
  type KoTeam,
  type KoTeamMatchResult,
  type TeamKoGameRow,
} from "../team-knockout";
import { resolveByes } from "../bracket";

// ─── Batch 06 audit: exact team-bracket matchup pins ────
//
// team-edge-cases.test.ts pins only COUNTS of byes/matches for odd fields.
// These tests pin the exact matchups and the pair-index slot namespace
// (commit b333bab: bye rows and match rows share the pair-index numbering,
// so R1 byes and matches never collide on koBracketSlot). Layouts hand-
// derived from the standard bracket for size 8: pairs (1v8)(4v5)(2v7)(3v6)
// — the same layout batch 05 verified for individual KO; teams reuse the
// identical bracket math via generateBracketFromPlayerIds.

function makeTeams(count: number): KoTeam[] {
  return Array.from({ length: count }, (_, i) => ({
    teamId: `t${i + 1}`,
    avgRating: 2000 - i * 100,
    seed: i + 1,
  }));
}

describe("team bracket exact matchups (pair-index slot namespace)", () => {
  it("2 teams: single final, slot 1", () => {
    const slots = generateTeamBracket(makeTeams(2));
    const round = generateTeamKoRoundPairings(slots, 1);
    expect(
      round.matches.map((m) => ({
        slot: m.slotNumber,
        home: m.homeTeamId,
        away: m.awayTeamId,
      })),
    ).toEqual([{ slot: 1, home: "t1", away: "t2" }]);
  });

  it("5 teams: byes to seeds 1-3 (slots 1/3/4), only real match is t4 vs t5 at slot 2", () => {
    const slots = generateTeamBracket(makeTeams(5));
    // Bracket order for size 8 is (1,8)(4,5)(2,7)(3,6); seeds 6-8 are empty:
    expect(slots.map((s) => s.playerId)).toEqual([
      "t1", null, "t4", "t5", "t2", null, "t3", null,
    ]);

    const { playableSlots, byeAdvancers } = resolveByes(slots);
    expect(byeAdvancers.map((b) => ({ slot: b.slotNumber, id: b.playerId }))).toEqual([
      { slot: 1, id: "t1" },
      { slot: 3, id: "t2" },
      { slot: 4, id: "t3" },
    ]);
    expect(playableSlots.map((s) => s.playerId)).toEqual(["t4", "t5"]);

    // R1 rows as the route persists them (full slots → matches + bye rows):
    const round = generateTeamKoRoundPairings(slots, 1);
    expect(
      round.matches.map((m) => ({
        slot: m.slotNumber,
        home: m.homeTeamId,
        away: m.awayTeamId,
      })),
    ).toEqual([
      { slot: 1, home: "t1", away: null },
      { slot: 2, home: "t4", away: "t5" },
      { slot: 3, home: "t2", away: null },
      { slot: 4, home: "t3", away: null },
    ]);
  });

  it("6 teams: byes to seeds 1-2, matches t4 vs t5 (slot 2) and t3 vs t6 (slot 4)", () => {
    const slots = generateTeamBracket(makeTeams(6));
    expect(slots.map((s) => s.playerId)).toEqual([
      "t1", null, "t4", "t5", "t2", null, "t3", "t6",
    ]);

    const round = generateTeamKoRoundPairings(slots, 1);
    expect(
      round.matches.map((m) => ({
        slot: m.slotNumber,
        home: m.homeTeamId,
        away: m.awayTeamId,
      })),
    ).toEqual([
      { slot: 1, home: "t1", away: null },
      { slot: 2, home: "t4", away: "t5" },
      { slot: 3, home: "t2", away: null },
      { slot: 4, home: "t3", away: "t6" },
    ]);
  });
});

// ─── advanceTeams armageddon flag: decisive results untouched ────
//
// The draw-odds rewrite must ONLY fire on exact aggregate equality. A mutant
// applying the swap unconditionally (or on inequality) would flip decisive
// armageddon results; nothing pinned that before — team-knockout.test.ts
// only covers the tied (0.5, 0.5) cell.

describe("advanceTeams armageddon mode with decisive results", () => {
  it("home win stays a home win under armageddon", () => {
    const results: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 1, awayScore: 0 },
    ];
    const { winners, losers, tiedMatches } = advanceTeams(results, {
      armageddon: true,
    });
    expect(winners).toEqual(["t1"]);
    expect(losers).toEqual(["t2"]);
    expect(tiedMatches).toEqual([]);
  });

  it("away win stays an away win under armageddon", () => {
    const results: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 0, awayScore: 1 },
    ];
    const { winners, losers } = advanceTeams(results, { armageddon: true });
    expect(winners).toEqual(["t2"]);
    expect(losers).toEqual(["t1"]);
  });

  it("without the armageddon flag a 0-0 (unplayed) match surfaces as tied, never as a silent away win", () => {
    const results: KoTeamMatchResult[] = [
      { slotNumber: 1, homeTeamId: "t1", awayTeamId: "t2", homeScore: 0, awayScore: 0 },
    ];
    const { winners, losers, tiedMatches } = advanceTeams(results);
    expect(winners).toEqual([]);
    expect(losers).toEqual([]);
    expect(tiedMatches).toHaveLength(1);
  });
});

// ─── Aggregation with unequal per-game totals ────────────
//
// Forfeited boards shrink a game's total points (e.g. a 4-board match where
// two away players no-show scores 2-0 over the played boards + forfeits).
// Aggregation must sum whatever each game actually yielded — no assumption
// that every game of a match distributes the same number of points.

describe("aggregateTeamMatchResults with unequal per-game totals", () => {
  it("sums games with different total points (forfeit-shortened game 2)", () => {
    const rows: TeamKoGameRow[] = [
      // Game 1: full 4-board match, T1 home, 2.5-1.5.
      { koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 2.5, awayScore: 1.5 },
      // Game 2: T2 home, only 2 points distributed (forfeits) — T2 wins 2-0.
      { koBracketSlot: 1, koMatchNumber: 2, homeTeamId: "T2", awayTeamId: "T1", homeScore: 2, awayScore: 0 },
    ];
    expect(aggregateTeamMatchResults(rows)).toEqual([
      { slotNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 2.5, awayScore: 3.5 },
    ]);
  });
});
