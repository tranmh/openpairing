import { describe, it, expect } from "vitest";
import { trimList, trimPlayer, trimRound, trimStandings, trimTournament } from "../trim";

describe("trimTournament", () => {
  it("keeps key fields and replaces nested rows with counts", () => {
    const out = trimTournament({
      id: "t1",
      name: "Open",
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 7,
      registrationToken: "secret",
      remarks: null,
      players: [{ active: true }, { active: false }, { active: true }],
      teams: [],
      roundsList: [{ roundNumber: 1, status: "COMPLETED", id: "r1", createdAt: "x" }],
      tiebreakConfigs: [{ type: "BUCHHOLZ", priority: 1 }],
      createdBy: { name: "Arb", email: "a@b" },
    });
    expect(out).toEqual({
      id: "t1",
      name: "Open",
      type: "SWISS",
      status: "IN_PROGRESS",
      rounds: 7,
      playerCount: 3,
      activePlayerCount: 2,
      teamCount: 0,
      roundsList: [{ roundNumber: 1, status: "COMPLETED" }],
      tiebreaks: ["BUCHHOLZ"],
      createdBy: "Arb",
    });
  });

  it("keeps the KO, chess960, pairing-engine and result-entry settings", () => {
    const settings = {
      koBracketFormat: "DOUBLE_ELIMINATION",
      koGrandFinalMode: "BRACKET_RESET",
      koGamesPerMatch: 2,
      koSeedingMethod: "BY_RATING",
      chess960: true,
      chess960Mode: "ROUND",
      pairingEngine: "BBP",
      pairingAlgorithm: "DUTCH",
      resultEntryMode: "BOTH_CONFIRM",
    };
    expect(trimTournament({ id: "t1", type: "KNOCKOUT", grandFinalMode: "ignored", ...settings })).toEqual({
      id: "t1",
      type: "KNOCKOUT",
      ...settings,
    });
  });

  // docs/plans/arbiter-flexibility.md, Phase 6: an agent must tell a test copy.
  it("keeps the visibility, the test-copy flag and the original", () => {
    expect(
      trimTournament({ id: "t9", visibility: "DRAFT", isTestCopy: true, testCopyOfId: "t1" }),
    ).toEqual({ id: "t9", visibility: "DRAFT", isTestCopy: true, testCopyOfId: "t1" });
    // A real tournament keeps `isTestCopy: false`; a null original is compacted away.
    expect(trimTournament({ id: "t1", isTestCopy: false, testCopyOfId: null })).toEqual({
      id: "t1",
      isTestCopy: false,
    });
  });

  it("tolerates missing fields and non-objects", () => {
    expect(trimTournament({})).toEqual({});
    expect(trimTournament(null)).toBeNull();
    expect(trimTournament("x")).toBe("x");
  });
});

describe("trimPlayer", () => {
  it("drops PII/noise and derives birthYear", () => {
    expect(
      trimPlayer({
        id: "p1",
        name: "A",
        email: "a@b",
        claimCode: "c",
        startingRank: 1,
        ratingNational: 1800,
        birthDate: "2001-05-03T00:00:00.000Z",
        active: true,
        group: null,
      }),
    ).toEqual({ id: "p1", name: "A", startingRank: 1, ratingNational: 1800, birthYear: 2001, active: true });
  });

  it("trimList maps arrays and passes others through", () => {
    expect(trimList([{ id: "a", email: "x" }], trimPlayer)).toEqual([{ id: "a" }]);
    expect(trimList({ error: "x" }, trimPlayer)).toEqual({ error: "x" });
  });
});

