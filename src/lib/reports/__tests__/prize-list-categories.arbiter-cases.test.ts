/**
 * The prize list's category prizes (D6.3) and the rounding setting (D6.2):
 * the loader reads `CategoryConfig.prizeAmounts`, decides who is in a
 * category with the standings' filter, and awards from the ranking the place
 * prizes follow — for every tournament type. Amounts by hand.
 */
import { describe, test, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  prizeConfig: { findMany: vi.fn() },
  categoryConfig: { findMany: vi.fn() },
  tournament: { findUnique: vi.fn() },
  stage: { findMany: vi.fn(), findFirst: vi.fn() },
  stageSlot: { findMany: vi.fn() },
  stageGroup: { findMany: vi.fn(), count: vi.fn() },
  player: { findMany: vi.fn() },
  team: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ db }));

const calc = vi.hoisted(() => ({
  calculateStandings: vi.fn(),
  calculateTeamStandings: vi.fn(),
  loadFinalRanking: vi.fn(),
}));
vi.mock("@/lib/tiebreak/calculator", () => ({ calculateStandings: calc.calculateStandings }));
vi.mock("@/lib/tiebreak/team-calculator", () => ({ calculateTeamStandings: calc.calculateTeamStandings }));
vi.mock("@/lib/stages/final-ranking", () => ({ loadFinalRanking: calc.loadFinalRanking }));
const ko = vi.hoisted(() => ({ calculateKoStandings: vi.fn(), calculateTeamKoStandings: vi.fn() }));
vi.mock("@/lib/knockout/ko-calculator", () => ko);

import { loadPrizeList } from "../prize-list";

const INFO = { name: "Spring Open", type: "SWISS" as const, dateFrom: null, dateTo: null, location: null };
const OPTS = { prizeCurrency: "EUR", prizeSplitMethod: "NO_SPLIT" };
const round = (roundNumber: number, stageId: string | null, status = "COMPLETED") => ({ roundNumber, stageId, status });
/** A classic single-stage round (no stage on the round: no stage query). */
const R1 = round(1, null);

const born = (y: number) => new Date(Date.UTC(y, 0, 1));
/** Anna F 2000 (1990), Bernd M 1900 (1985), Clara F 1700 (2010), Dieter M 1500 (1955). */
const PLAYERS = [
  { id: "p1", name: "Anna", sex: "F", ratingNational: 2000, ratingInternational: 0, birthDate: born(1990), klassenstufe: null },
  { id: "p2", name: "Bernd", sex: "M", ratingNational: 1900, ratingInternational: 0, birthDate: born(1985), klassenstufe: null },
  { id: "p3", name: "Clara", sex: "F", ratingNational: 1700, ratingInternational: 0, birthDate: born(2010), klassenstufe: null },
  { id: "p4", name: "Dieter", sex: "M", ratingNational: 1500, ratingInternational: 0, birthDate: born(1955), klassenstufe: null },
];

const row = (playerId: string, name: string, rank: number, score: number, rating = 1800) => ({
  playerId, name, rank, score, rating, currentRating: rating, startingRank: rank, tiebreaks: [],
});
const STANDINGS = { rows: [row("p1", "Anna", 1, 4), row("p2", "Bernd", 2, 3), row("p3", "Clara", 3, 2), row("p4", "Dieter", 4, 1)] };

const category = (id: string, name: string, def: Record<string, unknown>, prizeAmounts: number[] | null) => ({
  id, name, type: "RATING", maxValue: 9999, minValue: null, genderFilter: null, ...def, prizeAmounts,
});
const WOMEN = (amounts: number[] | null) => category("cW", "Frauen", { genderFilter: "F" }, amounts);
const SENIORS = (amounts: number[] | null) => category("cS", "Senioren", { type: "AGE_MIN", maxValue: 1966 }, amounts);
const U10 = (amounts: number[] | null) => category("c10", "U10", { type: "AGE", maxValue: 2016 }, amounts);

beforeEach(() => {
  vi.clearAllMocks();
  db.prizeConfig.findMany.mockResolvedValue([
    { place: 1, amount: 100 },
    { place: 2, amount: 50 },
  ]);
  db.categoryConfig.findMany.mockResolvedValue([WOMEN([60]), SENIORS([])]);
  db.tournament.findUnique.mockResolvedValue({ id: "t1", type: "SWISS", sortingDisplay: "NATIONAL_RATING" });
  db.player.findMany.mockResolvedValue(PLAYERS);
  db.stageSlot.findMany.mockResolvedValue([]);
  db.stageGroup.findMany.mockResolvedValue([]);
  db.stageGroup.count.mockResolvedValue(0);
  calc.calculateStandings.mockResolvedValue(STANDINGS);
});

