// Arbiter cases: the statistics report (statistics.ts) and the player cards /
// norm figures shared by the reports page and Excel (report-data.ts).
import { describe, expect, it } from "vitest";
import type { GameResult } from "@/generated/prisma/client";
import { buildStatistics, type StatisticsPlayer } from "../statistics";
import {
  achievedNormLabel,
  arbiterReportCounts,
  buildNormEligibilities,
  buildPlayerCards,
  normAchievers,
  sortNormEligibilities,
  type PlayerCardPlayer,
} from "../report-data";
import type { PlayerNormEligibility } from "@/lib/fide/title-norm";

const sp = (over: Partial<StatisticsPlayer> = {}): StatisticsPlayer => ({
  title: null,
  ratingInternational: 0,
  ratingNational: 0,
  federation: null,
  sex: null,
  active: true,
  ...over,
});

describe("buildStatistics — rating distribution buckets", () => {
  it.each([
    [1, "<1200"],
    [1199, "<1200"],
    [1200, "1200-1399"],
    [1399, "1200-1399"],
    [1400, "1400-1599"],
    [1999, "1800-1999"],
    [2000, "2000-2199"],
    [2599, "2400-2599"],
    [2600, "2600-2799"],
    [2799, "2600-2799"],
    [2800, "2800+"],
    [3100, "2800+"],
  ])("FIDE rating %d falls in %s", (rating, bucket) => {
    expect(buildStatistics([sp({ ratingInternational: rating })]).ratingDistribution).toEqual([
      { bucket, count: 1 },
    ]);
  });

  it("an unrated player (0) is in no bucket; a national-only rating is not in the FIDE distribution", () => {
    expect(buildStatistics([sp(), sp({ ratingNational: 1800 })]).ratingDistribution).toEqual([]);
  });

  it("buckets are listed low to high, empty ones left out", () => {
    const stats = buildStatistics([2850, 1000, 2850, 1500].map((r) => sp({ ratingInternational: r })));
    expect(stats.ratingDistribution).toEqual([
      { bucket: "<1200", count: 1 },
      { bucket: "1400-1599", count: 1 },
      { bucket: "2800+", count: 2 },
    ]);
  });

  it("bucket counts add up to the number of FIDE-rated players", () => {
    const ratings = [900, 1250, 1250, 1999, 2000, 2401, 2799, 2800, 0, 0];
    const stats = buildStatistics(ratings.map((r) => sp({ ratingInternational: r })));
    const sum = stats.ratingDistribution.reduce((s, b) => s + b.count, 0);
    expect(sum).toBe(stats.playerCounts.ratedFide);
    expect(sum).toBe(8);
  });
});

describe("buildStatistics — min / max / average / median", () => {
  it("one rated player: all four figures are his rating", () => {
    expect(buildStatistics([sp({ ratingInternational: 2105 })]).ratingStats.fide).toEqual({
      min: 2105,
      max: 2105,
      average: 2105,
      median: 2105,
    });
  });

  it("average and median are rounded to whole rating points", () => {
    // 1500, 1501 → average 1500.5 → 1501, median 1500.5 → 1501
    expect(buildStatistics([1501, 1500].map((r) => sp({ ratingInternational: r }))).ratingStats.fide).toEqual({
      min: 1500,
      max: 1501,
      average: 1501,
      median: 1501,
    });
  });

  it("average 1000.67 → 1001; median of three is the middle value", () => {
    expect(buildStatistics([1001, 1000, 1001].map((r) => sp({ ratingInternational: r }))).ratingStats.fide).toEqual({
      min: 1000,
      max: 1001,
      average: 1001,
      median: 1001,
    });
  });

  it("unrated players do not pull the average down", () => {
    const stats = buildStatistics([sp({ ratingInternational: 2000 }), sp(), sp()]);
    expect(stats.ratingStats.fide?.average).toBe(2000);
    expect(stats.ratingStats.fide?.min).toBe(2000);
  });

  it("national figures count a withdrawn player too, like the FIDE figures (one population)", () => {
    const stats = buildStatistics([
      sp({ ratingNational: 1600 }),
      sp({ ratingNational: 2400, active: false }),
    ]);
    expect(stats.ratingStats.national).toEqual({ min: 1600, max: 2400, average: 2000, median: 2000 });
    expect(stats.playerCounts.ratedNational).toBe(2);
  });

  it("everybody withdrawn: the national figures still describe the field", () => {
    expect(buildStatistics([sp({ ratingNational: 1600, active: false })]).ratingStats.national).toEqual({
      min: 1600,
      max: 1600,
      average: 1600,
      median: 1600,
    });
  });

  it("the input order of the players does not matter", () => {
    const a = buildStatistics([2200, 1800, 2000, 2600].map((r) => sp({ ratingInternational: r })));
    const b = buildStatistics([2600, 2000, 2200, 1800].map((r) => sp({ ratingInternational: r })));
    expect(a.ratingStats).toEqual(b.ratingStats);
    expect(a.ratingStats.fide?.median).toBe(2100);
  });

  it("does not reorder the caller's player list", () => {
    const players = [2200, 1800].map((r) => sp({ ratingInternational: r }));
    buildStatistics(players);
    expect(players.map((p) => p.ratingInternational)).toEqual([2200, 1800]);
  });
});