describe("trimRound", () => {
  it("compacts an individual round", () => {
    const out = trimRound({
      id: "r1",
      roundNumber: 2,
      status: "PAIRED",
      createdAt: "x",
      pairings: [
        {
          id: "p1",
          boardNumber: 1,
          result: "NOT_PLAYED",
          isManual: false,
          koBracketSlot: null,
          whitePlayerId: "a",
          blackPlayerId: "b",
          whitePlayer: { id: "a", name: "A", ratingNational: 1900, ratingInternational: 0, startingRank: 1 },
          blackPlayer: { id: "b", name: "B", ratingNational: 1800, ratingInternational: 1850, startingRank: 2 },
          broadcastGame: { id: "g1", status: "LIVE" },
        },
        { id: "p2", boardNumber: 2, result: "BYE", whitePlayerId: "c", blackPlayerId: null, whitePlayer: { id: "c", name: "C" }, blackPlayer: null },
      ],
    });
    expect(out).toEqual({
      id: "r1",
      roundNumber: 2,
      status: "PAIRED",
      kind: "individual",
      pairings: [
        {
          id: "p1",
          board: 1,
          white: { id: "a", name: "A", ratingNational: 1900, ratingInternational: 0, startingRank: 1 },
          black: { id: "b", name: "B", ratingNational: 1800, ratingInternational: 1850, startingRank: 2 },
          result: "NOT_PLAYED",
          broadcastGameId: "g1",
        },
        { id: "p2", board: 2, white: { id: "c", name: "C" }, result: "BYE" },
      ],
    });
  });

  it("compacts a team round with boards", () => {
    const out = trimRound({
      roundNumber: 1,
      status: "IN_PROGRESS",
      pairings: [],
      teamPairings: [
        {
          id: "tp1",
          homeScore: 1.5,
          awayScore: 0.5,
          isForfeit: false,
          homeTeam: { id: "h", name: "Home", shortName: "H", members: [{ id: "m", teamId: "h", playerId: "x", boardNumber: 1, player: { id: "x", name: "X", ratingNational: 1800 } }] },
          awayTeam: { id: "w", name: "Away", shortName: null, members: [] },
          boardPairings: [
            { id: "b1", boardNumber: 1, result: "WHITE_WIN", whitePlayer: { id: "x", name: "X" }, blackPlayer: { id: "y", name: "Y" }, broadcastGame: { id: "g7", status: "LIVE" } },
          ],
        },
      ],
    });
    expect(out).toEqual({
      roundNumber: 1,
      status: "IN_PROGRESS",
      kind: "team",
      matches: [
        {
          id: "tp1",
          home: { id: "h", name: "Home", shortName: "H", members: [{ playerId: "x", board: 1, name: "X" }] },
          away: { id: "w", name: "Away", members: [] },
          homeScore: 1.5,
          awayScore: 0.5,
          boards: [{ id: "b1", board: 1, white: { id: "x", name: "X" }, black: { id: "y", name: "Y" }, result: "WHITE_WIN", broadcastGameId: "g7" }],
        },
      ],
    });
  });

  it("keeps a league match's report state and the boards' official results (final review)", () => {
    const out = trimRound({
      roundNumber: 1,
      pairings: [],
      teamPairings: [
        {
          id: "tp1",
          homeScore: 2,
          awayScore: 0,
          reportStatus: "APPROVED",
          boardPairings: [{ id: "b1", boardNumber: 1, result: "DRAW", officialResult: "WHITE_FORFEIT_WIN" }],
        },
        { id: "tp2", homeScore: 0, awayScore: 0, reportStatus: "OPEN", boardPairings: [] },
      ],
    }) as { matches: Record<string, unknown>[] };
    expect(out.matches[0]).toMatchObject({ reportStatus: "APPROVED", boards: [{ result: "DRAW", officialResult: "WHITE_FORFEIT_WIN" }] });
    expect(out.matches[1]).not.toHaveProperty("reportStatus");
  });

  it("keeps a league match's own date and postponed marker, drops them when unset", () => {
    const out = trimRound({
      roundNumber: 3,
      pairings: [],
      teamPairings: [
        { id: "tp1", scheduledAt: "2027-02-07T13:00:00.000Z", postponedFrom: "2027-01-17T13:00:00.000Z", boardPairings: [] },
        { id: "tp2", scheduledAt: null, postponedFrom: null, boardPairings: [] },
      ],
    }) as { matches: Record<string, unknown>[] };
    expect(out.matches[0]).toMatchObject({ id: "tp1", scheduledAt: "2027-02-07T13:00:00.000Z", postponedFrom: "2027-01-17T13:00:00.000Z" });
    expect(out.matches[1]).not.toHaveProperty("scheduledAt");
    expect(out.matches[1]).not.toHaveProperty("postponedFrom");
  });

  it("treats a present but empty teamPairings array as a team round", () => {
    // Team tournaments always get the key (the route includes it only for team types).
    expect(trimRound({ roundNumber: 2, status: "PAIRED", pairings: [], teamPairings: [] })).toEqual({
      roundNumber: 2,
      status: "PAIRED",
      kind: "team",
      matches: [],
    });
  });

  it("tolerates a round without pairings", () => {
    expect(trimRound({ roundNumber: 1 })).toEqual({ roundNumber: 1, kind: "individual", pairings: [] });
    expect(trimRound(undefined)).toBeUndefined();
  });
});