const cats = (list: Awaited<ReturnType<typeof loadPrizeList>>) =>
  list.categoryEntries.map((e) => [e.categoryName, e.place, e.name, e.rank, e.amount]);

describe.each(["SWISS", "ROUND_ROBIN", "WAM"] as const)("single-stage %s", (type) => {
  const info = { ...INFO, type };

  test("NONE: Anna keeps the 1st prize (100 ≥ 60); the women's prize goes to Clara", async () => {
    const list = await loadPrizeList("t1", info, { ...OPTS, rounds: [R1] });
    expect(list.entries.map((e) => [e.place, e.name, e.amount])).toEqual([[1, "Anna", 100], [2, "Bernd", 50]]);
    expect(cats(list)).toEqual([["Frauen", 1, "Clara", 3, 60]]);
    expect(list.categoryNotAwarded).toBeUndefined();
  });

  test("ALLOWED: Anna gets both", async () => {
    const list = await loadPrizeList("t1", info, { ...OPTS, prizeDoublePrizes: "ALLOWED", rounds: [R1] });
    expect(cats(list)).toEqual([["Frauen", 1, "Anna", 1, 60]]);
  });

  test("NONE: a women's prize of 120 beats Anna's 100 → Anna takes it, the 1st prize goes to Bernd, the 2nd to Clara", async () => {
    db.categoryConfig.findMany.mockResolvedValue([WOMEN([120])]);
    const list = await loadPrizeList("t1", info, { ...OPTS, rounds: [R1] });
    expect(list.entries.map((e) => [e.place, e.name, e.amount])).toEqual([[1, "Bernd", 100], [2, "Clara", 50]]);
    expect(cats(list)).toEqual([["Frauen", 1, "Anna", 1, 120]]);
  });

  test("a category with prizes but nobody in it: unawarded, the list says so (name null)", async () => {
    db.categoryConfig.findMany.mockResolvedValue([U10([25])]);
    const list = await loadPrizeList("t1", info, { ...OPTS, rounds: [R1] });
    expect(cats(list)).toEqual([["U10", 1, null, null, 25]]);
  });
});

describe("the settings reach the calculator", () => {
  test("WHOLE: 3 players tied on 4 points share 100 equally → 34 / 33 / 33", async () => {
    calc.calculateStandings.mockResolvedValue({ rows: [row("p1", "Anna", 1, 4), row("p2", "Bernd", 2, 4), row("p3", "Clara", 3, 4)] });
    db.prizeConfig.findMany.mockResolvedValue([{ place: 1, amount: 100 }]);
    db.categoryConfig.findMany.mockResolvedValue([]);
    const list = await loadPrizeList("t1", INFO, { ...OPTS, prizeSplitMethod: "EQUAL_SPLIT", prizeRounding: "WHOLE", rounds: [R1] });
    expect(list.entries.map((e) => e.amount)).toEqual([34, 33, 33]);
    const cent = await loadPrizeList("t1", INFO, { ...OPTS, prizeSplitMethod: "EQUAL_SPLIT", rounds: [R1] });
    expect(cent.entries.map((e) => e.amount)).toEqual([33.34, 33.33, 33.33]);
  });

  test("an unknown stored value reads as the default (NONE, CENT)", async () => {
    const list = await loadPrizeList("t1", INFO, { ...OPTS, prizeDoublePrizes: "FOO", prizeRounding: "BAR", rounds: [R1] });
    expect(cats(list)).toEqual([["Frauen", 1, "Clara", 3, 60]]);
  });

  test("the rating of a category comes from the sorting display (international: everybody 0 → under any band)", async () => {
    db.tournament.findUnique.mockResolvedValue({ id: "t1", type: "SWISS", sortingDisplay: "INTERNATIONAL_RATING" });
    db.categoryConfig.findMany.mockResolvedValue([category("cR", "U1600", { maxValue: 1600 }, [30])]);
    const list = await loadPrizeList("t1", INFO, { ...OPTS, rounds: [R1] });
    // Every international rating is 0 < 1600: Anna (100) and Bernd (50) keep their places → Clara.
    expect(cats(list)).toEqual([["U1600", 1, "Clara", 3, 30]]);
    db.tournament.findUnique.mockResolvedValue({ id: "t1", type: "SWISS", sortingDisplay: "NATIONAL_RATING" });
    const national = await loadPrizeList("t1", INFO, { ...OPTS, rounds: [R1] });
    // Nationally only Dieter (1500) is under 1600.
    expect(cats(national)).toEqual([["U1600", 1, "Dieter", 4, 30]]);
  });
});

