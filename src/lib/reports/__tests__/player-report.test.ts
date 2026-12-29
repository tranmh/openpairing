// src/lib/reports/__tests__/player-report.test.ts
//
// player-report.tsx had ZERO tests before this batch, despite backing a live,
// user-facing route (report.pdf/route.ts — the player's own personal
// tournament report, portal-cookie gated). buildReportData does the DB
// assembly + score/perf computation; renderReportHtml renders the HTML the
// player actually sees.
import { describe, it, expect, vi, beforeEach } from "vitest";

const { dbMock, dwzMock } = vi.hoisted(() => ({
  dbMock: {
    tournament: { findUnique: vi.fn() },
    player: { findUnique: vi.fn() },
    achievementBadge: { findMany: vi.fn() },
  },
  dwzMock: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: dbMock }));
vi.mock("@/lib/dwz/loader", () => ({ loadPlayerDwzHistory: dwzMock }));
vi.mock("@/lib/email/locale", () => ({
  getEmailTranslations: vi.fn(async (_locale: string, ns: string) =>
    ns === "reports" ? (key: string) => key : (key: string) => `${ns}.${key}`,
  ),
}));

import { buildReportData, renderReportHtml } from "../player-report";
import type { ReportData } from "../player-report";

const fakeTournament = {
  id: "t1",
  name: "Spring Open",
  rounds: 5,
  prizeCurrency: "EUR",
  entryFeeAmount: null as unknown as { toString(): string } | null,
};

const fakePlayer = {
  id: "p1",
  name: "Alice",
  club: "SC Berlin",
  ratingNational: 1900,
  entryFeeStatus: "PAID",
  fideId: "4611111",
  pkz: null,
  dwzIndex: null,
  nationalId: null,
  email: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.tournament.findUnique.mockResolvedValue(fakeTournament);
  dbMock.player.findUnique.mockResolvedValue(fakePlayer);
  dbMock.achievementBadge.findMany.mockResolvedValue([]);
  dwzMock.mockResolvedValue(null);
});