describe("trimStandings", () => {
  it("folds tiebreaks into tb keyed by abbreviation", () => {
    const out = trimStandings({
      rows: [
        {
          rank: 1,
          playerId: "a",
          name: "A",
          rating: 2000,
          currentRating: 2010,
          startingRank: 3,
          score: 4.5,
          tiebreaks: [
            { type: "BUCHHOLZ", value: 20 },
            { type: "SONNEBORN_BERGER", value: 15.25 },
          ],
          dwz: { delta: 3 },
        },
      ],
      tiebreakColumns: [
        { type: "BUCHHOLZ", abbreviation: "BH" },
        { type: "SONNEBORN_BERGER", abbreviation: "SB" },
      ],
      ratingPreviewOrder: "DWZ_FIRST",
    });
    expect(out).toEqual({
      rows: [{ rank: 1, playerId: "a", name: "A", rating: 2000, score: 4.5, tb: { BH: 20, SB: 15.25 } }],
      tiebreakColumns: ["BH", "SB"],
    });
  });

  it("handles team rows, WAM groups and knockout entries", () => {
    expect(
      trimStandings({
        variant: "team",
        rows: [{ rank: 1, teamId: "t", name: "T", shortName: null, averageRating: 1900, matchPoints: 4, gamePoints: 7, tiebreaks: [] }],
        tiebreakColumns: [],
      }),
    ).toEqual({
      variant: "team",
      rows: [{ rank: 1, teamId: "t", name: "T", averageRating: 1900, matchPoints: 4, gamePoints: 7, tb: {} }],
      tiebreakColumns: [],
    });
    expect(
      trimStandings({
        groups: [{ groupName: "A", rows: [{ rank: 1, playerId: "p", name: "P", score: 2, tiebreaks: [{ type: "X", value: 1 }] }], tiebreakColumns: [] }],
      }),
    ).toEqual({
      groups: [{ groupName: "A", rows: [{ rank: 1, playerId: "p", name: "P", score: 2, tb: { X: 1 } }], tiebreakColumns: [] }],
    });
    expect(
      trimStandings({ entries: [{ rank: 1, playerId: "p", playerName: "P", eliminatedInRound: null }], isComplete: false }),
    ).toEqual({ entries: [{ rank: 1, playerId: "p", playerName: "P" }], isComplete: false });
  });

  it("trims the nested table of WAM groups (groups[].standings)", () => {
    const out = trimStandings({
      groups: [
        {
          groupName: "A",
          playerCount: 6,
          totalRounds: 5,
          completedRounds: 2,
          standings: {
            rows: [{ rank: 1, playerId: "p", name: "P", score: 2, startingRank: 4, tiebreaks: [{ type: "BUCHHOLZ", value: 3 }] }],
            tiebreakColumns: [{ type: "BUCHHOLZ", abbreviation: "BH" }],
            ratingPreviewOrder: "DWZ_FIRST",
          },
        },
      ],
    });
    expect(out).toEqual({
      groups: [
        {
          groupName: "A",
          playerCount: 6,
          totalRounds: 5,
          completedRounds: 2,
          standings: { rows: [{ rank: 1, playerId: "p", name: "P", score: 2, tb: { BH: 3 } }], tiebreakColumns: ["BH"] },
        },
      ],
    });
  });

  it("keeps exit stage, exit rank, playoff and group fields of view=final entries", () => {
    const out = trimStandings({
      view: "final",
      status: "PROVISIONAL",
      multiStage: true,
      kind: "player",
      stages: [{ id: "s1", index: 0, name: "Prelims" }],
      entrantNames: { p1: "Alice", p2: "Bob" },
      entries: [
        {
          entrantId: "p1",
          playerId: "p1",
          rank: 1,
          exitStageId: "s2",
          exitStageIndex: 1,
          exitStageName: "Final",
          exitStageSystem: "ROUND_ROBIN",
          exitRank: null,
          boundaryStageIndex: 1,
          boundaryRank: null,
          stillCompeting: true,
          score: 3,
          tiebreaks: [{ type: "BUCHHOLZ", value: 9 }],
          group: "A",
          groupIndex: 0,
          groupLabel: "Group A",
        },
        {
          entrantId: "p2",
          playerId: "p2",
          rank: 2,
          exitStageId: "s3",
          exitStageIndex: 2,
          exitStageName: "Stichkampf",
          exitStageSystem: "ROUND_ROBIN",
          exitRank: 1,
          boundaryStageIndex: 1,
          boundaryRank: 2,
          playoffRank: 1,
          score: 2.5,
          tiebreaks: [],
          withdrawn: true,
          group: null,
        },
      ],
    });
    expect(out).toEqual({
      view: "final",
      status: "PROVISIONAL",
      multiStage: true,
      kind: "player",
      stages: [{ id: "s1", index: 0, name: "Prelims" }],
      entrantNames: { p1: "Alice", p2: "Bob" },
      entries: [
        {
          entrantId: "p1",
          playerId: "p1",
          rank: 1,
          exitStageName: "Final",
          exitRank: null,
          stillCompeting: true,
          score: 3,
          tb: { BUCHHOLZ: 9 },
          group: "A",
          groupIndex: 0,
          groupLabel: "Group A",
        },
        {
          entrantId: "p2",
          playerId: "p2",
          rank: 2,
          exitStageName: "Stichkampf",
          exitRank: 1,
          playoffRank: 1,
          score: 2.5,
          tb: {},
          withdrawn: true,
        },
      ],
    });
  });

  it("passes unknown shapes through", () => {
    expect(trimStandings([1, 2])).toEqual([1, 2]);
    expect(trimStandings({ view: "final", ranking: [] })).toEqual({ view: "final", ranking: [] });
  });
});