describe("what is loaded when", () => {
  test("only category prizes (no place prize): the list is computed", async () => {
    db.prizeConfig.findMany.mockResolvedValue([]);
    const list = await loadPrizeList("t1", INFO, { ...OPTS, rounds: [R1] });
    expect(list.entries).toEqual([]);
    expect(cats(list)).toEqual([["Frauen", 1, "Anna", 1, 60]]);
  });

  test("neither place nor category prizes: empty, no standings query", async () => {
    db.prizeConfig.findMany.mockResolvedValue([]);
    db.categoryConfig.findMany.mockResolvedValue([WOMEN([]), SENIORS(null)]);
    const list = await loadPrizeList("t1", INFO, { ...OPTS, rounds: [R1] });
    expect(list).toMatchObject({ entries: [], categoryEntries: [] });
    expect(calc.calculateStandings).not.toHaveBeenCalled();
  });

  test("categories without prizes read no players", async () => {
    db.categoryConfig.findMany.mockResolvedValue([WOMEN([])]);
    await loadPrizeList("t1", INFO, { ...OPTS, rounds: [R1] });
    expect(db.player.findMany).not.toHaveBeenCalled();
  });

  test("several categories, several prizes: list order, then place", async () => {
    db.categoryConfig.findMany.mockResolvedValue([SENIORS([40, 20]), WOMEN([60, 30])]);
    const list = await loadPrizeList("t1", INFO, { ...OPTS, rounds: [R1] });
    // 60 women: Anna 100 skip → Clara. 40 seniors: Dieter. 30 women: Anna skip, Clara holds → none.
    // 20 seniors: Dieter holds → none.
    expect(cats(list)).toEqual([
      ["Senioren", 1, "Dieter", 4, 40],
      ["Senioren", 2, null, null, 20],
      ["Frauen", 1, "Clara", 3, 60],
      ["Frauen", 2, null, null, 30],
    ]);
  });
});

describe("KNOCKOUT: the category prizes follow the bracket ranking", () => {
  test("the champion Clara (bracket rank 1, fewer points) and the women's prize", async () => {
    ko.calculateKoStandings.mockResolvedValue({
      entries: [["p3", 1], ["p1", 2], ["p2", 3], ["p4", 3]].map(([playerId, rank]) => ({ playerId, rank, playerName: playerId, eliminatedInRound: null })),
      isComplete: true,
    });
    const list = await loadPrizeList("t1", { ...INFO, type: "KNOCKOUT" }, { ...OPTS, rounds: [R1] });
    // Before the women's prize: Clara 100, Anna 50.
    // Women 60: Clara 100 skip, Anna 50 < 60 → Anna takes it; the 2nd prize passes to Bernd (bracket rank 3).
    expect(cats(list)).toEqual([["Frauen", 1, "Anna", 2, 60]]);
    expect(list.entries.map((e) => e.name)).toEqual(["Clara", "Bernd"]);
  });
});

describe("team tournaments: no category prize, the list says why", () => {
  beforeEach(() => {
    calc.calculateTeamStandings.mockResolvedValue({
      rows: [
        { teamId: "T1", name: "SK Nord", rank: 1, matchPoints: 6, gamePoints: 9, averageRating: 2050 },
        { teamId: "T2", name: "SV Ost", rank: 2, matchPoints: 4, gamePoints: 7, averageRating: 1900 },
      ],
    });
    ko.calculateTeamKoStandings.mockResolvedValue({
      entries: [
        { playerId: "T1", rank: 1, playerName: "T1", eliminatedInRound: null },
        { playerId: "T2", rank: 2, playerName: "T2", eliminatedInRound: null },
      ],
      isComplete: true,
    });
  });

  test.each(["SWISS_TEAM", "RR_TEAM", "KNOCKOUT_TEAM"] as const)("%s: teams get the place prizes, categoryNotAwarded = team", async (type) => {
    const list = await loadPrizeList("t1", { ...INFO, type }, { ...OPTS, rounds: [R1] });
    expect(list.entries.map((e) => [e.place, e.name, e.amount])).toEqual([[1, "SK Nord", 100], [2, "SV Ost", 50]]);
    expect(list.categoryEntries).toEqual([]);
    expect(list.categoryNotAwarded).toBe("team");
    expect(db.player.findMany).not.toHaveBeenCalled();
  });

  test("a team tournament without category prizes: no note", async () => {
    db.categoryConfig.findMany.mockResolvedValue([]);
    const list = await loadPrizeList("t1", { ...INFO, type: "SWISS_TEAM" }, { ...OPTS, rounds: [R1] });
    expect(list.categoryNotAwarded).toBeUndefined();
  });
});