describe("buildReportData", () => {
  it("returns null when the tournament is not found", async () => {
    dbMock.tournament.findUnique.mockResolvedValue(null);
    expect(await buildReportData("missing", "p1")).toBeNull();
  });

  it("returns null when the player is not found", async () => {
    dbMock.player.findUnique.mockResolvedValue(null);
    expect(await buildReportData("t1", "missing")).toBeNull();
  });

  it("returns an empty-but-valid report when the player has no games (no dwz history)", async () => {
    dwzMock.mockResolvedValue(null);
    const data = await buildReportData("t1", "p1");
    expect(data).not.toBeNull();
    expect(data!.rounds).toEqual([]);
    expect(data!.totalScore).toBe(0);
    expect(data!.player.perfRating).toBeNull();
    expect(data!.player.ratingNew).toBeNull();
    expect(data!.player.delta).toBeNull();
    expect(data!.tournament.place).toBeNull();
  });

  it("takes ratingNew/delta from the LAST round whose snapshot is non-null (not simply the last round)", async () => {
    dwzMock.mockResolvedValue({
      history: [
        { roundNumber: 1, snapshot: { ratingNew: 1910, delta: 10 } },
        { roundNumber: 2, snapshot: { ratingNew: 1925, delta: 15 } },
        // Round 3 (e.g. a bye/unplayed round) carries no snapshot.
        { roundNumber: 3, snapshot: null },
      ],
      rawGames: [],
      elo: { ratingOld: 0, history: [] },
      ratingPreviewOrder: "NATIONAL_FIRST",
    });
    const data = await buildReportData("t1", "p1");
    expect(data!.player.ratingNew).toBe(1925);
    expect(data!.player.delta).toBe(15);
  });

  it("maps rawGames into per-round rows, defaulting a bye's opponent name to (BYE)", async () => {
    dwzMock.mockResolvedValue({
      history: [{ roundNumber: 1, snapshot: { ratingNew: 1910, delta: 10 } }],
      rawGames: [
        {
          roundNumber: 1,
          opponentId: null,
          opponentName: null,
          opponentRating: 0,
          opponentRatingInt: 0,
          isWhite: true,
          result: "BYE",
        },
      ],
      elo: { ratingOld: 0, history: [] },
      ratingPreviewOrder: "NATIONAL_FIRST",
    });
    const data = await buildReportData("t1", "p1");
    expect(data!.rounds).toHaveLength(1);
    expect(data!.rounds[0]).toMatchObject({
      roundNumber: 1,
      opponent: "(BYE)",
      color: "white",
      result: "BYE",
      dwzAfter: 1910,
    });
  });

  it("computes performance rating only from decisive/drawn games against a rated opponent", async () => {
    dwzMock.mockResolvedValue({
      history: [],
      rawGames: [
        { roundNumber: 1, opponentId: "o1", opponentName: "Bob", opponentRating: 2000, opponentRatingInt: 0, isWhite: true, result: "WHITE_WIN" },
        { roundNumber: 2, opponentId: "o2", opponentName: "Carl", opponentRating: 2100, opponentRatingInt: 0, isWhite: false, result: "DRAW" },
        // Unrated opponent (rating 0) is excluded from the performance calc.
        { roundNumber: 3, opponentId: "o3", opponentName: "Dana", opponentRating: 0, opponentRatingInt: 0, isWhite: true, result: "WHITE_WIN" },
        // A bye has no meaningful "score vs opponent" and is excluded.
        { roundNumber: 4, opponentId: null, opponentName: null, opponentRating: 0, opponentRatingInt: 0, isWhite: true, result: "BYE" },
      ],
      elo: { ratingOld: 0, history: [] },
      ratingPreviewOrder: "NATIONAL_FIRST",
    });
    const data = await buildReportData("t1", "p1");
    // Only round 1 (win vs 2000) and round 2 (draw vs 2100, as black -> 0.5) count.
    expect(data!.player.perfRating).not.toBeNull();
    expect(data!.player.perfRating).toBeGreaterThan(2000);
  });

  it("returns null performance rating when there are no rated decisive games", async () => {
    dwzMock.mockResolvedValue({
      history: [],
      rawGames: [
        { roundNumber: 1, opponentId: null, opponentName: null, opponentRating: 0, opponentRatingInt: 0, isWhite: true, result: "BYE" },
      ],
      elo: { ratingOld: 0, history: [] },
      ratingPreviewOrder: "NATIONAL_FIRST",
    });
    const data = await buildReportData("t1", "p1");
    expect(data!.player.perfRating).toBeNull();
  });

  describe("totalScore aggregation", () => {
    const rawGame = (result: string, isWhite: boolean) => ({
      roundNumber: 1,
      opponentId: "o1",
      opponentName: "Opp",
      opponentRating: 2000,
      opponentRatingInt: 0,
      isWhite,
      result,
    });

    it.each([
      ["WHITE_WIN", true, 1],
      ["WHITE_WIN", false, 0],
      ["BLACK_WIN", true, 0],
      ["BLACK_WIN", false, 1],
      ["DRAW", true, 0.5],
      ["HALF_POINT_BYE", true, 0.5],
      ["BYE", true, 1],
      ["ZERO_POINT_BYE", true, 0],
      ["NOT_PLAYED", true, 0],
    ])("scores %s (isWhite=%s) as %s", async (result, isWhite, expected) => {
      dwzMock.mockResolvedValue({
        history: [],
        rawGames: [rawGame(result, isWhite as boolean)],
        elo: { ratingOld: 0, history: [] },
        ratingPreviewOrder: "NATIONAL_FIRST",
      });
      const data = await buildReportData("t1", "p1");
      expect(data!.totalScore).toBe(expected);
    });

    // RISK-036: forfeit wins/losses fall through every branch of the
    // totalScore reduce (no WHITE_WIN_FORFEIT/BLACK_WIN_FORFEIT case) and
    // silently add 0, so a player who won a game by forfeit sees their OWN
    // total score on their personal report undercounted by a full point.
    // DOUBLE_FORFEIT legitimately scores 0 for both sides, so that case is
    // not a bug — only the two asymmetric forfeit-win codes are affected.
    it.fails("credits a forfeit win with a full point, like a normal win (currently silently drops it)", async () => {
      dwzMock.mockResolvedValue({
        history: [],
        rawGames: [rawGame("WHITE_WIN_FORFEIT", true)],
        elo: { ratingOld: 0, history: [] },
        ratingPreviewOrder: "NATIONAL_FIRST",
      });
      const data = await buildReportData("t1", "p1");
      expect(data!.totalScore).toBe(1);
    });
  });

  it("converts entryFeeAmount from Decimal to a plain number, or null when unset", async () => {
    dbMock.tournament.findUnique.mockResolvedValue({
      ...fakeTournament,
      entryFeeAmount: { toString: () => "25.5" } as never,
    });
    const withFee = await buildReportData("t1", "p1");
    expect(withFee!.feeAmount).toBe(25.5);

    dbMock.tournament.findUnique.mockResolvedValue(fakeTournament);
    const withoutFee = await buildReportData("t1", "p1");
    expect(withoutFee!.feeAmount).toBeNull();
  });

  // docs/plans/player-journey-bundle.md, D2: the report lists THIS player's
  // badges of this tournament — the badges of the player's profile (derived
  // key), not every profile's badge with this tournament in its payload.
  it("collects the player's own badges of this tournament, shipped types only", async () => {
    dbMock.achievementBadge.findMany.mockResolvedValue([
      { type: "PERFECT_SCORE" },
      { type: "GIANT_SLAYER" },
      { type: "NO_FORFEITS" },
    ]);
    const data = await buildReportData("t1", "p1");
    expect(data!.achievements).toEqual(["PERFECT_SCORE", "NO_FORFEITS"]);
    expect(dbMock.achievementBadge.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          profile: { profileKey: "fide-4611111" },
          payload: { path: ["tournamentId"], equals: "t1" },
        },
      }),
    );
  });

  it("a player known only by an email address (email-hash key) has no badges (no query)", async () => {
    dbMock.player.findUnique.mockResolvedValue({ ...fakePlayer, fideId: null, email: "family@x.com" });
    await buildReportData("t1", "p1");
    expect(dbMock.achievementBadge.findMany).not.toHaveBeenCalled();
  });

  it("a player without an identity to derive a profile key from has no badges (no query)", async () => {
    dbMock.player.findUnique.mockResolvedValue({ ...fakePlayer, fideId: null });
    const data = await buildReportData("t1", "p1");
    expect(data!.achievements).toEqual([]);
    expect(dbMock.achievementBadge.findMany).not.toHaveBeenCalled();
  });
});