describe("buildStatistics — federations, titles, sex", () => {
  it("federations by count, most first; ties in first-seen order; no federation left out", () => {
    const stats = buildStatistics(
      ["GER", "AUT", "GER", null, "SUI", "AUT", "GER", ""].map((f) => sp({ federation: f })),
    );
    expect(stats.federationBreakdown).toEqual([
      { federation: "GER", count: 3 },
      { federation: "AUT", count: 2 },
      { federation: "SUI", count: 1 },
    ]);
  });

  it("federations count withdrawn players too (the field as registered)", () => {
    expect(buildStatistics([sp({ federation: "FRA", active: false })]).federationBreakdown).toEqual([
      { federation: "FRA", count: 1 },
    ]);
  });

  it("titles by count with untitled players grouped as 'Untitled'", () => {
    const stats = buildStatistics(["GM", null, "IM", null, null, "GM"].map((t) => sp({ title: t })));
    expect(stats.titleDistribution).toEqual([
      { title: "Untitled", count: 3 },
      { title: "GM", count: 2 },
      { title: "IM", count: 1 },
    ]);
  });

  it("title counts add up to the total number of players", () => {
    const stats = buildStatistics(["GM", null, "WFM", "CM", null].map((t) => sp({ title: t })));
    expect(stats.titleDistribution.reduce((s, x) => s + x.count, 0)).toBe(stats.playerCounts.total);
  });

  it("sex is counted on the stored DSB codes m / w", () => {
    const stats = buildStatistics(["m", "w", "w", null, "m"].map((s) => sp({ sex: s })));
    expect(stats.playerCounts.male).toBe(2);
    expect(stats.playerCounts.female).toBe(2);
  });

  it("unrated means neither a FIDE nor a national rating", () => {
    const stats = buildStatistics([
      sp(),
      sp({ ratingNational: 1200 }),
      sp({ ratingInternational: 1500 }),
      sp({ active: false }),
    ]);
    expect(stats.playerCounts.unrated).toBe(2);
    expect(stats.playerCounts.total).toBe(4);
    expect(stats.playerCounts.active).toBe(3);
  });

  it("a 500-player field is counted in full", () => {
    const players = Array.from({ length: 500 }, (_, i) =>
      sp({ ratingInternational: 1000 + i * 4, federation: i % 2 ? "GER" : "AUT", sex: i % 3 ? "m" : "w" }),
    );
    const stats = buildStatistics(players);
    expect(stats.playerCounts.ratedFide).toBe(500);
    expect(stats.ratingStats.fide).toMatchObject({ min: 1000, max: 2996 });
    expect(stats.federationBreakdown).toEqual([
      { federation: "AUT", count: 250 },
      { federation: "GER", count: 250 },
    ]);
    expect(stats.playerCounts.female).toBe(167);
  });
});

// ─── Player cards ──────────────────────────────────────────────────────────

function player(id: string, over: Partial<PlayerCardPlayer> = {}): PlayerCardPlayer {
  return {
    id,
    name: `Player ${id}`,
    title: null,
    ratingNational: 0,
    ratingInternational: 2000,
    dwzIndex: null,
    fideId: null,
    nationalId: null,
    federation: "GER",
    club: null,
    sex: "m",
    active: true,
    birthDate: null,
    startingRank: 1,
    ...over,
  };
}

