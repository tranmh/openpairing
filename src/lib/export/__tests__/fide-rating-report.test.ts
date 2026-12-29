// src/lib/export/__tests__/fide-rating-report.test.ts
// FIDE rating report builder (RTG — docs/plans/fide-endorsement.md,
// Workstream C). Numbers are hand-worked from Table 8.1a; the builder must
// agree with computeEloChange by construction (it delegates), so these tests
// pin the report SHAPE (per-player opponent lists, Rc, W/We, K, ΔR) for the
// individual and the team (board-level games) feeds.

import { describe, it, expect } from "vitest";
import {
  buildFideRatingReport,
  type FideRatingReportGameInput,
  type FideRatingReportPlayer,
  type FideRatingReportTournament,
} from "../fide-rating-report";
import { buildFideRatingReportWorkbook } from "../excel";
import { DEFAULT_K } from "@/lib/fide/elo-change";

const TOURNAMENT: FideRatingReportTournament = {
  name: "Test Open",
  federation: "GER",
  location: "Stuttgart",
  dateFrom: new Date("2026-05-01"),
  dateTo: new Date("2026-05-03"),
  timeControl: "90/40+30",
  timeControlType: "STANDARD",
};

const player = (
  id: string,
  rating: number,
  extra: Partial<FideRatingReportPlayer> = {},
): FideRatingReportPlayer => ({
  id,
  name: `Player ${id}`,
  fideId: `100${id}`,
  federation: "GER",
  rating,
  kFactor: null,
  ...extra,
});

const game = (
  roundNumber: number,
  whitePlayerId: string | null,
  blackPlayerId: string | null,
  result: FideRatingReportGameInput["result"],
): FideRatingReportGameInput => ({
  roundNumber,
  whitePlayerId,
  blackPlayerId,
  result,
});

describe("buildFideRatingReport — individual shape", () => {
  const players = [
    player("a", 2000, { kFactor: 40 }),
    player("b", 2084),
    player("c", 0), // FIDE-unrated
  ];
  const games = [
    game(1, "a", "b", "WHITE_WIN"),
    game(2, "c", "a", "DRAW"),
    game(3, "a", null, "BYE"), // bye — never listed
    game(4, "b", "c", "WHITE_WIN_FORFEIT"), // forfeit — listed, not counted
  ];

  const report = buildFideRatingReport(TOURNAMENT, players, games);

  it("carries the tournament header through", () => {
    expect(report.tournament).toEqual(TOURNAMENT);
    expect(report.players.map((p) => p.playerId)).toEqual(["a", "b", "c"]);
  });

  it("player A: two listed games, only the rated one counted, explicit K wins", () => {
    const a = report.players[0];
    expect(a.k).toBe(40);
    expect(a.games).toHaveLength(2); // bye omitted
    // R1 win vs 2084: dp −84 (Table 8.1a row 84–91) → We = 0.38.
    expect(a.games[0]).toMatchObject({
      roundNumber: 1,
      opponentName: "Player b",
      rc: 2084,
      color: "white",
      w: 1,
      counted: true,
    });
    expect(a.games[0].we).toBeCloseTo(0.38, 6);
    // R2 draw vs the unrated c: listed with Rc 0, not counted, no We.
    expect(a.games[1]).toMatchObject({
      roundNumber: 2,
      rc: 0,
      color: "black",
      w: 0.5,
      we: null,
      counted: false,
    });
    // Totals over the ONE rated game: ΔR = 40 · (1 − 0.38) = 24.8 → +25.
    expect(a.gamesCounted).toBe(1);
    expect(a.w).toBe(1);
    expect(a.we).toBeCloseTo(0.38, 6);
    expect(a.deltaRaw).toBeCloseTo(24.8, 6);
    expect(a.delta).toBe(25);
    expect(a.ratingNew).toBe(2025);
    expect(a.insufficient).toBe(false);
  });

  it("player B: the forfeit is listed but never rated; DEFAULT_K fallback", () => {
    const b = report.players[1];
    expect(b.k).toBe(DEFAULT_K);
    expect(b.games).toHaveLength(2);
    const forfeit = b.games.find((g) => g.roundNumber === 4)!;
    expect(forfeit).toMatchObject({ w: 1, we: null, counted: false });
    // Only the R1 loss vs 2000 counts: We = 0.62 → ΔR = 20 · (0 − 0.62) = −12.4.
    expect(b.gamesCounted).toBe(1);
    expect(b.deltaRaw).toBeCloseTo(-12.4, 6);
    expect(b.delta).toBe(-12);
  });

  it("player C (FIDE-unrated): games listed, insufficient, rating unchanged", () => {
    const c = report.players[2];
    expect(c.games).toHaveLength(2);
    expect(c.games.every((g) => g.counted === false && g.we === null)).toBe(
      true,
    );
    expect(c.insufficient).toBe(true);
    expect(c.delta).toBe(0);
    expect(c.ratingNew).toBe(0);
  });

  it("NOT_PLAYED games never appear", () => {
    const r = buildFideRatingReport(TOURNAMENT, players, [
      game(1, "a", "b", "NOT_PLAYED"),
    ]);
    expect(r.players[0].games).toHaveLength(0);
    expect(r.players[0].insufficient).toBe(true);
  });
});

