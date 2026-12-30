import { describe, it, expect, beforeEach, vi } from "vitest";

const { dbMock } = vi.hoisted(() => ({
  dbMock: {
    player: { findMany: vi.fn() },
    pairing: { findMany: vi.fn(), count: vi.fn() },
    boardPairing: { findMany: vi.fn(), count: vi.fn() },
  },
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));

import {
  findPlayersForProfileKey,
  aggregateTournaments,
  summarizePlayerActivity,
  countTournamentEntries,
} from "../aggregate";

const tournament = {
  id: "t1",
  name: "Test Open",
  dateFrom: new Date("2026-01-10"),
  profileVisibilityDefault: true,
};

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    name: "Anna Example",
    fideId: "123",
    pkz: null,
    dwzIndex: null,
    nationalId: null,
    email: null,
    profileConsent: "OPT_IN",
    tournamentId: "t1",
    ratingNational: 1500,
    tournament,
    ...overrides,
  };
}

beforeEach(() => {
  dbMock.player.findMany.mockReset();
  dbMock.pairing.findMany.mockReset();
  dbMock.boardPairing.findMany.mockReset();
  dbMock.pairing.count.mockReset();
  dbMock.boardPairing.count.mockReset();
  dbMock.player.findMany.mockResolvedValue([]);
  dbMock.pairing.findMany.mockResolvedValue([]);
  dbMock.boardPairing.findMany.mockResolvedValue([]);
  dbMock.pairing.count.mockResolvedValue(0);
  dbMock.boardPairing.count.mockResolvedValue(0);
});

describe("findPlayersForProfileKey — dsb key parsing", () => {
  it("recovers a hyphenated PKZ from the profile key (last hyphen = dwzIndex)", async () => {
    await findPlayersForProfileKey("dsb-10-029-3");
    expect(dbMock.player.findMany).toHaveBeenCalledTimes(1);
    expect(dbMock.player.findMany.mock.calls[0][0].where).toEqual({
      pkz: "10-029",
      dwzIndex: 3,
      tournament: { isTestCopy: false },
    });
  });

  it("parses a simple PKZ unchanged", async () => {
    await findPlayersForProfileKey("dsb-B12-5");
    expect(dbMock.player.findMany.mock.calls[0][0].where).toEqual({
      pkz: "B12",
      dwzIndex: 5,
      tournament: { isTestCopy: false },
    });
  });

  it("queries nothing for a malformed dsb key (no numeric index)", async () => {
    const result = await findPlayersForProfileKey("dsb-B12");
    expect(result).toEqual([]);
    expect(dbMock.player.findMany).not.toHaveBeenCalled();
  });
});