function makeGame(roster: PlayerCardPlayer[]) {
  const byId = new Map(roster.map((p) => [p.id, p]));
  return (white: string, black: string | null, result: GameResult) => {
    const w = byId.get(white)!;
    const b = black ? byId.get(black)! : null;
    return {
      whitePlayerId: white,
      blackPlayerId: black,
      result,
      whitePlayer: { name: w.name, ratingInternational: w.ratingInternational },
      blackPlayer: b ? { name: b.name, ratingInternational: b.ratingInternational } : null,
    };
  };
}

describe("buildPlayerCards — performance counts the played games only", () => {
  const roster = [player("X"), player("Y", { ratingInternational: 2000 }), player("Z", { ratingInternational: 2000 })];
  const g = makeGame(roster);

  it("a bye's point does not raise the performance: bye + loss vs 2000 → Rp 1200, not 2800", () => {
    const [x] = buildPlayerCards(roster, [
      { roundNumber: 1, pairings: [g("X", null, "BYE")] },
      { roundNumber: 2, pairings: [g("Y", "X", "WHITE_WIN")] },
    ], false);
    expect(x.totalScore).toBe(1);
    expect(x.performanceRating).toBe(1200);
  });

  it("a forfeit win's point does not raise it either: forfeit win + draw vs 2000 → Rp 2000", () => {
    const [x] = buildPlayerCards(roster, [
      { roundNumber: 1, pairings: [g("X", "Y", "WHITE_WIN_FORFEIT")] },
      { roundNumber: 2, pairings: [g("Z", "X", "DRAW")] },
    ], false);
    expect(x.totalScore).toBe(1.5);
    expect(x.performanceRating).toBe(2000);
  });

  it("a half-point bye plus one win vs 2000: Rp 2800 (1/1), total 1½", () => {
    const [x] = buildPlayerCards(roster, [
      { roundNumber: 1, pairings: [g("X", null, "HALF_POINT_BYE")] },
      { roundNumber: 2, pairings: [g("X", "Y", "WHITE_WIN")] },
    ], false);
    expect(x).toMatchObject({ totalScore: 1.5, performanceRating: 2800 });
  });

  it("only byes and forfeits: no performance (0)", () => {
    const [x] = buildPlayerCards(roster, [
      { roundNumber: 1, pairings: [g("X", null, "BYE")] },
      { roundNumber: 2, pairings: [g("X", "Y", "WHITE_WIN_FORFEIT")] },
    ], false);
    expect(x.performanceRating).toBe(0);
    expect(x.totalScore).toBe(2);
  });

  it("the card's norm check scores like the norm list (bye and forfeit points left out)", () => {
    const rounds = [
      { roundNumber: 1, pairings: [g("X", null, "BYE")] },
      { roundNumber: 2, pairings: [g("X", "Y", "BLACK_WIN_FORFEIT")] },
      { roundNumber: 3, pairings: [g("Z", "X", "DRAW")] },
    ];
    const [card] = buildPlayerCards(roster, rounds, true);
    const [elig] = buildNormEligibilities(roster, rounds);
    expect(card.norms?.map((n) => n.performanceRating)).toEqual(elig.norms.map((n) => n.performanceRating));
    expect(card.norms?.[0].performanceRating).toBe(2000);
  });
});

