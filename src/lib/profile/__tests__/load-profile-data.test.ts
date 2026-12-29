import { describe, it, expect, beforeEach, vi } from "vitest";

const { dbMock, findPlayersMock, loadHistoryMock } = vi.hoisted(() => ({
  dbMock: { user: { findUnique: vi.fn() }, player: { findFirst: vi.fn() } },
  findPlayersMock: vi.fn(),
  loadHistoryMock: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("../aggregate", () => ({ findPlayersForProfileKey: findPlayersMock }));
vi.mock("@/lib/dwz/loader", () => ({ loadPlayerDwzHistory: loadHistoryMock }));

import { loadProfileData, recognizeReturningPlayer } from "../load-profile-data";

const player = {
  id: "p1",
  name: "Anna Example",
  tournamentId: "t1",
  tournament: { id: "t1", name: "Test Open", dateFrom: new Date("2026-01-10") },
};

function rawGame(overrides: Record<string, unknown>) {
  return {
    roundNumber: 1,
    opponentId: "o1",
    opponentName: "Olaf Opponent",
    opponentRating: 1800,
    opponentRatingInt: 1850,
    isWhite: true,
    result: "WHITE_WIN",
    ...overrides,
  };
}

function historyPayload(rawGames: unknown[]) {
  return {
    player: { id: "p1", name: "Anna Example", ratingOld: 1500, indexOld: 0, birthDate: null, age: null },
    history: [],
    rawGames,
    elo: { ratingOld: 0, history: [] },
    ratingPreviewOrder: "DWZ_FIRST",
  };
}

beforeEach(() => {
  findPlayersMock.mockReset();
  loadHistoryMock.mockReset();
  dbMock.user.findUnique.mockReset();
  dbMock.player.findFirst.mockReset();
  dbMock.user.findUnique.mockResolvedValue(null);
  dbMock.player.findFirst.mockResolvedValue(null);
});

describe("loadProfileData — lifetime games exclude forfeits", () => {
  // Invariant: a "played game" here must match the DWZ calculator's
  // isRatedGame policy (src/lib/dwz/calculator.ts): forfeit results are
  // not played games, so they must not feed winRateByBand / colorBalance /
  // topOpponents. Must also match aggregateTournaments' W/D/L policy.

  it("drops WHITE_WIN_FORFEIT, BLACK_WIN_FORFEIT and DOUBLE_FORFEIT, keeps real games", async () => {
    findPlayersMock.mockResolvedValue([player]);
    loadHistoryMock.mockResolvedValue(
      historyPayload([
        rawGame({ result: "WHITE_WIN_FORFEIT", roundNumber: 1 }),
        rawGame({ result: "BLACK_WIN_FORFEIT", roundNumber: 2 }),
        rawGame({ result: "DOUBLE_FORFEIT", roundNumber: 3 }),
        rawGame({ result: "WHITE_WIN", roundNumber: 4 }),
        rawGame({ result: "DRAW", roundNumber: 5 }),
      ]),
    );

    const data = await loadProfileData("fide-123");
    expect(data.games).toHaveLength(2);
    expect(data.games.map((g) => g.score).sort()).toEqual([0.5, 1]);
  });

  it("still scores regular results and byes as before", async () => {
    findPlayersMock.mockResolvedValue([player]);
    loadHistoryMock.mockResolvedValue(
      historyPayload([
        rawGame({ result: "BLACK_WIN", isWhite: false, roundNumber: 1 }),
        rawGame({ result: "BYE", opponentId: null, opponentName: null, opponentRating: 0, roundNumber: 2 }),
        rawGame({ result: "NOT_PLAYED", roundNumber: 3 }),
      ]),
    );

    const data = await loadProfileData("fide-123");
    // BLACK_WIN as black = 1; BYE = 1; NOT_PLAYED dropped
    expect(data.games).toHaveLength(2);
    expect(data.games.every((g) => g.score === 1)).toBe(true);
  });
});

describe("loadProfileData — a player moved within an event", () => {
  // Phase 4 move: A keeps a withdrawn row (games played there), B a new row.
  const rowA = {
    ...player,
    id: "pA",
    tournamentId: "tA",
    active: false,
    withdrawnAt: new Date("2026-11-20"),
    birthDate: null,
    userId: "u1",
    fideId: "123",
    tournament: { id: "tA", name: "Open A", dateFrom: new Date("2026-11-01"), eventId: "ev1" },
  };
  const rowB = {
    ...rowA,
    id: "pB",
    tournamentId: "tB",
    active: true,
    withdrawnAt: null,
    tournament: { id: "tB", name: "Open B", dateFrom: new Date("2026-11-01"), eventId: "ev1" },
  };

  it("counts one tournament for A + B and keeps the games of both rows", async () => {
    findPlayersMock.mockResolvedValue([rowA, rowB]);
    loadHistoryMock.mockImplementation((_t: string, id: string) =>
      Promise.resolve(historyPayload([rawGame({ result: "WHITE_WIN", roundNumber: id === "pA" ? 1 : 3 })])),
    );
    const data = await loadProfileData("fide-123");
    expect(data.tournamentCount).toBe(1);
    expect(data.games).toHaveLength(2);
  });

  it("a normal withdrawn player without a second row still counts", async () => {
    findPlayersMock.mockResolvedValue([rowA]);
    loadHistoryMock.mockResolvedValue(historyPayload([]));
    expect((await loadProfileData("fide-123")).tournamentCount).toBe(1);
  });
});

describe("recognizeReturningPlayer (previously untested — audit batch 11)", () => {
  it("returns not-returning when neither a User nor a Player row exists", async () => {
    const out = await recognizeReturningPlayer("new@example.com");
    expect(out).toEqual({
      isReturning: false,
      hasUser: false,
      hasClaimedProfile: false,
      hintsForForm: null,
    });
  });

  it("normalizes the email (lowercase + trim) for both lookups", async () => {
    await recognizeReturningPlayer("  Anna@Example.COM ");
    expect(dbMock.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: "anna@example.com" } }),
    );
    expect(dbMock.player.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "anna@example.com", tournament: { isTestCopy: false } },
        orderBy: { createdAt: "desc" },
      }),
    );
  });

  it("hasClaimedProfile only counts OPT_IN claimed profiles; hints come from the latest Player row", async () => {
    dbMock.user.findUnique.mockResolvedValue({
      id: "u1",
      claimedPlayerProfiles: [{ id: "pp1" }],
    });
    dbMock.player.findFirst.mockResolvedValue({
      name: "Anna Example",
      fideId: "123",
      nationalId: null,
      federation: "GER",
      sex: "w",
      club: "SC Test",
    });

    const out = await recognizeReturningPlayer("anna@example.com");
    expect(out.isReturning).toBe(true);
    expect(out.hasUser).toBe(true);
    expect(out.hasClaimedProfile).toBe(true);
    // The claimed-profile relation is filtered to consent OPT_IN in the query.
    expect(
      dbMock.user.findUnique.mock.calls[0][0].select.claimedPlayerProfiles.where,
    ).toEqual({ consent: "OPT_IN" });
    // null fields become undefined (form-friendly), the rest pass through.
    expect(out.hintsForForm).toEqual({
      name: "Anna Example",
      fideId: "123",
      nationalId: undefined,
      federation: "GER",
      sex: "w",
      club: "SC Test",
    });
  });

  it("a User without Player rows is returning with hasUser but no form hints", async () => {
    dbMock.user.findUnique.mockResolvedValue({ id: "u1", claimedPlayerProfiles: [] });
    const out = await recognizeReturningPlayer("anna@example.com");
    expect(out).toMatchObject({
      isReturning: true,
      hasUser: true,
      hasClaimedProfile: false,
      hintsForForm: null,
    });
  });

  it("a Player row without a User still counts as returning (pre-account era)", async () => {
    dbMock.player.findFirst.mockResolvedValue({
      name: "Old Hand",
      fideId: null,
      nationalId: "DSB-1",
      federation: null,
      sex: null,
      club: null,
    });
    const out = await recognizeReturningPlayer("old@example.com");
    expect(out.isReturning).toBe(true);
    expect(out.hasUser).toBe(false);
    expect(out.hintsForForm).toMatchObject({ name: "Old Hand", nationalId: "DSB-1" });
  });
});