describe("buildFideRatingReport — withdrawn players", () => {
  // "w" withdrew (deactivated) after round 3 of 7: the three games are rated
  // games for w AND for each opponent w met.
  const players = [
    player("a", 2000, { active: true }),
    player("b", 2050, { active: true }),
    player("c", 2100, { active: true }),
    player("w", 2200, { active: false }),
    player("ghost", 2300, { active: false }), // withdrew before round 1
  ];
  const games = [
    game(1, "a", "w", "WHITE_WIN"),
    game(2, "w", "b", "WHITE_WIN"),
    game(3, "c", "w", "DRAW"),
    game(4, "a", "b", "DRAW"),
  ];
  const report = buildFideRatingReport(TOURNAMENT, players, games);
  const row = (id: string) => report.players.find((p) => p.playerId === id);

  it("keeps the withdrawn player's row with all three games and a ΔR", () => {
    const w = row("w")!;
    expect(w.games.map((g) => g.roundNumber)).toEqual([1, 2, 3]);
    expect(w.gamesCounted).toBe(3);
    expect(w.w).toBe(1.5);
    expect(w.insufficient).toBe(false);
    expect(w.delta).not.toBe(0);
  });

  it("opponents keep their games against the withdrawn player", () => {
    expect(row("a")!.games.map((g) => g.opponentName)).toEqual([
      "Player w",
      "Player b",
    ]);
    expect(row("b")!.games[0]).toMatchObject({ roundNumber: 2, rc: 2200, w: 0 });
    expect(row("c")!.games[0]).toMatchObject({ roundNumber: 3, rc: 2200, w: 0.5 });
  });

  it("drops an inactive player who never played, preserving order", () => {
    expect(report.players.map((p) => p.playerId)).toEqual(["a", "b", "c", "w"]);
  });
});

describe("buildFideRatingReport — team shape (board-level games)", () => {
  // One team round produces several games with the SAME round number (one per
  // board) — FIDE rates team events game-by-game.
  const players = [
    player("h1", 2100),
    player("h2", 1900),
    player("g1", 2000),
    player("g2", 2000),
  ];
  const boardGames = [
    game(1, "h1", "g1", "WHITE_WIN"), // board 1
    game(1, "g2", "h2", "DRAW"), // board 2, colors alternate
  ];

  const report = buildFideRatingReport(TOURNAMENT, players, boardGames);

  it("each board game attributes to both its players under the shared round number", () => {
    const h1 = report.players.find((p) => p.playerId === "h1")!;
    const h2 = report.players.find((p) => p.playerId === "h2")!;
    const g1 = report.players.find((p) => p.playerId === "g1")!;

    expect(h1.games).toEqual([
      expect.objectContaining({
        roundNumber: 1,
        opponentName: "Player g1",
        rc: 2000,
        color: "white",
        w: 1,
        counted: true,
      }),
    ]);
    // h1 (2100) vs 2000: dp 100 (row 99–106) → We = 0.64 → ΔR = 20·0.36 = 7.2 → +7.
    expect(h1.we).toBeCloseTo(0.64, 6);
    expect(h1.delta).toBe(7);

    expect(h2.games[0]).toMatchObject({
      roundNumber: 1,
      color: "black",
      rc: 2000,
      w: 0.5,
    });
    // h2 (1900) vs 2000: dp −100 → We = 0.36 → ΔR = 20·0.14 = 2.8 → +3.
    expect(h2.deltaRaw).toBeCloseTo(2.8, 6);
    expect(h2.delta).toBe(3);

    // g1 (2000) lost to the 2100: We = 0.36 → ΔR = 20·(0 − 0.36) = −7.2 → −7.
    expect(g1.delta).toBe(-7);
  });

  it("multiple board games of one player across team rounds accumulate", () => {
    const r = buildFideRatingReport(TOURNAMENT, players, [
      ...boardGames,
      game(2, "g1", "h1", "DRAW"),
    ]);
    const h1 = r.players.find((p) => p.playerId === "h1")!;
    expect(h1.games.map((g) => g.roundNumber)).toEqual([1, 2]);
    expect(h1.gamesCounted).toBe(2);
    // W = 1.5, We = 0.64 + 0.64 = 1.28 → ΔR = 20 · 0.22 = 4.4 → +4.
    expect(h1.deltaRaw).toBeCloseTo(4.4, 6);
    expect(h1.delta).toBe(4);
  });
});