describe("aggregateTournaments — forfeits are not played games", () => {
  // Invariant: W/D/L + totalGames must match the lifetime-stats loader's
  // definition of "played" (src/lib/dwz/calculator.ts isRatedGame):
  // forfeits and byes are excluded.

  it("excludes a WHITE_WIN_FORFEIT from wins and totalGames", async () => {
    dbMock.player.findMany.mockResolvedValue([candidate()]);
    dbMock.pairing.findMany.mockResolvedValue([
      { result: "WHITE_WIN_FORFEIT", whitePlayerId: "p1" },
    ]);

    const out = await aggregateTournaments("fide-123");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ totalGames: 0, wins: 0, draws: 0, losses: 0 });
  });

  it("excludes a forfeit loss (BLACK_WIN_FORFEIT as white) from losses and totalGames", async () => {
    dbMock.player.findMany.mockResolvedValue([candidate()]);
    dbMock.pairing.findMany.mockResolvedValue([
      { result: "BLACK_WIN_FORFEIT", whitePlayerId: "p1" },
    ]);

    const out = await aggregateTournaments("fide-123");
    expect(out[0]).toMatchObject({ totalGames: 0, wins: 0, draws: 0, losses: 0 });
  });

  it("excludes DOUBLE_FORFEIT from totalGames", async () => {
    dbMock.player.findMany.mockResolvedValue([candidate()]);
    dbMock.pairing.findMany.mockResolvedValue([
      { result: "DOUBLE_FORFEIT", whitePlayerId: "p1" },
    ]);

    const out = await aggregateTournaments("fide-123");
    expect(out[0]).toMatchObject({ totalGames: 0, wins: 0, draws: 0, losses: 0 });
  });

  it("excludes forfeits on team board pairings too", async () => {
    dbMock.player.findMany.mockResolvedValue([candidate()]);
    dbMock.boardPairing.findMany.mockResolvedValue([
      { result: "WHITE_WIN_FORFEIT", whitePlayerId: "p1" },
    ]);

    const out = await aggregateTournaments("fide-123");
    expect(out[0]).toMatchObject({ totalGames: 0, wins: 0, draws: 0, losses: 0 });
  });

  it("regression: real win + bye → 1 game, 1 win", async () => {
    dbMock.player.findMany.mockResolvedValue([candidate()]);
    dbMock.pairing.findMany.mockResolvedValue([
      { result: "WHITE_WIN", whitePlayerId: "p1" },
      { result: "BYE", whitePlayerId: "p1" },
    ]);

    const out = await aggregateTournaments("fide-123");
    expect(out[0]).toMatchObject({ totalGames: 1, wins: 1, draws: 0, losses: 0 });
  });

  it("regression: real W/D/L over the board all still count", async () => {
    dbMock.player.findMany.mockResolvedValue([candidate()]);
    dbMock.pairing.findMany.mockResolvedValue([
      { result: "WHITE_WIN", whitePlayerId: "p1" },
      { result: "DRAW", whitePlayerId: "p1" },
      { result: "BLACK_WIN", whitePlayerId: "p1" },
      { result: "BLACK_WIN", whitePlayerId: "opponent" }, // win as black
    ]);

    const out = await aggregateTournaments("fide-123");
    expect(out[0]).toMatchObject({ totalGames: 4, wins: 2, draws: 1, losses: 1 });
  });
});

describe("summarizePlayerActivity", () => {
  it("returns zeros and no name when no players match", async () => {
    dbMock.player.findMany.mockResolvedValue([]);
    const s = await summarizePlayerActivity("fide-123");
    expect(s).toEqual({ tournaments: 0, games: 0, wins: 0, playerName: null });
    // No count queries when there are no player ids to count against.
    expect(dbMock.pairing.count).not.toHaveBeenCalled();
    expect(dbMock.boardPairing.count).not.toHaveBeenCalled();
  });

  it("sums individual + team games/wins and counts one tournament per player row", async () => {
    dbMock.player.findMany.mockResolvedValue([
      candidate({ id: "p1", tournamentId: "t1" }),
      candidate({ id: "p2", tournamentId: "t2" }),
    ]);
    dbMock.pairing.count.mockResolvedValueOnce(5).mockResolvedValueOnce(3); // games, wins
    dbMock.boardPairing.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1); // games, wins

    const s = await summarizePlayerActivity("fide-123");
    expect(s.tournaments).toBe(2);
    expect(s.games).toBe(7); // 5 + 2
    expect(s.wins).toBe(4); // 3 + 1
  });

  it("counts the single games of an encounter, as aggregateTournaments does", async () => {
    // p1 as the row's white player: won, lost, won (game 2 with black), then an
    // encounter under way with one game won.
    const rows = [
      { result: "WHITE_WIN", encounterResults: ["WHITE_WIN", "BLACK_WIN", "WHITE_WIN"], whitePlayerId: "p1", blackPlayerId: "x", roundId: "r1" },
      { result: "NOT_PLAYED", encounterResults: ["BLACK_WIN"], whitePlayerId: "y", blackPlayerId: "p1", roundId: "r2" },
    ];
    dbMock.player.findMany.mockResolvedValue([candidate()]);
    dbMock.pairing.findMany.mockResolvedValue(rows);
    dbMock.pairing.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1); // the finished encounter, once
    const s = await summarizePlayerActivity("fide-123");
    expect({ games: s.games, wins: s.wins }).toEqual({ games: 4, wins: 3 });
    const [t] = await aggregateTournaments("fide-123");
    expect({ games: t.totalGames, wins: t.wins }).toEqual({ games: 4, wins: 3 });
  });

  it("queries counts scoped to every matching player id", async () => {
    dbMock.player.findMany.mockResolvedValue([
      candidate({ id: "p1" }),
      candidate({ id: "p2" }),
    ]);
    await summarizePlayerActivity("fide-123");

    const playedWhere = dbMock.pairing.count.mock.calls[0][0].where;
    expect(playedWhere.result).toEqual({ in: ["WHITE_WIN", "BLACK_WIN", "DRAW"] });
    expect(playedWhere.OR).toEqual([
      { whitePlayerId: { in: ["p1", "p2"] } },
      { blackPlayerId: { in: ["p1", "p2"] } },
    ]);

    const winWhere = dbMock.pairing.count.mock.calls[1][0].where;
    expect(winWhere.OR).toEqual([
      { whitePlayerId: { in: ["p1", "p2"] }, result: "WHITE_WIN" },
      { blackPlayerId: { in: ["p1", "p2"] }, result: "BLACK_WIN" },
    ]);
  });

  it("picks the name from the most recent tournament entry", async () => {
    dbMock.player.findMany.mockResolvedValue([
      candidate({
        id: "old",
        name: "Old Name",
        tournament: { ...tournament, id: "t-old", dateFrom: new Date("2020-01-01") },
      }),
      candidate({
        id: "new",
        name: "New Name",
        tournament: { ...tournament, id: "t-new", dateFrom: new Date("2026-06-01") },
      }),
    ]);
    const s = await summarizePlayerActivity("fide-123");
    expect(s.playerName).toBe("New Name");
  });
});