describe("buildPlayerCards — rows of the card", () => {
  const roster = [
    player("A", { ratingInternational: 2100, startingRank: 1 }),
    player("B", { ratingInternational: 1900, startingRank: 2 }),
    player("W", { active: false, startingRank: 3 }),
    player("N", { active: false, startingRank: 4 }),
  ];
  const g = makeGame(roster);
  const rounds = [
    { roundNumber: 1, pairings: [g("A", "B", "DRAW"), g("W", null, "ZERO_POINT_BYE")] },
    { roundNumber: 2, pairings: [g("B", "A", "DOUBLE_FORFEIT")] },
  ];
  const cards = buildPlayerCards(roster, rounds, false);

  it("a withdrawn player who never appears in a pairing gets no card", () => {
    expect(cards.map((c) => c.name)).toEqual(["Player A", "Player B", "Player W"]);
  });

  it("a double forfeit is a row with 0 points for both and no rating figure", () => {
    const a = cards[0];
    expect(a.rounds[1]).toEqual({
      roundNumber: 2,
      opponentName: "Player B",
      opponentRating: 1900,
      color: "B",
      result: "DOUBLE_FORFEIT",
    });
    expect(a.totalScore).toBe(0.5);
    // Rp over the draw only: 1900 + dp(0.5) = 1900
    expect(a.performanceRating).toBe(1900);
  });

  it("a zero-point bye row has no opponent name or rating", () => {
    expect(cards[2].rounds).toEqual([
      { roundNumber: 1, opponentName: null, opponentRating: null, color: "W", result: "ZERO_POINT_BYE" },
    ]);
    expect(cards[2].totalScore).toBe(0);
  });

  it("no rounds yet: an empty card for every active player, Rp 0", () => {
    const empty = buildPlayerCards(roster, [], true);
    expect(empty.map((c) => [c.name, c.rounds.length, c.totalScore, c.performanceRating])).toEqual([
      ["Player A", 0, 0, 0],
      ["Player B", 0, 0, 0],
    ]);
  });

  it("ratedFide false: no norm figures on the card", () => {
    expect(cards.every((c) => c.norms === null)).toBe(true);
  });

  it("copies the identity fields of the player", () => {
    const [card] = buildPlayerCards(
      [player("A", { fideId: "4100018", nationalId: "C0327-123", club: "SK Köln", title: "FM", dwzIndex: 42 })],
      [],
      false,
    );
    expect(card).toMatchObject({ fideId: "4100018", nationalId: "C0327-123", club: "SK Köln", title: "FM", dwzIndex: 42 });
  });
});

// ─── Norm list helpers ─────────────────────────────────────────────────────

const elig = (id: string, achieved: boolean[], perf: number): PlayerNormEligibility => ({
  playerName: id,
  playerId: id,
  fideRating: 2000,
  score: 0,
  gameCount: 0,
  norms: (["GM", "IM", "WGM", "WIM"] as const).slice(0, achieved.length).map((normType, i) => ({
    normType,
    achieved: achieved[i],
    performanceRating: perf,
    checks: [],
  })) as PlayerNormEligibility["norms"],
});

describe("norm list order and labels", () => {
  it("achievers first, even with a lower performance than a non-achiever", () => {
    const sorted = sortNormEligibilities([elig("hi", [false, false], 2600), elig("ach", [false, true], 2450)]);
    expect(sorted.map((e) => e.playerId)).toEqual(["ach", "hi"]);
  });

  it("equal performance keeps the input order (stable)", () => {
    const sorted = sortNormEligibilities([elig("a", [false], 2300), elig("b", [false], 2300), elig("c", [false], 2300)]);
    expect(sorted.map((e) => e.playerId)).toEqual(["a", "b", "c"]);
  });

  it("a player without norm entries sorts as performance 0", () => {
    const sorted = sortNormEligibilities([elig("none", [], 0), elig("some", [false], 1500)]);
    expect(sorted.map((e) => e.playerId)).toEqual(["some", "none"]);
  });

  it("empty list stays empty", () => {
    expect(sortNormEligibilities([])).toEqual([]);
    expect(normAchievers([])).toEqual([]);
  });

  it.each([
    [[true, true], "GM, IM"],
    [[false, false], ""],
    [[true, false, false, true], "GM, WIM"],
  ])("achievedNormLabel of %j → %j", (achieved, label) => {
    expect(achievedNormLabel(elig("x", achieved, 2500))).toBe(label);
  });
});

describe("arbiterReportCounts", () => {
  it.each([
    [[], 0, 0],
    [[0, 0, 0], 3, 0],
    [[1, 0, 2700], 3, 2],
  ])("ratings %j → %d players, %d FIDE-rated", (ratings, count, fide) => {
    expect(arbiterReportCounts(ratings.map((r) => ({ ratingInternational: r })))).toEqual({
      playerCount: count,
      fideRatedCount: fide,
    });
  });
});