describe("buildFideRatingReportWorkbook — Excel surface smoke", () => {
  it("renders one sheet with per-player blocks, meta row and totals", async () => {
    const players = [player("a", 2000, { kFactor: 40 }), player("b", 2084)];
    const report = buildFideRatingReport(TOURNAMENT, players, [
      game(1, "a", "b", "WHITE_WIN"),
    ]);
    const wb = await buildFideRatingReportWorkbook(
      {
        name: TOURNAMENT.name,
        type: "SWISS",
        dateFrom: TOURNAMENT.dateFrom,
        dateTo: TOURNAMENT.dateTo,
        location: TOURNAMENT.location,
      },
      report,
    );

    const sheet = wb.getWorksheet("FIDE Rating Report");
    expect(sheet).toBeDefined();
    // Report header + meta row (federation / rating list / time control).
    expect(sheet!.getCell(1, 1).value).toBe("Test Open");
    expect(sheet!.getCell(4, 1).value).toContain("Federation: GER");
    expect(sheet!.getCell(4, 1).value).toContain("Rating list: STANDARD");
    // Player A block: player line, column headers, game row, totals, ΔR.
    expect(sheet!.getCell(5, 1).value).toBe("Player a (100a) — Ro 2000 · K 40");
    expect(sheet!.getCell(6, 1).value).toBe("Rd");
    expect(sheet!.getCell(6, 6).value).toBe("We");
    expect(sheet!.getCell(7, 4).value).toBe(2084); // Rc
    expect(sheet!.getCell(7, 5).value).toBe(1); // W
    expect(sheet!.getCell(7, 6).value).toBeCloseTo(0.38, 6); // We
    expect(sheet!.getCell(8, 1).value).toBe("Total");
    expect(sheet!.getCell(9, 1).value).toBe("ΔR = K · (W − We)");
    expect(sheet!.getCell(9, 4).value).toBeCloseTo(24.8, 6);
    expect(sheet!.getCell(9, 6).value).toBe(25); // rounded ΔR
    expect(sheet!.getCell(9, 7).value).toBe(2025); // new rating
    // Player B block follows after the blank spacer row.
    expect(sheet!.getCell(11, 1).value).toBe(
      "Player b (100b) — Ro 2084 · K 20",
    );
    // The workbook serializes without exceljs complaining (merge conflicts …).
    await expect(wb.xlsx.writeBuffer()).resolves.toBeDefined();
  });

  it("an insufficient player gets the 'No rated games' line instead of totals", async () => {
    const report = buildFideRatingReport(TOURNAMENT, [player("u", 0)], []);
    const wb = await buildFideRatingReportWorkbook(
      {
        name: TOURNAMENT.name,
        type: "SWISS",
        dateFrom: null,
        dateTo: null,
        location: null,
      },
      report,
    );
    const sheet = wb.getWorksheet("FIDE Rating Report")!;
    expect(sheet.getCell(5, 1).value).toBe("Player u (100u) — unrated · K 20");
    expect(sheet.getCell(7, 1).value).toBe("No rated games");
  });
});