describe("a player moved after the start — two rows in one event", () => {
  // Phase 4 move (src/lib/player-move.ts): A keeps a withdrawn row with the
  // games played there, B has a new active row of the same person. The
  // person played in ONE event: counted once, every game kept.
  const tA = { ...tournament, id: "tA", name: "Open A", eventId: "ev1", dateFrom: new Date("2026-11-01") };
  const tB = { ...tournament, id: "tB", name: "Open B", eventId: "ev1", dateFrom: new Date("2026-11-02") };
  const rowA = candidate({
    id: "pA",
    tournamentId: "tA",
    tournament: tA,
    active: false,
    withdrawnAt: new Date("2026-11-20"),
    userId: "u1",
  });
  const rowB = candidate({ id: "pB", tournamentId: "tB", tournament: tB, active: true, userId: "u1" });

  it("summarizePlayerActivity counts one tournament for A + B, games of both rows", async () => {
    dbMock.player.findMany.mockResolvedValue([rowA, rowB]);
    dbMock.pairing.count.mockResolvedValueOnce(5).mockResolvedValueOnce(3);
    const s = await summarizePlayerActivity("fide-123");
    expect(s.tournaments).toBe(1);
    expect(s.games).toBe(5);
    expect(s.wins).toBe(3);
    // Games are counted over both rows.
    expect(dbMock.pairing.count.mock.calls[0][0].where.OR).toEqual([
      { whitePlayerId: { in: ["pA", "pB"] } },
      { blackPlayerId: { in: ["pA", "pB"] } },
    ]);
  });

  it("aggregateTournaments keeps both entries; A is marked moved to B and keeps its games", async () => {
    dbMock.player.findMany.mockResolvedValue([rowA, rowB]);
    dbMock.pairing.findMany.mockImplementation(({ where }: { where: { OR: { whitePlayerId?: string }[] } }) =>
      Promise.resolve(where.OR[0].whitePlayerId === "pA" ? [{ result: "WHITE_WIN", whitePlayerId: "pA" }] : []),
    );
    const out = await aggregateTournaments("fide-123");
    expect(out).toHaveLength(2);
    const a = out.find((t) => t.playerId === "pA")!;
    const b = out.find((t) => t.playerId === "pB")!;
    expect(a).toMatchObject({
      movedOut: true,
      movedTo: { tournamentId: "tB", tournamentName: "Open B" },
      wins: 1,
      totalGames: 1,
    });
    expect(b).toMatchObject({ movedOut: false, movedTo: null });
    expect(countTournamentEntries(out)).toBe(1);
  });

  it("a normal withdrawn player (no second row) is not marked and counts", async () => {
    dbMock.player.findMany.mockResolvedValue([rowA]);
    const out = await aggregateTournaments("fide-123");
    expect(out[0]).toMatchObject({ movedOut: false, movedTo: null });
    expect(countTournamentEntries(out)).toBe(1);
    const s = await summarizePlayerActivity("fide-123");
    expect(s.tournaments).toBe(1);
  });

  it("selects what the moved-out rule needs", async () => {
    await findPlayersForProfileKey("fide-123");
    const select = dbMock.player.findMany.mock.calls[0][0].select;
    expect(select).toMatchObject({ active: true, withdrawnAt: true, userId: true, birthDate: true });
    expect(select.tournament.select).toMatchObject({ eventId: true });
  });
});