describe("pipelines: the final ranking or the current stage, never groups", () => {
  const STAGES = [
    { id: "s0", index: 0, name: "Swiss", pairingSystem: "SWISS" },
    { id: "s1", index: 1, name: "Knockout", pairingSystem: "KNOCKOUT" },
  ];
  const ROUNDS = [round(1, "s0"), round(2, "s0"), round(3, "s1")];

  test("decided: the final ranking (Clara won the bracket) awards the category prizes too", async () => {
    db.stage.findMany.mockResolvedValue(STAGES.map((s) => ({ ...s, status: "COMPLETED" })));
    calc.loadFinalRanking.mockResolvedValue({
      status: "FINAL",
      kind: "individual",
      stages: [],
      entries: [
        { entrantId: "p3", rank: 1, score: 0, exitStageSystem: "KNOCKOUT", exitStageId: "s1" },
        { entrantId: "p2", rank: 2, score: 0, exitStageSystem: "KNOCKOUT", exitStageId: "s1" },
        { entrantId: "p1", rank: 3, score: 2, exitStageSystem: "SWISS", exitStageId: "s0" },
        { entrantId: "p4", rank: 4, score: 1, exitStageSystem: "SWISS", exitStageId: "s0" },
      ],
    });
    const list = await loadPrizeList("t1", INFO, { ...OPTS, rounds: ROUNDS });
    expect(list.basis).toEqual({ kind: "final", stageCount: 2 });
    expect(list.entries.map((e) => [e.place, e.name])).toEqual([[1, "Clara"], [2, "Bernd"]]);
    // Clara 100 ≥ 60 → Anna (3rd).
    expect(cats(list)).toEqual([["Frauen", 1, "Anna", 3, 60]]);
  });

  test("still running: the current stage's table, preliminary, with the category prizes", async () => {
    db.stage.findMany.mockResolvedValue(STAGES.map((s, i) => ({ ...s, status: i === 0 ? "COMPLETED" : "ACTIVE" })));
    const list = await loadPrizeList("t1", INFO, { ...OPTS, rounds: [round(1, "s0"), round(2, "s0"), round(3, "s1", "PAIRED")] });
    expect(list.basis.kind).toBe("preliminary");
    expect(cats(list)).toEqual([["Frauen", 1, "Clara", 3, 60]]);
  });

  test("a single-stage grouped round robin: no place and no category prize (categoryNotAwarded = grouped)", async () => {
    db.stage.findMany.mockResolvedValue([{ id: "sG", index: 0, name: "Hauptturnier", pairingSystem: "ROUND_ROBIN", status: "COMPLETED" }]);
    db.stageGroup.count.mockResolvedValue(2);
    db.stageGroup.findMany.mockResolvedValue([
      { id: "gA", stageId: "sG", index: 0, label: "Gruppe A" },
      { id: "gB", stageId: "sG", index: 1, label: "Gruppe B" },
    ]);
    db.stageSlot.findMany.mockResolvedValue([
      { stageId: "sG", groupId: "gA", playerId: "p1", teamId: null },
      { stageId: "sG", groupId: "gB", playerId: "p2", teamId: null },
    ]);
    const list = await loadPrizeList("t1", { ...INFO, type: "ROUND_ROBIN" }, { ...OPTS, rounds: [round(1, "sG")] });
    expect(list.basis).toEqual({ kind: "grouped", decided: true });
    expect(list.entries).toEqual([]);
    expect(list.categoryEntries).toEqual([]);
    expect(list.categoryNotAwarded).toBe("grouped");
  });
});