describe("renderReportHtml", () => {
  const baseData: ReportData = {
    player: {
      id: "p1",
      name: "Alice",
      club: "SC Berlin",
      ratingOld: 1900,
      ratingNew: 1925,
      delta: 25,
      perfRating: 2050,
    },
    tournament: { id: "t1", name: "Spring Open", rounds: 5, place: null },
    rounds: [
      {
        roundNumber: 1,
        opponent: "Bob",
        opponentRating: 2000,
        color: "white",
        result: "WHITE_WIN",
        dwzAfter: 1910,
      },
    ],
    totalScore: 3.5,
    feeStatus: "PAID",
    feeAmount: 25.5,
    achievements: [],
  };

  it("renders the player name, club, and a valid HTML document", async () => {
    const html = await renderReportHtml(baseData, "en");
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Alice");
    expect(html).toContain("SC Berlin");
    expect(html).toContain("Spring Open");
  });

  it("renders the score, rating change (with a + sign for positive delta), and performance", async () => {
    const html = await renderReportHtml(baseData, "en");
    expect(html).toContain("3.5");
    expect(html).toContain("1900 → 1925 (+25)");
    expect(html).toContain("2050");
  });

  it("renders a negative delta without a double sign", async () => {
    const html = await renderReportHtml(
      { ...baseData, player: { ...baseData.player, delta: -15, ratingNew: 1885 } },
      "en",
    );
    expect(html).toContain("1900 → 1885 (-15)");
  });

  it("falls back to em-dash placeholders when ratingNew/delta/perfRating are null", async () => {
    const html = await renderReportHtml(
      { ...baseData, player: { ...baseData.player, ratingNew: null, delta: null, perfRating: null } },
      "en",
    );
    expect(html).toContain("1900 → — (—)");
  });

  it("appends the entry fee amount only when set", async () => {
    const withFee = await renderReportHtml(baseData, "en");
    expect(withFee).toContain("PAID (25.50)");

    const withoutFee = await renderReportHtml({ ...baseData, feeAmount: null }, "en");
    expect(withoutFee).not.toContain("(25.50)");
    expect(withoutFee).toContain("PAID");
  });

  it("omits the achievements line entirely when there are none", async () => {
    const html = await renderReportHtml(baseData, "en");
    expect(html).not.toContain("achievements");
  });

  it("renders the achievements line with the translated titles, comma-joined", async () => {
    const html = await renderReportHtml(
      { ...baseData, achievements: ["PERFECT_SCORE", "NO_FORFEITS"] },
      "en",
    );
    expect(html).toContain("badges.PERFECT_SCORE.title, badges.NO_FORFEITS.title");
  });

  // The report is served as text/html on the app origin and linked from the
  // portal: names typed by players (self-registration) must not become markup.
  it("escapes player, club, opponent and tournament names", async () => {
    const evil = '<img src=x onerror="alert(1)">';
    const html = await renderReportHtml(
      {
        ...baseData,
        player: { ...baseData.player, name: evil, club: evil },
        tournament: { ...baseData.tournament, name: evil },
        rounds: [{ ...baseData.rounds[0], opponent: evil }],
      },
      "en",
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  it("renders one table row per round, with (—) for a missing opponent rating and dwzAfter", async () => {
    const html = await renderReportHtml(
      {
        ...baseData,
        rounds: [
          {
            roundNumber: 2,
            opponent: "(BYE)",
            opponentRating: 0,
            color: null,
            result: "BYE",
            dwzAfter: null,
          },
        ],
      },
      "en",
    );
    expect(html).toContain("(BYE)");
    expect(html).toContain("(—)"); // opponentRating || "—" wrapped in parens by the template
    expect(html).toContain("<td>—</td>"); // dwzAfter fallback
  });
});