// What the per-tournament badges need (docs/plans/player-journey-bundle.md, D2;
// src/lib/badges/detect.ts): whether the tournament is finished, whether the
// player withdrew, and the games they forfeited.
describe("aggregateTournaments — badge inputs", () => {
  it("selects the tournament's status", async () => {
    await findPlayersForProfileKey("fide-123");
    expect(dbMock.player.findMany.mock.calls[0][0].select.tournament.select).toMatchObject({ status: true });
  });

  it("completed follows the tournament's status", async () => {
    dbMock.player.findMany.mockResolvedValue([
      candidate({ active: true, tournament: { ...tournament, status: "COMPLETED" } }),
      candidate({ id: "p2", tournamentId: "t2", active: true, tournament: { ...tournament, id: "t2", status: "IN_PROGRESS" } }),
    ]);
    const out = await aggregateTournaments("fide-123");
    expect(out.find((t) => t.playerId === "p1")?.completed).toBe(true);
    expect(out.find((t) => t.playerId === "p2")?.completed).toBe(false);
  });

  it("withdrawn: an inactive row that was not moved", async () => {
    dbMock.player.findMany.mockResolvedValue([candidate({ active: false, withdrawnAt: new Date() })]);
    const out = await aggregateTournaments("fide-123");
    expect(out[0]).toMatchObject({ withdrawn: true, movedOut: false });
  });

  // Final review, finding 6: a team withdrawal (RR_TEAM / SWISS_TEAM /
  // KNOCKOUT_TEAM) flips only Team.active; its members abandoned the
  // tournament with it, so they count as withdrawn — no NO_FORFEITS /
  // PERFECT_SCORE / finisher badge for a tournament the team left.
  it("selects the team's active flag of a team member", async () => {
    await findPlayersForProfileKey("fide-123");
    expect(dbMock.player.findMany.mock.calls[0][0].select).toMatchObject({
      teamMember: { select: { team: { select: { active: true } } } },
    });
  });

  it("withdrawn: an active member of a withdrawn team", async () => {
    dbMock.player.findMany.mockResolvedValue([
      candidate({ active: true, teamMember: { team: { active: false } }, tournament: { ...tournament, status: "COMPLETED" } }),
    ]);
    const out = await aggregateTournaments("fide-123");
    expect(out[0]).toMatchObject({ withdrawn: true, movedOut: false });
  });

  it("not withdrawn: a member of a team still in, and a player without a team", async () => {
    dbMock.player.findMany.mockResolvedValue([
      candidate({ active: true, teamMember: { team: { active: true } } }),
      candidate({ id: "p2", tournamentId: "t2", active: true, teamMember: null, tournament: { ...tournament, id: "t2" } }),
    ]);
    const out = await aggregateTournaments("fide-123");
    expect(out.map((t) => t.withdrawn)).toEqual([false, false]);
  });

  it("a member of a withdrawn team earns no per-tournament badge there", async () => {
    dbMock.player.findMany.mockResolvedValue([
      candidate({
        active: true,
        teamMember: { team: { active: false } },
        tournament: { ...tournament, status: "COMPLETED", _count: { roundsList: 5 } },
      }),
    ]);
    dbMock.boardPairing.findMany.mockResolvedValue(
      Array.from({ length: 5 }, (_, i) => ({ result: "WHITE_WIN", whitePlayerId: "p1", teamPairing: { roundId: `r${i}` } })),
    );
    const { detectBadges } = await import("@/lib/badges/detect");
    expect(detectBadges(await aggregateTournaments("fide-123"))).toEqual([]);
  });

  it("forfeited counts the games the player lost by forfeit, double forfeits and forfeits scored as a draw — not their forfeit wins", async () => {
    dbMock.player.findMany.mockResolvedValue([candidate({ active: true })]);
    dbMock.pairing.findMany.mockResolvedValue([
      { result: "WHITE_WIN_FORFEIT", whitePlayerId: "p1" }, // won by forfeit
      { result: "BLACK_WIN_FORFEIT", whitePlayerId: "opponent" }, // won by forfeit as black
      { result: "BLACK_WIN_FORFEIT", whitePlayerId: "p1" }, // lost by forfeit
      { result: "DOUBLE_FORFEIT", whitePlayerId: "opponent" },
      { result: "DRAW_FORFEIT", whitePlayerId: "p1" },
      { result: "WHITE_WIN", whitePlayerId: "p1" },
    ]);
    dbMock.boardPairing.findMany.mockResolvedValue([{ result: "WHITE_WIN_FORFEIT", whitePlayerId: "opponent" }]);
    const out = await aggregateTournaments("fide-123");
    expect(out[0]).toMatchObject({ forfeited: 4, totalGames: 1, withdrawn: false });
  });

  // PERFECT_SCORE needs every round of the tournament played over the board.
  it("selects the number of COMPLETED rounds of the tournament", async () => {
    await findPlayersForProfileKey("fide-123");
    expect(dbMock.player.findMany.mock.calls[0][0].select.tournament.select).toMatchObject({
      _count: { select: { roundsList: { where: { status: "COMPLETED" } } } },
    });
  });

  it("roundsHeld from that count; roundsPlayed = the rounds with a game over the board (board games included)", async () => {
    dbMock.player.findMany.mockResolvedValue([
      candidate({ active: true, tournament: { ...tournament, status: "COMPLETED", _count: { roundsList: 5 } } }),
    ]);
    dbMock.pairing.findMany.mockResolvedValue([
      { result: "WHITE_WIN", whitePlayerId: "p1", roundId: "r1" },
      { result: "BLACK_WIN", whitePlayerId: "opponent", roundId: "r2" },
      { result: "BYE", whitePlayerId: "p1", roundId: "r3" }, // a bye: no game
      { result: "WHITE_WIN_FORFEIT", whitePlayerId: "p1", roundId: "r4" }, // a forfeit win: no game
    ]);
    dbMock.boardPairing.findMany.mockResolvedValue([
      { result: "DRAW", whitePlayerId: "p1", teamPairing: { roundId: "r5" } },
      { result: "WHITE_WIN", whitePlayerId: "p1", teamPairing: { roundId: "r5" } },
    ]);
    const out = await aggregateTournaments("fide-123");
    expect(out[0]).toMatchObject({ roundsHeld: 5, roundsPlayed: 3, totalGames: 4 });
  });

  it("selects the round of each game", async () => {
    dbMock.player.findMany.mockResolvedValue([candidate({ active: true })]);
    await aggregateTournaments("fide-123");
    expect(dbMock.pairing.findMany.mock.calls[0][0].select).toMatchObject({ roundId: true });
    expect(dbMock.boardPairing.findMany.mock.calls[0][0].select).toMatchObject({
      teamPairing: { select: { roundId: true } },
    });
  });
});
