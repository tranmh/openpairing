import { describe, it, expect } from "vitest";
import {
  aggregateTeamMatchResults,
  advanceTeams,
  generateTeamKoRoundPairings,
  type TeamKoGameRow,
} from "../team-knockout";
import type { KoBracketSlot } from "../types";

// Multi-game team KO matches alternate home/away per game (pinned by
// team-edge-cases.test.ts: game 2 has the teams swapped). Aggregation must
// reattribute each game's home/away score to the game-1 identities — a
// naive `homeScore += tp.homeScore` credits game-2's home score to game-1's
// home team and can advance the wrong team.

function row(partial: Partial<TeamKoGameRow> & Pick<TeamKoGameRow, "homeTeamId">): TeamKoGameRow {
  return {
    koBracketSlot: 1,
    koMatchNumber: 1,
    awayTeamId: null,
    homeScore: 0,
    awayScore: 0,
    ...partial,
  };
}

describe("aggregateTeamMatchResults", () => {
  it("reattributes game-2 scores by who was home THAT game (2-game match)", () => {
    // koGamesPerMatch=2, 4 boards.
    // Game 1: T1 home, wins 3-1. Game 2: T2 home, wins 4-0.
    // True aggregate: T1 = 3+0 = 3, T2 = 1+4 = 5 → T2 advances.
    const rows: TeamKoGameRow[] = [
      row({ koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 3, awayScore: 1 }),
      row({ koBracketSlot: 1, koMatchNumber: 2, homeTeamId: "T2", awayTeamId: "T1", homeScore: 4, awayScore: 0 }),
    ];

    const results = aggregateTeamMatchResults(rows);

    expect(results).toEqual([
      { slotNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 3, awayScore: 5 },
    ]);

    const advanced = advanceTeams(results);
    expect(advanced.winnersBySlot).toEqual([{ slotNumber: 1, winnerId: "T2" }]);
    expect(advanced.losers).toEqual(["T1"]);
    expect(advanced.tiedMatches).toEqual([]);
  });

  it("handles a 3-game match (game 3 flips home back to game-1's home team)", () => {
    // Game 1: T1 home 3-1. Game 2: T2 home 4-0. Game 3: T1 home 2.5-1.5.
    // True aggregate: T1 = 3 + 0 + 2.5 = 5.5, T2 = 1 + 4 + 1.5 = 6.5.
    const rows: TeamKoGameRow[] = [
      row({ koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 3, awayScore: 1 }),
      row({ koBracketSlot: 1, koMatchNumber: 2, homeTeamId: "T2", awayTeamId: "T1", homeScore: 4, awayScore: 0 }),
      row({ koBracketSlot: 1, koMatchNumber: 3, homeTeamId: "T1", awayTeamId: "T2", homeScore: 2.5, awayScore: 1.5 }),
    ];

    const results = aggregateTeamMatchResults(rows);

    expect(results).toEqual([
      { slotNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 5.5, awayScore: 6.5 },
    ]);
    expect(advanceTeams(results).winnersBySlot).toEqual([
      { slotNumber: 1, winnerId: "T2" },
    ]);
  });

  it("anchors on koMatchNumber, not on DB row order (shuffled input)", () => {
    // Same scenario as the 2-game test but game 2 arrives first — the DB
    // query has no orderBy, so row order is unspecified. The anchor must be
    // the game-1 row (lowest koMatchNumber), not whichever row comes first.
    const rows: TeamKoGameRow[] = [
      row({ koBracketSlot: 1, koMatchNumber: 2, homeTeamId: "T2", awayTeamId: "T1", homeScore: 4, awayScore: 0 }),
      row({ koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 3, awayScore: 1 }),
    ];

    const results = aggregateTeamMatchResults(rows);

    expect(results).toEqual([
      { slotNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 3, awayScore: 5 },
    ]);
  });

  it("aggregates multiple slots independently and returns them sorted by slot", () => {
    const rows: TeamKoGameRow[] = [
      // Slot 2, shuffled: game 2 first.
      row({ koBracketSlot: 2, koMatchNumber: 2, homeTeamId: "T4", awayTeamId: "T3", homeScore: 1, awayScore: 3 }),
      // Slot 1: T2 wins on aggregate despite T1 leading game 1.
      row({ koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 3, awayScore: 1 }),
      row({ koBracketSlot: 2, koMatchNumber: 1, homeTeamId: "T3", awayTeamId: "T4", homeScore: 2, awayScore: 2 }),
      row({ koBracketSlot: 1, koMatchNumber: 2, homeTeamId: "T2", awayTeamId: "T1", homeScore: 4, awayScore: 0 }),
    ];

    const results = aggregateTeamMatchResults(rows);

    expect(results).toEqual([
      { slotNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 3, awayScore: 5 },
      { slotNumber: 2, homeTeamId: "T3", awayTeamId: "T4", homeScore: 5, awayScore: 3 },
    ]);
  });

  it("skips bye rows (null awayTeamId) and rows without a bracket slot", () => {
    const rows: TeamKoGameRow[] = [
      row({ koBracketSlot: 1, koMatchNumber: 1, homeTeamId: "T1", awayTeamId: null, homeScore: 4, awayScore: 0 }),
      row({ koBracketSlot: null, koMatchNumber: 1, homeTeamId: "T2", awayTeamId: "T3", homeScore: 2, awayScore: 2 }),
      row({ koBracketSlot: 2, koMatchNumber: 1, homeTeamId: "T4", awayTeamId: "T5", homeScore: 3, awayScore: 1 }),
    ];

    expect(aggregateTeamMatchResults(rows)).toEqual([
      { slotNumber: 2, homeTeamId: "T4", awayTeamId: "T5", homeScore: 3, awayScore: 1 },
    ]);
  });

  it("treats a null koMatchNumber as game 1 (legacy single-game rows)", () => {
    const rows: TeamKoGameRow[] = [
      row({ koBracketSlot: 1, koMatchNumber: null, homeTeamId: "T1", awayTeamId: "T2", homeScore: 3, awayScore: 1 }),
    ];

    expect(aggregateTeamMatchResults(rows)).toEqual([
      { slotNumber: 1, homeTeamId: "T1", awayTeamId: "T2", homeScore: 3, awayScore: 1 },
    ]);
  });

  it("matches the alternation actually produced by generateTeamKoRoundPairings", () => {
    // End-to-end consistency: generate a 2-game match, score each game from
    // the perspective the generator emitted, and verify the aggregate.
    const slots: KoBracketSlot[] = [
      { slotNumber: 1, playerId: "T1", seed: 1 },
      { slotNumber: 2, playerId: "T2", seed: 2 },
    ];
    const round = generateTeamKoRoundPairings(slots, 2);
    expect(round.matches).toHaveLength(2);
    const [g1, g2] = round.matches;
    // Pinned elsewhere too: game 2 swaps home/away.
    expect(g2.homeTeamId).toBe(g1.awayTeamId);
    expect(g2.awayTeamId).toBe(g1.homeTeamId);

    // Game 1: home side wins 3-1. Game 2: home side wins 4-0.
    const rows: TeamKoGameRow[] = [
      row({ koBracketSlot: g1.slotNumber, koMatchNumber: g1.matchNumber, homeTeamId: g1.homeTeamId, awayTeamId: g1.awayTeamId, homeScore: 3, awayScore: 1 }),
      row({ koBracketSlot: g2.slotNumber, koMatchNumber: g2.matchNumber, homeTeamId: g2.homeTeamId, awayTeamId: g2.awayTeamId, homeScore: 4, awayScore: 0 }),
    ];

    const results = aggregateTeamMatchResults(rows);
    expect(results).toHaveLength(1);
    expect(results[0].homeTeamId).toBe(g1.homeTeamId);
    expect(results[0].awayTeamId).toBe(g1.awayTeamId);
    expect(results[0].homeScore).toBe(3); // g1 home won its game only
    expect(results[0].awayScore).toBe(5); // 1 (as away in g1) + 4 (as home in g2)

    const advanced = advanceTeams(results);
    expect(advanced.winnersBySlot).toEqual([
      { slotNumber: 1, winnerId: g1.awayTeamId },
    ]);
  });
});
